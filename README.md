# youtube-queue-player-module

وحدة TypeScript لإدارة قائمة تشغيل فيديوهات يوتيوب، مستقلة عن أي إطار عمل،
وتدعم الإيقاف المؤقت أثناء الأذان ثم الاستئناف بعده.

## التشغيل

```bash
npm install
npm run build
npm run demo
```

## الاستخدام

```ts
import { QueueManager, type VideoPlayer } from "youtube-queue-player-module";

const player: VideoPlayer = createMyPlayer(); // محوّلك الخاص
const queue = new QueueManager(player);

queue.addFromInput("https://youtu.be/dQw4w9WgXcQ?t=30");
queue.play();

// عند بدء الأذان
queue.beginInterruption();
// بعد انتهائه
queue.endInterruption();
```

## الملفات

| الملف | الدور |
|---|---|
| `src/types.ts` | أنواع البيانات |
| `src/interfaces.ts` | واجهة المشغّل `VideoPlayer` والمستمع `QueueListener` |
| `src/inputParser.ts` | تحليل الروابط والمعرّفات |
| `src/queueManager.ts` | منطق القائمة والتشغيل |
| `src/index.ts` | نقطة التصدير |
| `src/demo.ts` | عرض تجريبي بمشغّل وهمي |

## السلوك

- **الأذان:** لا يستأنف التشغيل بعده إلا إذا كان يعمل قبله. الضغط على `pause()` أثناءه يلغي الاستئناف،
  و`play()` أثناءه يؤجل التشغيل إلى ما بعده.
- **التكرار:** `off` أو `one` أو `all` عبر `setRepeat`.
- **الأخطاء:** يتخطى الفيديو المعطّل، ويتوقف إذا فشلت محاولات بعدد عناصر القائمة على التوالي.
- **قوائم تشغيل يوتيوب:** يتعرف `parseInput` على روابطها، لكن `addFromInput` يعيد `null` لها
  لأن جلب عناصرها يحتاج إلى YouTube API.

## كتابة المحوّل

يجب أن ينفّذ المحوّل واجهة `VideoPlayer`: الدوال `load` و`play` و`pause` و`stop`،
وتسجيل `onEnded` و`onError`. مع YouTube IFrame API تقابلها `loadVideoById` و`playVideo`
و`pauseVideo` و`stopVideo`، وحدثا `onStateChange` (الحالة `ENDED`) و`onError`.

ملاحظة: إذا بدأ الأذان قبل أن يبدأ الفيديو فعلياً (أثناء التحميل)، فعلى المحوّل
أن يحترم `pause()` ولا يترك التشغيل التلقائي يبدأ بعدها.
