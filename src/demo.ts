import { InternalPlayerAdapter, StreamExtractor } from "./interfaces";
import { PlaylistPlaybackManager } from "./queueManager";
import { loadCatalog } from "./catalog";

// مثال مبدئي لتجربة التشغيل؛ استبدله بمصدر الاستخراج ومشغّل الوسائط الفعلي
const mockExtractor: StreamExtractor = {
  async resolvePlaylistIds() {
    return ["dQw4w9WgXcQ", "9bZkp7q19f0"];
  },
  async resolveVideo(videoId) {
    return {
      title: `Sample Track - ${videoId}`,
      stream: {
        url: `https://example.invalid/streams/${videoId}.m3u8`,
        mimeType: "application/x-mpegURL",
        expiresAt: Date.now() + 3600_000,
      },
    };
  },
};

const mockPlayer: InternalPlayerAdapter = {
  async loadAndPlay(stream) {
    console.log("Playing stream:", stream.url);
  },
  pause() {},
  resume() {},
  stop() {},
  seekTo() {},
  onEnded() {},
  onError() {},
};

async function run() {
  const manager = new PlaylistPlaybackManager(mockExtractor, mockPlayer);
  manager.subscribe((snap) => {
    console.log(
      `State: ${snap.playerState} | Index: ${snap.currentIndex} | Items: ${snap.items.length}`
    );
  });

  const catalog = await loadCatalog();
  catalog.forEach((entry, i) => console.log(`${i + 1}. ${entry.name} (${entry.kind})`));

  const [first] = catalog;
  if (first) await manager.openEntry(first);
}

run().catch((error) => console.error(error));
