import { QueueItem } from "./types";

export interface ParsedInput {
  videoIds: string[];
  playlistId?: string;
}

export function parseYoutubeInput(rawInput: string): ParsedInput {
  const trimmed = rawInput.trim();
  const videoIds: string[] = [];
  let playlistId: string | undefined;

  try {
    const url = new URL(trimmed);
    const listParam = url.searchParams.get("list");
    if (listParam) {
      playlistId = listParam;
    }

    if (url.hostname.includes("youtu.be")) {
      const id = url.pathname.replace(/^\/+/, "").split("/")[0]?.trim();
      if (id) videoIds.push(id);
    } else if (url.hostname.includes("youtube.com")) {
      const vParam = url.searchParams.get("v");
      if (vParam) videoIds.push(vParam);
    }
  } catch {
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
      videoIds.push(trimmed);
    }
  }

  return { videoIds, playlistId };
}

export function createQueueItems(videoIds: string[]): QueueItem[] {
  return videoIds.map((videoId, idx) => ({
    id: `${videoId}_${Date.now()}_${idx}`,
    videoId,
    title: `Media (${videoId})`,
    sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
    status: "queued",
    retryCount: 0,
  }));
}
