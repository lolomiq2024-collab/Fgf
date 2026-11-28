import type { QueueState } from "./types.js";

/**
 * Adapter between the queue and a real player (YouTube IFrame API,
 * an Android WebView bridge, a test double, ...).
 */
export interface VideoPlayer {
  /** Load a video and start playing it. */
  load(videoId: string, startSeconds: number): void;
  /** Resume the loaded video from where it was paused. */
  play(): void;
  pause(): void;
  stop(): void;
  /** Register the callback fired when the loaded video finishes. */
  onEnded(callback: () => void): void;
  /** Register the callback fired when the loaded video cannot be played. */
  onError(callback: (reason: string) => void): void;
}

export type QueueListener = (state: QueueState) => void;
