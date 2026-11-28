export type ItemStatus =
  | "queued"
  | "resolving"
  | "ready"
  | "playing"
  | "error";

export type PlayerState =
  | "idle"
  | "loading"
  | "playing"
  | "paused"
  | "buffering"
  | "ended"
  | "error";

export type ErrorKind =
  | "network"
  | "expired_stream"
  | "unavailable"
  | "playback_error";

export type RepeatMode = "none" | "one" | "all";

export interface AppError {
  kind: ErrorKind;
  message: string;
  retryable: boolean;
}

export interface StreamSource {
  url: string;
  mimeType: string;
  expiresAt: number;
}

export interface QueueItem {
  id: string;
  videoId: string;
  title: string;
  sourceUrl: string;
  stream?: StreamSource;
  status: ItemStatus;
  error?: AppError;
  retryCount: number;
}

export interface PlaylistSnapshot {
  items: QueueItem[];
  currentIndex: number;
  playerState: PlayerState;
  repeatMode: RepeatMode;
  consecutiveFailures: number;
  /** true أثناء المقاطعة (مثل الأذان). */
  interrupted: boolean;
  lastError?: AppError;
}
