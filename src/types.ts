export type ParsedInput =
  | { kind: "video"; videoId: string; startSeconds: number; playlistId?: string }
  | { kind: "playlist"; playlistId: string };

export interface QueueItem {
  /** Unique per queue entry, so the same video can be queued twice. */
  id: string;
  videoId: string;
  title?: string;
  startSeconds: number;
}

export interface NewQueueItem {
  videoId: string;
  title?: string;
  startSeconds?: number;
}

export type PlaybackStatus = "idle" | "playing" | "paused" | "interrupted";

export type RepeatMode = "off" | "one" | "all";

export interface QueueState {
  items: readonly QueueItem[];
  /** -1 when nothing is selected. */
  currentIndex: number;
  status: PlaybackStatus;
  repeat: RepeatMode;
}
