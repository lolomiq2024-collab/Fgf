import { QueueItem } from "./types";

export interface ParsedInput {
  videoIds: string[];
  playlistId?: string;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]+$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);
const PATH_PREFIXES = new Set(["shorts", "embed", "live", "v"]);

export function parseYoutubeInput(rawInput: string): ParsedInput {
  const trimmed = rawInput.trim();
  if (VIDEO_ID.test(trimmed)) return { videoIds: [trimmed] };

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return { videoIds: [] };
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") return { videoIds: [] };

  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split("/").filter(Boolean);
  let id: string | null | undefined;

  if (host === "youtu.be") {
    id = segments[0];
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (segments[0] === "watch") id = url.searchParams.get("v");
    else if (PATH_PREFIXES.has(segments[0] ?? "")) id = segments[1];
  } else {
    return { videoIds: [] };
  }

  const list = url.searchParams.get("list");
  return {
    // "videoseries" طوله 11 حرفاً لكنه ليس معرّف فيديو.
    videoIds: id && id !== "videoseries" && VIDEO_ID.test(id) ? [id] : [],
    playlistId: list && PLAYLIST_ID.test(list) ? list : undefined,
  };
}

let itemSequence = 0;

export function createQueueItems(videoIds: string[]): QueueItem[] {
  return videoIds.map((videoId) => ({
    id: `${videoId}_${Date.now()}_${++itemSequence}`,
    videoId,
    title: `Media (${videoId})`,
    sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
    status: "queued",
    retryCount: 0,
  }));
}
