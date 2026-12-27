# Chatly — تطبيق دردشة (ويب + كمبيوتر + أندرويد)

خادم NestJS أحادي + واجهة ويب PWA + أغلفة لتطبيقات الكمبيوتر والأندرويد.
المعمارية في `docs/ARCHITECTURE.md` والأمان في `docs/SECURITY.md`.

## التشغيل المحلي (بدون Docker)

المتطلبات: Node.js 22+ و pnpm 10.

    pnpm install
    pnpm dev            # http://localhost:3000

- بلا أي إعداد: تُستعمل قاعدة بيانات PGlite مدمجة في `.data/pg` (لا تحتاج Docker ولا PostgreSQL).
- في التطوير يظهر رمز التحقق في نافذة الخادم إن لم يكن مزوّد البريد مضبوطاً.
- لاستعمال PostgreSQL عبر Docker بدلاً من PGlite: انسخ `.env.example` إلى `.env`، ضع `POSTGRES_PASSWORD`، ثم `docker compose up -d`.
- `pnpm test` يشغّل الاختبارات، و`pnpm build` يبني الخادم.

الصفحات:
- `/` الصفحة التعريفية (تسجيل الدخول + أزرار التحميل)
- `/login` و`/signup` و`/app` تطبيق الدردشة
- `/download/windows` و`/download/android` ملفات التطبيقات
- `/health` حالة الخادم

## البريد الإلكتروني (Brevo)

1. أنشئ حساباً مجانياً في <https://www.brevo.com> (300 رسالة/يوم).
2. من **Senders & Domains** أضف بريد المرسل وتحقّق منه، واضبط `MAIL_FROM` عليه.
3. من **SMTP & API → API Keys** أنشئ مفتاحاً (يبدأ بـ `xkeysib-`) وضعه في `BREVO_API_KEY`.
4. أعد تشغيل الخادم. في الإنتاج تُرسل الرموز عبر Brevo؛ وإن غاب المفتاح يُرجع الطلب 503.

## النشر السحابي 24/24 (Render + Neon)

1. **Neon** (<https://neon.tech>): أنشئ مشروعاً وانسخ رابط الاتصال `postgresql://...` إلى `DATABASE_URL`.
2. **GitHub**: ارفع المشروع إلى مستودع (يمكن استعمال `git init` ثم `git push`).
3. **Render** (<https://render.com>): أنشئ Blueprint واختر المستودع؛ يقرأ `render.yaml` تلقائياً.
   أضف متغيرات البيئة: `DATABASE_URL`، `BREVO_API_KEY`، `MAIL_FROM`، (و`GEMINI_API_KEY` اختيارياً).
4. `schema.sql` يُنشئ الجداول تلقائياً عند أول إقلاع.
5. `.github/workflows/keepalive.yml` يطلب `/health` كل 10 دقائق ويمنع نوم نسخة Render المجانية.

## تطبيقات سطح المكتب والهاتف

- **Windows (EXE)**: المصدر في `desktop/` (Electron). البناء: `cd desktop && npm install && npm run build`، ثم انسخ `desktop/dist/Chatly-Windows.exe` إلى `apps/api/public/downloads/`.
- **Android (APK)**: المصدر في `android/`. البناء عبر `android/build.ps1` (يحتاج Android SDK + JDK)، والنتيجة تُنسخ إلى `apps/api/public/downloads/Chatly-Android.apk`.
- التطبيقان يفتحان الموقع المنشور (`https://chatly-xlun.onrender.com/app` افتراضياً)؛ لتغيير العنوان عدّل `DEFAULT_URL` في `desktop/main.js` و`START_URL` في `android/.../MainActivity.java` ثم أعد البناء.

## التحديث التلقائي والإصدارات

- عند إصدار نسخة جديدة ارفع الرقم في: `APP_VERSION` و`ANDROID_VERSION` و`WINDOWS_VERSION` و`ANDROID_CODE` في `apps/api/src/app.module.ts`، و`VERSION` في `index.html`، و`version` في `desktop/package.json` و`package-lock.json`، و`versionCode`/`versionName` في `android/AndroidManifest.xml`، و`ChatlyAndroid/...` في كود أندرويد، و`CACHE` في `sw.js`.
- أعد بناء EXE وAPK وضعهما في `apps/api/public/downloads/` ضمن نفس الالتزام قبل النشر؛ لأن `/version` ينشر الحجم وSHA-256 للملفين، وتطبيق Windows يرفض أي ملف لا تطابق بصمته.
- **تطبيق Windows**: يفحص `/version` تلقائياً عند الإقلاع وكل ساعتين (وكذلك من قائمة التطبيق أو شريط النظام)، ينزّل EXE في الخلفية داخل مجلد `updates` في بيانات التطبيق، يتحقق من SHA-256، ثم يثبّته بزر «تحديث الآن» أو تلقائياً عند الخروج. يجب أن يكون مجلد ملف EXE قابلاً للكتابة (نسخة portable).
- **تطبيق Android**: يقارن `versionCode` مع `/version.files.android.code`؛ أبقِ `versionCode` تصاعدياً ووقّع كل نسخة بنفس `android/chatly-release.keystore`، وإلا يرفض النظام التثبيت فوق النسخة القديمة.
- **شهادة Windows**: تحذير SmartScreen لا يختفي إلا بتوقيع EXE بشهادة توقيع كود موثوقة (OV/EV). عند توفّرها مرّر `CSC_LINK` و`CSC_KEY_PASSWORD` لـ electron-builder قبل `npm run build`؛ الشهادة الموقعة ذاتياً لا تزيل التحذير.
