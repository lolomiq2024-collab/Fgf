export const DEFAULT_CATALOG_URL =
  "https://raw.githubusercontent.com/lolomiq2024-collab/yt-playlists/main/playlists.json";

/** عنصر من الفهرس: قائمة تشغيل أو فيديو منفرد. */
export type CatalogEntry =
  | { kind: "playlist"; name: string; playlistId: string }
  | { kind: "video"; name: string; videoId: string };

export type TextFetcher = (url: string) => Promise<string>;

const fetchText: TextFetcher = async (url) => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`تعذر تحميل الفهرس (HTTP ${response.status}).`);
  }
  return response.text();
};

function toEntry(raw: unknown): CatalogEntry | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { name, id, video } = raw as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim()) return undefined;

  if (typeof id === "string" && /^[A-Za-z0-9_-]+$/.test(id)) {
    return { kind: "playlist", name: name.trim(), playlistId: id };
  }
  if (typeof video === "string" && /^[A-Za-z0-9_-]{11}$/.test(video)) {
    return { kind: "video", name: name.trim(), videoId: video };
  }
  return undefined;
}

/** يحلل محتوى playlists.json، ويتجاهل العناصر غير الصالحة. */
export function parseCatalog(json: string): CatalogEntry[] {
  const data = JSON.parse(json) as { playlists?: unknown } | null;
  if (!data || !Array.isArray(data.playlists)) {
    throw new Error('صيغة الفهرس غير صحيحة: لا توجد مصفوفة "playlists".');
  }
  return data.playlists
    .map(toEntry)
    .filter((entry): entry is CatalogEntry => entry !== undefined);
}

export async function loadCatalog(
  url: string = DEFAULT_CATALOG_URL,
  fetcher: TextFetcher = fetchText
): Promise<CatalogEntry[]> {
  return parseCatalog(await fetcher(url));
}
