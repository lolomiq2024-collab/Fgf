import { StreamSource } from "./types";

export interface ResolvedMedia {
  title: string;
  stream: StreamSource;
}

export interface StreamExtractor {
  resolveVideo(videoId: string): Promise<ResolvedMedia>;
  resolvePlaylistIds?(playlistId: string): Promise<string[]>;
}

export interface InternalPlayerAdapter {
  loadAndPlay(stream: StreamSource): Promise<void>;
  pause(): void;
  resume(): void;
  stop(): void;
  seekTo(positionMs: number): void;
  onEnded(callback: () => void): void;
  onError(callback: (message: string) => void): void;
}
