import { StreamExtractor } from "./interfaces";
import { NativeBridgePlayerAdapter } from "./nativeBridgePlayer";
import { PlaylistPlaybackManager } from "./queueManager";

const mockExtractor: StreamExtractor = {
  async resolvePlaylistIds() {
    return ["dQw4w9WgXcQ", "9bZkp7q19f0"];
  },
  async resolveVideo(videoId) {
    return {
      title: `Sample Track - ${videoId}`,
      stream: {
        url: `https://example.invalid/streams/${videoId}.mp4`,
        mimeType: "video/mp4",
        expiresAt: Date.now() + 3600_000,
      },
    };
  },
};

// مثال لمحاكاة الجسر الأصلي (بدلاً من WebView <video>)
const nativePlayer = new NativeBridgePlayerAdapter({
  playNative(url, mimeType) {
    console.log("[NativePlayer] Direct native stream:", url, mimeType);
  },
  openExternalIntent(url, mimeType) {
    console.log("[NativePlayer] External Intent:", url, mimeType);
  },
});

async function run() {
  const manager = new PlaylistPlaybackManager(mockExtractor, nativePlayer);
  manager.subscribe((snap) => {
    console.log(
      `State: ${snap.playerState} | Index: ${snap.currentIndex} | Items: ${snap.items.length}`
    );
  });

  await manager.addInput("https://www.youtube.com/playlist?list=PL12345");
}

void run();
