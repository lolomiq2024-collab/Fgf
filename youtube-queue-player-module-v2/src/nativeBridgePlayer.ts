import { InternalPlayerAdapter } from "./interfaces";
import { StreamSource } from "./types";

export interface NativeMediaBridge {
  playNative?(url: string, mimeType: string): void;
  openExternalIntent?(url: string, mimeType: string): void;
  pause?(): void;
  resume?(): void;
  stop?(): void;
  seekTo?(positionMs: number): void;
}

/**
 * مشغّل لا يعتمد إطلاقاً على WebView <video>:
 * يمرر رابط البث المستخرج مباشرة إلى مشغّل أندرويد الأصلي أو Intent خارجي.
 */
export class NativeBridgePlayerAdapter implements InternalPlayerAdapter {
  private endedCallback?: () => void;
  private errorCallback?: (message: string) => void;

  constructor(private readonly bridge?: NativeMediaBridge) {}

  private resolveBridge(): NativeMediaBridge | undefined {
    if (this.bridge) return this.bridge;
    const g = globalThis as unknown as {
      NativePlayer?: NativeMediaBridge;
      AndroidPlayer?: NativeMediaBridge;
    };
    return g.NativePlayer ?? g.AndroidPlayer;
  }

  async loadAndPlay(stream: StreamSource): Promise<void> {
    if (!stream.url) {
      throw new Error("رابط البث فارغ.");
    }

    const bridge = this.resolveBridge();
    if (!bridge) {
      throw new Error(
        "لم يتم العثور على جسر المشغّل الأصلي (NativePlayer). لا تستخدم WebView لتشغيل الفيديو."
      );
    }

    if (typeof bridge.playNative === "function") {
      bridge.playNative(stream.url, stream.mimeType);
      return;
    }

    if (typeof bridge.openExternalIntent === "function") {
      bridge.openExternalIntent(stream.url, stream.mimeType);
      return;
    }

    throw new Error(
      "جسر المشغّل الأصلي لا يدعم playNative أو openExternalIntent."
    );
  }

  pause(): void {
    this.resolveBridge()?.pause?.();
  }

  resume(): void {
    this.resolveBridge()?.resume?.();
  }

  stop(): void {
    this.resolveBridge()?.stop?.();
  }

  seekTo(positionMs: number): void {
    this.resolveBridge()?.seekTo?.(positionMs);
  }

  onEnded(callback: () => void): void {
    this.endedCallback = callback;
  }

  onError(callback: (message: string) => void): void {
    this.errorCallback = callback;
  }

  // تُستدعى من كود أندرويد الأصلي عند انتهاء الفيديو
  notifyEnded(): void {
    this.endedCallback?.();
  }

  // تُستدعى من كود أندرويد الأصلي عند حدوث خطأ تشغيل
  notifyError(message: string): void {
    this.errorCallback?.(message);
  }
}
