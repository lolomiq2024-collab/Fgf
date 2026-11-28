import { InternalPlayerAdapter, StreamExtractor } from "./interfaces";
import { createQueueItems, parseYoutubeInput } from "./inputParser";
import { CatalogEntry } from "./catalog";
import {
  AppError,
  PlaylistSnapshot,
  QueueItem,
  RepeatMode,
} from "./types";

const MAX_RETRIES = 2;
const MAX_CONSECUTIVE_FAILURES = 5;

export class PlaylistPlaybackManager {
  private items: QueueItem[] = [];
  private currentIndex = -1;
  private playerState: PlaylistSnapshot["playerState"] = "idle";
  private repeatMode: RepeatMode = "none";
  private consecutiveFailures = 0;
  private lastError?: AppError;
  private listeners = new Set<(snapshot: PlaylistSnapshot) => void>();

  /** هل يريد المستخدم التشغيل؟ */
  private wantsPlayback = false;
  private interrupted = false;
  /** يتغير عند تفريغ القائمة، فلا تُضاف نتائج جلب قديمة. */
  private queueVersion = 0;
  /** يتغير مع كل طلب جديد، فتُهمل نتائج الطلبات الأقدم. */
  private generation = 0;
  /** رقم الطلب الجاري تنفيذه (استخراج أو تحميل أو انتظار قبل التخطي). */
  private pendingGeneration?: number;
  /** رقم آخر طلب سلّم مساراً للمشغّل. */
  private playerGeneration?: number;
  /** العنصر المحمّل فعلاً في المشغّل. */
  private loadedItem?: QueueItem;
  /** خطأ أبلغ عنه المشغّل أثناء تنفيذ loadAndPlay. */
  private loadError?: string;

  constructor(
    private readonly extractor: StreamExtractor,
    private readonly player: InternalPlayerAdapter
  ) {
    this.player.onEnded(() => {
      void this.handleTrackEnded();
    });

    this.player.onError((message) => {
      void this.handlePlaybackError(message);
    });
  }

