import type { ParsedInput } from "./types.js";

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^(?:PL|UU|LL|FL|OLAK5uy_|RD)[A-Za-z0-9_-]{10,}$/;

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

const PATH_PREFIXES = new Set(["embed", "shorts", "live", "v"]);

/** Accepts "90", "90s", "1m30s", "1h2m3s". Anything else is 0. */
function parseStartTime(value: string | null): number {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value);
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!match) return 0;
  const [, h = "0", m = "0", s = "0"] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

function toUrl(text: string): URL | null {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
}

/**
 * Parse a YouTube URL, a bare video ID or a bare playlist ID.
 * Returns null when the input is not recognised.
 */
export function parseInput(input: string): ParsedInput | null {
  const text = input.trim();
  if (!text) return null;
  if (VIDEO_ID.test(text)) return { kind: "video", videoId: text, startSeconds: 0 };
  if (PLAYLIST_ID.test(text)) return { kind: "playlist", playlistId: text };

  const url = toUrl(text);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return null;

  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split("/").filter(Boolean);
  let videoId: string | null = null;

  if (host === "youtu.be") {
    videoId = segments[0] ?? null;
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (segments[0] === "watch") {
      videoId = url.searchParams.get("v");
    } else if (PATH_PREFIXES.has(segments[0] ?? "")) {
      videoId = segments[1] ?? null;
    }
  } else {
    return null;
  }

  const list = url.searchParams.get("list");
  const playlistId = list && /^[A-Za-z0-9_-]+$/.test(list) ? list : undefined;

  // "/embed/videoseries?list=..." is a playlist, although the segment is 11 characters long.
  if (videoId && videoId !== "videoseries" && VIDEO_ID.test(videoId)) {
    const startSeconds = parseStartTime(url.searchParams.get("t") ?? url.searchParams.get("start"));
    return { kind: "video", videoId, startSeconds, ...(playlistId ? { playlistId } : {}) };
  }

  const isPlaylistPage = segments[0] === "playlist" || videoId === "videoseries";
  return isPlaylistPage && playlistId ? { kind: "playlist", playlistId } : null;
}
