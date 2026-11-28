# YouTube Queue & Internal Player Module

وحدة برمجية مستقلة (`Module`) لإدارة روابط وقوائم التشغيل، وتجهيز العناصر مسبقاً (`Prefetch`)، وتشغيلها عبر مشغّل وسائط داخلي (`InternalPlayerAdapter`) مع معالجة مرنة للأخطاء.

## المعمارية

1. **طبقة الإدخال والتحليل (`src/inputParser.ts`):** تحليل الروابط الفردية وروابط القوائم واستخراج المعرفات وبناء عناصر القائمة.
2. **العقود والواجهات (`src/types.ts`, `src/interfaces.ts`):** فصل منطق القائمة والحالة عن مصدر الاستخراج (`StreamExtractor`) ومحرّك التشغيل (`InternalPlayerAdapter`).
3. **إدارة القائمة والأخطاء (`src/queueManager.ts`):**
   - التجهيز المسبق للعنصر التالي في الخلفية.
   - إعادة المحاولة التدريجية لأخطاء الشبكة.
   - إعادة استخراج الرابط عند انتهاء صلاحيته أثناء التشغيل.
   - إيقاف التخطي التلقائي بعد حد أقصى من الأعطال المتتالية لحماية القائمة.

## فهرس القوائم

يُقرأ الفهرس من
[`playlists.json`](https://github.com/lolomiq2024-collab/yt-playlists/blob/main/playlists.json)
عند كل استدعاء، فتظهر التعديلات عليه دون تغيير الكود (قد تتأخر دقائق بسبب التخزين المؤقت).

```ts
const catalog = await loadCatalog(); // [{ kind, name, playlistId | videoId }]
await manager.openEntry(catalog[0]!); // يستبدل القائمة الحالية ويشغّل
```

كل عنصر يحمل `name` مع `id` (قائمة تشغيل) أو `video` (فيديو منفرد).
تشغيل القوائم يحتاج إلى تنفيذ `resolvePlaylistIds` في `StreamExtractor`.

## التحكم والأذان

```ts
manager.pause();
await manager.resume();
manager.stop();

manager.beginInterruption(); // عند بدء الأذان
await manager.endInterruption(); // بعد انتهائه
```

- لا يُستأنف التشغيل بعد الأذان إذا كان المستخدم قد أوقفه، قبله أو أثناءه.
- أي طلب تشغيل أثناء الأذان يبدأ بعد انتهائه.
- يجب أن يحترم المشغّل `pause()` و`stop()` حتى أثناء تنفيذ `loadAndPlay`.

## التشغيل والبناء

```bash
npm install
npm run build
npm start
```

## ربط المشغّل ومصدر الاستخراج

قم بتطبيق واجهتي `StreamExtractor` و`InternalPlayerAdapter` حسب منصتك (Web / Android / Desktop / Server)، ثم مرّرهما إلى `PlaylistPlaybackManager`.