  subscribe(listener: (snapshot: PlaylistSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): PlaylistSnapshot {
    return {
      items: this.items.map((item) => ({ ...item })),
      currentIndex: this.currentIndex,
      playerState: this.playerState,
      repeatMode: this.repeatMode,
      consecutiveFailures: this.consecutiveFailures,
      interrupted: this.interrupted,
      lastError: this.lastError,
    };
  }

  setRepeatMode(mode: RepeatMode): void {
    this.repeatMode = mode;
    this.emit();
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  /** إيقاف التشغيل وتفريغ القائمة. */
  clear(): void {
    this.queueVersion += 1;
    this.items = [];
    this.currentIndex = -1;
    this.consecutiveFailures = 0;
    this.lastError = undefined;
    this.stop();
  }

  /** يستبدل القائمة الحالية بعنصر من الفهرس ويشغّله. */
  async openEntry(entry: CatalogEntry): Promise<void> {
    if (entry.kind === "playlist" && !this.extractor.resolvePlaylistIds) {
      throw new Error("مصدر الاستخراج لا يدعم قوائم التشغيل.");
    }
    this.clear();
    await this.addInput(
      entry.kind === "playlist"
        ? `https://www.youtube.com/playlist?list=${entry.playlistId}`
        : entry.videoId
    );
  }

  async addInput(rawInput: string, autoPlayIfIdle = true): Promise<void> {
    const parsed = parseYoutubeInput(rawInput);
    let ids = parsed.videoIds;
    let startOffset = 0;
    const queueVersion = this.queueVersion;

    if (parsed.playlistId && this.extractor.resolvePlaylistIds) {
      try {
        const playlistIds = await this.extractor.resolvePlaylistIds(
          parsed.playlistId
        );
        const [videoId] = parsed.videoIds;
        const position = videoId ? playlistIds.indexOf(videoId) : -1;
        if (position >= 0) {
          // الفيديو ضمن القائمة: لا نكرره، ونبدأ منه.
          ids = playlistIds;
          startOffset = position;
        } else {
          ids = [...parsed.videoIds, ...playlistIds];
        }
      } catch {
        if (queueVersion !== this.queueVersion) return;
        this.lastError = {
          kind: "network",
          message: "تعذر جلب عناصر قائمة التشغيل بالكامل.",
          retryable: true,
        };
        this.emit();
      }
    }

    if (queueVersion !== this.queueVersion || ids.length === 0) return;

    const wasEmpty = this.items.length === 0;
    this.items.push(...createQueueItems(ids));
    this.emit();

    if (autoPlayIfIdle && this.currentIndex === -1) {
      await this.playAt(wasEmpty ? startOffset : 0);
    } else {
      void this.prefetchNext();
    }
  }

  /** تشغيل عنصر. أثناء المقاطعة يُجهَّز ويبدأ بعد انتهائها. */
  async playAt(index: number): Promise<void> {
    const item = this.items[index];
    if (!item) return;

    this.consecutiveFailures = 0;
    this.wantsPlayback = true;
    item.retryCount = 0;
    await this.load(item);
  }

  async playNext(): Promise<void> {
    const next = this.indexAfter(this.currentIndex);
    if (next !== undefined) await this.playAt(next);
  }

  async playPrevious(): Promise<void> {
    if (this.currentIndex > 0) {
      await this.playAt(this.currentIndex - 1);
    } else if (this.currentIndex === 0 && this.repeatMode === "all") {
      await this.playAt(this.items.length - 1);
    }
  }

  pause(): void {
    this.wantsPlayback = false;
    this.halt();
  }

  async resume(): Promise<void> {
    if (this.items.length === 0) return;
    this.wantsPlayback = true;
    this.consecutiveFailures = 0;
    await this.continuePlayback();
  }

  stop(): void {
    this.wantsPlayback = false;
    this.unload();
    this.playerState = "idle";
    this.emit();
  }

  /** تُستدعى عند بدء الأذان أو أي مقاطعة. */
  beginInterruption(): void {
    if (this.interrupted) return;
    this.interrupted = true;
    this.halt();
  }

  /** تُستدعى بعد المقاطعة؛ يُستأنف التشغيل فقط إن لم يوقفه المستخدم. */
  async endInterruption(): Promise<void> {
    if (!this.interrupted) return;
    this.interrupted = false;
    if (this.wantsPlayback) await this.continuePlayback();
    else this.emit();
  }

  removeAt(index: number): void {
    if (index < 0 || index >= this.items.length) return;

    const removingCurrent = index === this.currentIndex;
    this.items.splice(index, 1);

    if (index < this.currentIndex) {
      this.currentIndex -= 1;
    } else if (removingCurrent) {
      this.unload();
      let next: number | undefined = index;
      if (index >= this.items.length) {
        next = this.repeatMode === "all" && this.items.length ? 0 : undefined;
      }

      if (this.wantsPlayback && next !== undefined) {
        void this.playAt(next);
        return;
      }

      this.wantsPlayback = false;
      this.currentIndex = Math.min(index, this.items.length - 1);
      this.playerState = "idle";
    }

    this.emit();
  }

  async retryItem(index: number): Promise<void> {
    await this.playAt(index);
  }

  private canPlay(): boolean {
    return this.wantsPlayback && !this.interrupted;
  }

  /** إيقاف مؤقت للمشغّل دون إلغاء الطلب الجاري. */
  private halt(): void {
    if (this.loadedItem && this.playerState === "playing") this.player.pause();
    if (["playing", "loading", "buffering"].includes(this.playerState)) {
      this.playerState = "paused";
    }
    this.emit();
  }

  private async continuePlayback(): Promise<void> {
    if (this.interrupted) {
      this.emit();
    } else if (this.loadedItem) {
      if (this.playerState !== "playing") {
        this.player.resume();
        this.playerState = "playing";
      }
      this.emit();
    } else if (this.pendingGeneration === this.generation) {
      // الطلب الجاري سيبدأ التشغيل عند اكتماله.
      this.playerState = "loading";
      this.emit();
    } else {
      const item = this.items[this.currentIndex] ?? this.items[0];
      if (!item) return;
      item.retryCount = 0;
      await this.load(item);
    }
  }

  /** إلغاء أي طلب جارٍ وتفريغ المشغّل. */
  private unload(): void {
    this.generation += 1;
    this.pendingGeneration = undefined;
    this.loadedItem = undefined;
    this.player.stop();
  }

  private async load(item: QueueItem): Promise<void> {
    const previous = this.items[this.currentIndex];
    if (previous && previous !== item && previous.status !== "error") {
      previous.status = previous.stream ? "ready" : "queued";
    }

    this.unload();
    const generation = this.generation;
    const isStale = () => generation !== this.generation;
    this.pendingGeneration = generation;
    this.currentIndex = this.items.indexOf(item);
    this.lastError = undefined;
    this.loadError = undefined;
    this.playerState = this.canPlay() ? "loading" : "paused";
    item.status = "resolving";
    item.error = undefined;
    this.emit();

    try {
      if (!item.stream || Date.now() >= item.stream.expiresAt - 10_000) {
        const resolved = await this.withRetry(
          () => this.extractor.resolveVideo(item.videoId),
          isStale
        );
        if (isStale()) return;
        item.title = resolved.title || item.title;
        item.stream = resolved.stream;
      }

      if (!item.stream) {
        throw {
          kind: "unavailable",
          message: "لا يوجد مسار بث متاح لهذا العنصر.",
          retryable: false,
        } satisfies AppError;
      }

      if (!this.canPlay()) {
        item.status = "ready";
        this.pendingGeneration = undefined;
        this.playerState = "paused";
        this.emit();
        return;
      }

      this.playerState = "buffering";
      this.emit();

      this.playerGeneration = generation;
      await this.player.loadAndPlay(item.stream);

      if (isStale()) {
        // اكتمل تحميل قديم بعد إلغائه: لا نتركه يعمل.
        if (this.playerGeneration === generation) this.player.stop();
        return;
      }
      if (this.loadError !== undefined) {
        throw {
          kind: "playback_error",
          message: this.loadError,
          retryable: true,
        } satisfies AppError;
      }

      this.pendingGeneration = undefined;
      this.loadedItem = item;
      item.status = "playing";
      if (this.canPlay()) {
        this.playerState = "playing";
      } else {
        this.player.pause();
        this.playerState = "paused";
      }
      this.emit();

      void this.prefetchNext();
    } catch (err) {
      if (isStale()) return;
      const error = this.normalizeError(err);
      if (error.kind === "playback_error" && item.retryCount < 1) {
        await this.reextract(item);
      } else {
        await this.handleItemFailure(item, error);
      }
    }
  }

  /** محاولة واحدة برابط بث جديد. */
  private async reextract(item: QueueItem): Promise<void> {
    item.retryCount += 1;
    item.stream = undefined;
    await this.load(item);
  }

  private indexAfter(index: number): number | undefined {
    if (index + 1 < this.items.length) return index + 1;
    return this.repeatMode === "all" && this.items.length ? 0 : undefined;
  }

  private async prefetchNext(): Promise<void> {
    if (this.repeatMode === "one") return;
    const nextIdx = this.indexAfter(this.currentIndex);
    if (nextIdx === undefined || nextIdx === this.currentIndex) return;

    const nextItem = this.items[nextIdx];
    if (!nextItem) return;
    if (nextItem.stream && Date.now() < nextItem.stream.expiresAt - 15_000) {
      return;
    }

    try {
      const resolved = await this.extractor.resolveVideo(nextItem.videoId);
      // أصبح العنصر هو الحالي: طلب التشغيل يتولى استخراجه.
      if (this.items[this.currentIndex] === nextItem) return;
      nextItem.title = resolved.title || nextItem.title;
      nextItem.stream = resolved.stream;
      if (nextItem.status === "queued") {
        nextItem.status = "ready";
      }
      this.emit();
    } catch {
      // الفشل أثناء التجهيز المسبق لا يوقف التشغيل الحالي
    }
  }

  private async handleTrackEnded(): Promise<void> {
    const item = this.loadedItem;
    // نتجاهل الأحداث المتأخرة أثناء الإيقاف أو المقاطعة.
    if (!item || !this.canPlay()) return;

    item.status = "ready";
    item.retryCount = 0;
    this.consecutiveFailures = 0;
    this.loadedItem = undefined;

    const next =
      this.repeatMode === "one"
        ? this.currentIndex
        : this.indexAfter(this.currentIndex);
    const nextItem = next === undefined ? undefined : this.items[next];

    if (nextItem) {
      nextItem.retryCount = 0;
      await this.load(nextItem);
    } else {
      this.finish("ended");
    }
  }

  private async handlePlaybackError(message: string): Promise<void> {
    const item = this.loadedItem;

    if (!item) {
      if (
        this.pendingGeneration === this.generation &&
        this.playerGeneration === this.generation
      ) {
        this.loadError = message;
      }
      return;
    }

    if (!this.canPlay()) {
      // يُعاد الاستخراج عند الاستئناف.
      this.loadedItem = undefined;
      item.stream = undefined;
      item.status = "queued";
      this.emit();
      return;
    }

    if (item.retryCount < 1) {
      await this.reextract(item);
      return;
    }

    this.unload();
    await this.handleItemFailure(item, {
      kind: "playback_error",
      message,
      retryable: true,
    });
  }

  private async handleItemFailure(item: QueueItem, error: AppError): Promise<void> {
    const generation = this.generation;
    this.pendingGeneration = generation;
    item.status = "error";
    item.error = error;
    item.stream = undefined;
    this.lastError = error;
    this.consecutiveFailures += 1;
    this.playerState = "error";
    this.emit();

    if (
      this.consecutiveFailures >=
      Math.min(MAX_CONSECUTIVE_FAILURES, this.items.length)
    ) {
      if (this.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        this.lastError = {
          kind: error.kind,
          message: "تم إيقاف التخطي التلقائي بعد فشل عدة عناصر متتالية.",
          retryable: true,
        };
      }
      this.finish("error");
      return;
    }

    await new Promise((r) => setTimeout(r, 800));
    if (generation !== this.generation) return;

    const next = this.indexAfter(this.items.indexOf(item));
    const nextItem = next === undefined ? undefined : this.items[next];
    if (nextItem) {
      nextItem.retryCount = 0;
      await this.load(nextItem);
    } else {
      this.finish("ended");
    }
  }

  private finish(state: "ended" | "error"): void {
    this.wantsPlayback = false;
    this.pendingGeneration = undefined;
    this.playerState = state;
    this.emit();
  }

  private async withRetry<T>(
    fn: () => Promise<T>,
    isCancelled: () => boolean
  ): Promise<T> {
    let attempt = 0;
    while (true) {
      try {
        return await fn();
      } catch (err) {
        attempt += 1;
        if (attempt > MAX_RETRIES || isCancelled()) throw err;
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
  }

  private normalizeError(err: unknown): AppError {
    if (
      typeof err === "object" &&
      err !== null &&
      "kind" in err &&
      "message" in err
    ) {
      return err as AppError;
    }
    return {
      kind: "network",
      message: err instanceof Error ? err.message : "حدث خطأ غير متوقع.",
      retryable: true,
    };
  }
}
