import { InternalPlayerAdapter, StreamExtractor } from "./interfaces";
import { createQueueItems, parseYoutubeInput } from "./inputParser";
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

  async addInput(rawInput: string, autoPlayIfIdle = true): Promise<void> {
    const parsed = parseYoutubeInput(rawInput);
    let ids = [...parsed.videoIds];

    if (parsed.playlistId && this.extractor.resolvePlaylistIds) {
      try {
        const playlistIds = await this.extractor.resolvePlaylistIds(
          parsed.playlistId
        );
        ids = [...ids, ...playlistIds];
      } catch {
        this.lastError = {
          kind: "network",
          message: "تعذر جلب عناصر قائمة التشغيل بالكامل.",
          retryable: true,
        };
      }
    }

    if (ids.length === 0) return;

    const newItems = createQueueItems(ids);
    const wasEmpty = this.items.length === 0;
    this.items.push(...newItems);
    this.emit();

    if (autoPlayIfIdle && (wasEmpty || this.currentIndex === -1)) {
      await this.playAt(0);
    } else {
      void this.prefetchNext();
    }
  }

  async playAt(index: number): Promise<void> {
    if (index < 0 || index >= this.items.length) return;

    this.currentIndex = index;
    this.lastError = undefined;
    const item = this.items[index];

    this.playerState = "loading";
    item.status = "resolving";
    item.error = undefined;
    this.emit();

    try {
      const isExpired =
        !item.stream || Date.now() >= item.stream.expiresAt - 10_000;

      if (isExpired) {
        const resolved = await this.withRetry(() =>
          this.extractor.resolveVideo(item.videoId)
        );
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

      item.status = "playing";
      this.playerState = "buffering";
      this.emit();

      await this.player.loadAndPlay(item.stream);

      this.consecutiveFailures = 0;
      this.playerState = "playing";
      this.emit();

      void this.prefetchNext();
    } catch (err) {
      await this.handleItemFailure(index, this.normalizeError(err));
    }
  }

  async playNext(): Promise<void> {
    if (this.items.length === 0) return;

    if (this.repeatMode === "one" && this.currentIndex >= 0) {
      await this.playAt(this.currentIndex);
      return;
    }

    const nextIndex = this.currentIndex + 1;
    if (nextIndex < this.items.length) {
      await this.playAt(nextIndex);
    } else if (this.repeatMode === "all") {
      await this.playAt(0);
    } else {
      this.playerState = "ended";
      this.emit();
    }
  }

  async playPrevious(): Promise<void> {
    if (this.currentIndex > 0) {
      await this.playAt(this.currentIndex - 1);
    }
  }

  removeAt(index: number): void {
    if (index < 0 || index >= this.items.length) return;

    const removingCurrent = index === this.currentIndex;
    this.items.splice(index, 1);

    if (this.items.length === 0) {
      this.currentIndex = -1;
      this.playerState = "idle";
      this.player.stop();
      this.emit();
      return;
    }

    if (index < this.currentIndex) {
      this.currentIndex -= 1;
    } else if (removingCurrent) {
      const nextIdx = Math.min(index, this.items.length - 1);
      void this.playAt(nextIdx);
      return;
    }

    this.emit();
  }

  async retryItem(index: number): Promise<void> {
    if (index < 0 || index >= this.items.length) return;
    this.consecutiveFailures = 0;
    this.items[index].retryCount = 0;
    await this.playAt(index);
  }

  private async prefetchNext(): Promise<void> {
    const nextIdx = this.currentIndex + 1;
    if (nextIdx < 0 || nextIdx >= this.items.length) return;

    const nextItem = this.items[nextIdx];
    if (nextItem.stream && Date.now() < nextItem.stream.expiresAt - 15_000) {
      return;
    }

    try {
      const resolved = await this.extractor.resolveVideo(nextItem.videoId);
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
    if (this.currentIndex >= 0 && this.items[this.currentIndex]) {
      this.items[this.currentIndex].status = "ready";
    }
    await this.playNext();
  }

  private async handlePlaybackError(message: string): Promise<void> {
    if (this.currentIndex < 0) return;
    const currentItem = this.items[this.currentIndex];

    if (currentItem.retryCount < 1) {
      currentItem.retryCount += 1;
      currentItem.stream = undefined;
      await this.playAt(this.currentIndex);
      return;
    }

    await this.handleItemFailure(this.currentIndex, {
      kind: "playback_error",
      message,
      retryable: true,
    });
  }

  private async handleItemFailure(index: number, error: AppError): Promise<void> {
    const item = this.items[index];
    if (!item) return;

    item.status = "error";
    item.error = error;
    this.lastError = error;
    this.consecutiveFailures += 1;
    this.playerState = "error";
    this.emit();

    if (this.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
      this.lastError = {
        kind: error.kind,
        message: "تم إيقاف التخطي التلقائي بعد فشل عدة عناصر متتالية.",
        retryable: true,
      };
      this.emit();
      return;
    }

    await new Promise((r) => setTimeout(r, 800));
    if (index + 1 < this.items.length) {
      await this.playAt(index + 1);
    } else {
      this.playerState = "ended";
      this.emit();
    }
  }

  private async withRetry<T>(fn: () => Promise<T>): Promise<T> {
    let attempt = 0;
    while (true) {
      try {
        return await fn();
      } catch (err) {
        attempt += 1;
        if (attempt > MAX_RETRIES) throw err;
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
