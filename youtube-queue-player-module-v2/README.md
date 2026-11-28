# YouTube Queue & Native Player Module (No WebView Video)

وحدة برمجية لإدارة روابط وقوائم التشغيل وتشغيلها **خارج WebView** عبر مشغّل أصلي (`ExoPlayer` / `VideoView`) أو عبر `Android Intent` لمشغّل خارجي (`VLC` / `MX Player` / مشغّل النظام)، مما يحل مشكلة إصدارات `WebView` القديمة مثل `WebView 39` على شاشات Android 5.

## الملفات الأساسية

- `src/types.ts`: عقود البيانات وحالات التشغيل والأخطاء.
- `src/inputParser.ts`: تحليل الروابط الفردية وروابط القوائم واستخراج المعرفات.
- `src/interfaces.ts`: واجهات `StreamExtractor` و`InternalPlayerAdapter`.
- `src/queueManager.ts`: إدارة القائمة، التجهيز المسبق (`Prefetch`)، وإعادة المحاولة ومعالجة الأخطاء.
- `src/nativeBridgePlayer.ts`: محوّل تشغيل **لا يعتمد على WebView**؛ يمرر رابط البث مباشرة إلى جسر النظام الأصلي (`window.NativePlayer`).
- `android/NativePlayerBridge.kt`: نموذج جسر Kotlin جاهز لربط التطبيق على أندرويد بمشغّل أصلي أو مشغّل خارجي عبر `Intent`.

## البناء والتشغيل

```bash
npm install
npm run build
npm start
```
