import { parseInput } from "./inputParser.js";
import type { QueueListener, VideoPlayer } from "./interfaces.js";
import type { NewQueueItem, PlaybackStatus, QueueItem, QueueState, RepeatMode } from "./types.js";

export class QueueManager {
  private items: QueueItem[] = [];
  private currentIndex = -1;
  private status: PlaybackStatus = "idle";
  private repeat: RepeatMode = "off";
  /** True once the current item has been handed to the player. */
  private loaded = false;
  /** Set during an interruption: should playback restart when it ends? */
  private resumeAfter = false;
  private nextId = 1;
  private consecutiveErrors = 0;
  private readonly listeners = new Set<QueueListener>();

  constructor(private readonly player: VideoPlayer) {
    player.onEnded(() => this.handleEnded());
    player.onError(() => this.handleError());
  }

  getState(): QueueState {
    return {
      items: this.items.map((item) => ({ ...item })),
      currentIndex: this.currentIndex,
      status: this.status,
      repeat: this.repeat,
    };
  }

  /** Returns a function that removes the listener. */
  subscribe(listener: QueueListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  add(item: NewQueueItem): QueueItem {
    const entry: QueueItem = {
      id: `q${this.nextId++}`,
      videoId: item.videoId,
      startSeconds: item.startSeconds ?? 0,
      ...(item.title !== undefined ? { title: item.title } : {}),
    };
    this.items.push(entry);
    if (this.currentIndex === -1) this.currentIndex = this.items.length - 1;
    this.emit();
    return { ...entry };
  }

  /**
   * Add a video from a URL or ID. Returns null for unrecognised input and for
   * playlist-only links: expanding a playlist needs the YouTube API.
   */
  addFromInput(input: string, title?: string): QueueItem | null {
    const parsed = parseInput(input);
    if (parsed?.kind !== "video") return null;
    return this.add({
      videoId: parsed.videoId,
      startSeconds: parsed.startSeconds,
      ...(title !== undefined ? { title } : {}),
    });
  }

  remove(id: string): boolean {
    const index = this.items.findIndex((item) => item.id === id);
    if (index === -1) return false;
    const removedCurrent = index === this.currentIndex;
    this.items.splice(index, 1);

    if (index < this.currentIndex) {
      this.currentIndex--;
    } else if (removedCurrent) {
      const wasActive = this.status === "playing";
      if (this.items.length === 0 || (index >= this.items.length && this.repeat !== "all" && wasActive)) {
        this.reset();
      } else {
        this.moveTo(index < this.items.length ? index : 0);
      }
    }
    this.emit();
    return true;
  }

  /** Move an item to a new position; the current item stays current. */
  move(id: string, toIndex: number): boolean {
    const from = this.items.findIndex((item) => item.id === id);
    if (from === -1 || !Number.isInteger(toIndex) || toIndex < 0 || toIndex >= this.items.length) {
      return false;
    }
    const currentId = this.items[this.currentIndex]?.id;
    const [item] = this.items.splice(from, 1);
    this.items.splice(toIndex, 0, item!);
    this.currentIndex = this.items.findIndex((entry) => entry.id === currentId);
    this.emit();
    return true;
  }

  clear(): void {
    this.items = [];
    this.reset();
    this.emit();
  }

  setRepeat(mode: RepeatMode): void {
    this.repeat = mode;
    this.emit();
  }

  /** Start or resume playback. Ignored during an interruption, except to resume afterwards. */
  play(): void {
    if (this.items.length === 0) return;
    this.consecutiveErrors = 0;
    if (this.status === "interrupted") {
      this.resumeAfter = true;
    } else if (this.status === "paused" && this.loaded) {
      this.status = "playing";
      this.player.play();
    } else if (this.status !== "playing") {
      if (this.currentIndex === -1) this.currentIndex = 0;
      this.status = "playing";
      this.loadCurrent();
    }
    this.emit();
  }

  pause(): void {
    if (this.status === "playing") {
      this.status = "paused";
      this.player.pause();
    } else if (this.status === "interrupted") {
      this.resumeAfter = false;
    } else {
      return;
    }
    this.emit();
  }

  stop(): void {
    const interrupted = this.status === "interrupted";
    this.player.stop();
    this.loaded = false;
    this.resumeAfter = false;
    if (!interrupted) this.status = "idle";
    this.emit();
  }

  /** Select an item by ID and play it (after the interruption, if one is active). */
  playItem(id: string): boolean {
    const index = this.items.findIndex((item) => item.id === id);
    if (index === -1) return false;
    this.consecutiveErrors = 0;
    this.currentIndex = index;
    this.loaded = false;
    if (this.status === "interrupted") {
      this.resumeAfter = true;
    } else {
      this.status = "playing";
      this.loadCurrent();
    }
    this.emit();
    return true;
  }

  next(): boolean {
    return this.step(1);
  }

  previous(): boolean {
    return this.step(-1);
  }

  /** Call when something must silence the player, e.g. the adhan starting. Safe to call twice. */
  beginInterruption(): void {
    if (this.status === "interrupted") return;
    this.resumeAfter = this.status === "playing";
    if (this.resumeAfter) this.player.pause();
    this.status = "interrupted";
    this.emit();
  }

  /** Call when the interruption is over. Playback restarts only if it was running before. */
  endInterruption(): void {
    if (this.status !== "interrupted") return;
    if (this.resumeAfter && this.items.length > 0) {
      this.status = "playing";
      if (this.loaded) this.player.play();
      else this.loadCurrent();
    } else {
      this.status = this.loaded ? "paused" : "idle";
    }
    this.resumeAfter = false;
    this.emit();
  }

  private step(delta: 1 | -1): boolean {
    const count = this.items.length;
    if (count === 0) return false;
    let index = this.currentIndex + delta;
    if (index < 0 || index >= count) {
      if (this.repeat !== "all") return false;
      index = (index + count) % count;
    }
    this.consecutiveErrors = 0;
    this.moveTo(index);
    this.emit();
    return true;
  }

  /** Change the current item, loading it right away only if playback is running. */
  private moveTo(index: number): void {
    this.currentIndex = index;
    this.loaded = false;
    if (this.status === "playing") {
      this.loadCurrent();
    } else {
      // Drop the old video so that it cannot be resumed by mistake.
      this.player.stop();
      if (this.status === "paused") this.status = "idle";
    }
  }

  private loadCurrent(): void {
    const item = this.items[this.currentIndex];
    if (!item) return;
    this.loaded = true;
    this.player.load(item.videoId, item.startSeconds);
  }

  private reset(): void {
    this.player.stop();
    this.currentIndex = -1;
    this.loaded = false;
    this.resumeAfter = false;
    if (this.status !== "interrupted") this.status = "idle";
  }

  private handleEnded(): void {
    // Late events from a paused, interrupted or stopped player are ignored.
    if (this.status !== "playing") return;
    this.consecutiveErrors = 0;
    if (this.repeat === "one") {
      this.loadCurrent();
      this.emit();
    } else {
      this.advance();
    }
  }

  private handleError(): void {
    if (!this.loaded) return;
    if (this.status !== "playing") {
      // Reload the item the next time playback starts.
      this.loaded = false;
      if (this.status === "paused") this.status = "idle";
      this.emit();
      return;
    }
    // Skip broken videos, but give up once every item has failed in a row.
    this.consecutiveErrors++;
    if (this.consecutiveErrors >= this.items.length) this.finish();
    else this.advance();
  }

  private advance(): void {
    const atEnd = this.currentIndex >= this.items.length - 1;
    if (atEnd && this.repeat !== "all") {
      this.finish();
      return;
    }
    this.currentIndex = atEnd ? 0 : this.currentIndex + 1;
    this.loadCurrent();
    this.emit();
  }

  private finish(): void {
    this.player.stop();
    this.loaded = false;
    this.status = "idle";
    this.emit();
  }

  private emit(): void {
    const state = this.getState();
    for (const listener of this.listeners) listener(state);
  }
}
