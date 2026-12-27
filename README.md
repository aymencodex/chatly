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
