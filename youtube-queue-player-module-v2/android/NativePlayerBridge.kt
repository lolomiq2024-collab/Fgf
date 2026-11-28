package com.example.player

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.VideoView

/**
 * جسر تشغيل أصلي لأندرويد (يعمل على Android 5 و WebView 39 دون الاعتماد على WebView لتشغيل الفيديو).
 * اربطه بـ WebView عبر: webView.addJavascriptInterface(NativePlayerBridge(this, videoView, webView), "NativePlayer")
 */
class NativePlayerBridge(
    private val activity: Activity,
    private val videoView: VideoView,
    private val webView: WebView
) {

    init {
        videoView.setOnCompletionListener {
            notifyJs("window.__nativePlayerAdapter && window.__nativePlayerAdapter.notifyEnded()")
        }
        videoView.setOnErrorListener { _, what, extra ->
            notifyJs("window.__nativePlayerAdapter && window.__nativePlayerAdapter.notifyError('Native player error: $what / $extra')")
            true
        }
    }

    @JavascriptInterface
    fun playNative(url: String, mimeType: String) {
        activity.runOnUiThread {
            try {
                videoView.visibility = View.VISIBLE
                videoView.setVideoURI(Uri.parse(url))
                videoView.start()
            } catch (e: Exception) {
                openExternalIntent(url, mimeType)
            }
        }
    }

    @JavascriptInterface
    fun openExternalIntent(url: String, mimeType: String) {
        activity.runOnUiThread {
            try {
                val intent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(Uri.parse(url), if (mimeType.isNotBlank()) mimeType else "video/*")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(intent)
            } catch (e: Exception) {
                notifyJs("window.__nativePlayerAdapter && window.__nativePlayerAdapter.notifyError('No external player found')")
            }
        }
    }

    @JavascriptInterface
    fun pause() {
        activity.runOnUiThread {
            if (videoView.isPlaying) videoView.pause()
        }
    }

    @JavascriptInterface
    fun resume() {
        activity.runOnUiThread {
            videoView.start()
        }
    }

    @JavascriptInterface
    fun stop() {
        activity.runOnUiThread {
            videoView.stopPlayback()
            videoView.visibility = View.GONE
        }
    }

    @JavascriptInterface
    fun seekTo(positionMs: Int) {
        activity.runOnUiThread {
            videoView.seekTo(positionMs)
        }
    }

    private fun notifyJs(script: String) {
        activity.runOnUiThread {
            webView.loadUrl("javascript:$script")
        }
    }
}
