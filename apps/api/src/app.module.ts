import { Controller, DynamicModule, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { createHash } from 'crypto';
import { existsSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { AuthController, Db, DB } from './auth';
import { ChatController, Hub } from './chat';
import { ExtrasController, AuthExtrasController, IdController } from './extras';
import { MediaController } from './media';
import { PushService } from './push';

const root = process.cwd();
const file = (...parts: string[]) => join(root, 'public', ...parts);

export const APP_VERSION = '1.6.0';
export const ANDROID_VERSION = '1.6.0';
export const ANDROID_CODE = 5;
export const WINDOWS_VERSION = '1.6.0';

type FileMeta = { version: string; code?: number; url: string; size: number; sha256: string };
const metaCache: Record<string, FileMeta> = {};
// معلومات الملفات تُحسب مرة واحدة (الحجم + بصمة SHA-256) حتى يتحقق التطبيق من سلامة التحديث
function fileMeta(name: string, version: string, url: string, code?: number): FileMeta | null {
  if (metaCache[name]) return metaCache[name];
  const p = file('downloads', name);
  if (!existsSync(p)) return null;
  const meta: FileMeta = {
    version,
    ...(code ? { code } : {}),
    url,
    size: statSync(p).size,
    sha256: createHash('sha256').update(readFileSync(p)).digest('hex'),
  };
  metaCache[name] = meta;
  return meta;
}

export const CHANGELOG = [
  { version: '1.6.0', title: 'Chatly 1.6 — حالات، محفوظات، ذكاء بالدارجة وحماية من الروابط', items: [
    'الحالات (Stories) بملء الشاشة مع الرد على القصة، متابعة المشاهدين، الحذف، ودائرة الأصدقاء المقربين',
    'الرسائل المحفوظة (Saved Messages) في محادثة خاصة بك، ومسودات محفوظة في السحابة ومشفرة طرفاً لطرف',
    'ثيمات للمحادثات ببطاقات معاينة مع اسم اللون، وحذف الدردشة من قائمتك فقط دون التأثير على الطرف الآخر',
    'لوحة ألوان جديدة (10 ألوان + لون مخصص)، وحسابات محفوظة على الجهاز تتطلب كلمة المرور بعد تسجيل الخروج',
    'فك تشفير كل رسائلك على جميع أجهزة حسابك عبر صندوق مفاتيح مغلَّف بكلمة المرور (الخادم لا يستطيع فتحه)',
    'استطلاعات رأي وأحداث وقوائم مشتركة داخل المجموعات',
    'وضع توفير البيانات «2G» لاستهلاك أقل للإنترنت',
    'دارجة AI: ترجمة بين الدارجة الجزائرية والفصحى والفرنسية والإنجليزية وتفريغ صوتي مترجم',
    'المساعد الذكي من تطوير المبرمج أيمن (يعمل بنماذج ذكاء اصطناعي سحابية): أول عنصر في قائمة الدردشة، إعدادات خاصة بالاسم والوصف واللون ونبرة الرد، صور من الجهاز أو بالكاميرا وملفات PDF وصوت، رسائل صوتية، ومكالمة صوتية مباشرة مع المساعد',
    'ماسح الروابط المشبوهة والتصيّد مع تحذير قبل الفتح وإمكانية الإبلاغ',
    'تذكيرات أعياد الميلاد والمناسبات الوطنية، ورسائل مجدولة ورسائل صامتة 🌙',
  ] },
  { version: '1.5.1', title: 'Chatly 1.5.1 — تحديثات تلقائية وأمان أقوى', items: [
    'تحديث تلقائي داخل التطبيق: تطبيق Windows يُنزّل التحديث في الخلفية ويتحقق من بصمة SHA-256 ثم يثبّته بضغطة «تحديث الآن» ويعيد تشغيل نفسه',
    'تطبيق الأندرويد يكتشف التحديث الجديد داخل التطبيق ويُنزّله ويفتح شاشة التثبيت مباشرة دون تحميل يدوي',
    'تشديد الحماية: HSTS و Cross-Origin-Opener-Policy وحماية أفضل للجلسات، وبصمات SHA-256 للملفات منشورة على صفحة التحميل',
    'إصلاحات وتحسينات عامة',
  ] },
  { version: '1.5.0', title: 'Chatly 1.5 — تحديث كبير', items: [
    'إصلاح فك التشفير على هذا الجهاز مع تشفير متعدد الأجهزة ومجموعات مشفرة طرفاً لطرف',
    'رد واقتباس، تفاعلات، تعديل، تثبيت، تحويل، بحث داخل المحادثة، اختيار إيموجي وملصقات',
    'كتم وتثبيت وأرشفة المحادثات، الرسائل المختفية، قفل التطبيق برمز PIN',
    'مكالمات: سجل مكالمات، إشعار مكالمة فائتة، رنين وتركيز تلقائي على Windows، مشاركة الشاشة',
    'ذكاء اصطناعي: ترجمة، ردود ذكية، ملخص للمجموعة، تفريغ صوتي',
    'روابط دعوة المجموعات وصورتها والإشارات @، PWA وإشعارات Web Push للآيفون، تحديث تلقائي والتخزين دون اتصال',
  ] },
  { version: '1.4.0', title: 'الإشعارات والمكالمات في الخلفية', items: [
    'خدمة أمامية لأندرويد تُبقي الإشعارات والمكالمات شغالة بعد الخروج من التطبيق',
    'تطبيق Windows يبقى في شريط النظام ويُظهر الإشعارات والمكالمات',
  ] },
];

@Controller()
export class AppController {
  @Get('health')
  check() {
    return {
      status: 'ok',
      version: APP_VERSION,
      email: !!(process.env.BREVO_API_KEY && process.env.MAIL_FROM),
      ai: !!process.env.GEMINI_API_KEY,
    };
  }

  @Get('version')
  version() {
    const win = fileMeta('Chatly-Windows.exe', WINDOWS_VERSION, '/download/windows');
    const apk = fileMeta('Chatly-Android.apk', ANDROID_VERSION, '/download/android', ANDROID_CODE);
    return {
      version: APP_VERSION, android: ANDROID_VERSION, androidCode: ANDROID_CODE, windows: WINDOWS_VERSION,
      files: { windows: win, android: apk },
      changelog: CHANGELOG,
      downloads: { android: '/download/android', windows: '/download/windows' },
    };
  }

  // رابط دعوة مجموعة: نفس التطبيق، والواجهة تنضم بعد تسجيل الدخول
  @Get('join/:token')
  join(@Param('token') _token: string, @Res() res: Response) {
    res.sendFile(file('index.html'));
  }

  @Get('sw.js')
  sw(@Res() res: Response) {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.type('application/javascript').sendFile(file('sw.js'));
  }

  @Get('qr.png')
  qr(@Res() res: Response) {
    res.sendFile(file('qr.png'));
  }

  @Get('icon-192.png')
  icon192(@Res() res: Response) {
    res.sendFile(file('icon-192.png'));
  }

  // تشخيص البريد: يتحقق من صلاحية مفتاح Brevo ومن أن بريد المرسل مُفعّل، دون كشف أي مفاتيح
  @Get('health/mail')
  async mailCheck(@Query('test') test?: string) {
    const key = (process.env.BREVO_API_KEY ?? '').trim();
    const from = (process.env.MAIL_FROM ?? '').trim();
    const out: Record<string, unknown> = {
      configured: !!(key && from),
      keyLooksLikeApiKey: /^xkeysib-[A-Za-z0-9_-]+$/.test(key),
      keyPrefix: key ? key.slice(0, 9) : null,
      fromMasked: from.includes('@') ? from.replace(/^(.).*(@.*)$/, '$1***$2') : '(not an email)',
      fromHasSpaces: /\s/.test(from),
    };
    if (!key || !from) return out;
    try {
      const headers = { 'api-key': key, Accept: 'application/json' };
      const a = await fetch('https://api.brevo.com/v3/account', { headers, signal: AbortSignal.timeout(15000) });
      const aj: any = await a.json().catch(() => null);
      out.accountStatus = a.status;
      if (!a.ok) out.accountMessage = aj?.message ?? aj?.error ?? 'unknown';
      const s = await fetch('https://api.brevo.com/v3/senders', { headers, signal: AbortSignal.timeout(15000) });
      const sj: any = await s.json().catch(() => null);
      out.sendersStatus = s.status;
      if (!s.ok) out.sendersMessage = sj?.message ?? sj?.error ?? 'unknown';
      else {
        const senders: any[] = Array.isArray(sj?.senders) ? sj.senders : [];
        const match = senders.find((x) => String(x?.email ?? '').toLowerCase() === from.toLowerCase());
        out.sendersCount = senders.length;
        out.senderVerified = !!match && !!match.active;
      }
      if (test === '1') {
        const t = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            sender: { name: process.env.BREVO_SENDER_NAME || 'Chatly', email: from },
            to: [{ email: from }],
            subject: 'Chatly: اختبار البريد',
            textContent: 'هذه رسالة اختبار من Chatly. إذا وصلتك فهذا يعني أن إعداد البريد يعمل.',
          }),
        });
        const tj: any = await t.json().catch(() => null);
        out.sendStatus = t.status;
        out.sendOk = t.ok;
        out.sendMessage = tj?.messageId ?? tj?.message ?? tj?.error ?? (t.ok ? 'ok' : 'unknown');
      }
    } catch (e: any) {
      out.error = String(e?.message ?? e).slice(0, 200);
    }
    return out;
  }

  // الصفحة التعريفية: تسجيل الدخول + أزرار التحميل
  @Get()
  landing(@Res() res: Response) {
    res.sendFile(file('landing.html'));
  }

  // معاينة تصميم مستقلة (Liquid Glass): صفحة ثابتة لا تمس التطبيق الأساسي
  @Get(['preview-liquid', 'preview-liquid.html'])
  previewLiquid(@Res() res: Response) {
    res.set({
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'Cache-Control': 'no-cache',
    });
    res.type('html').sendFile(file('preview-liquid.html'));
  }

  // تطبيق الدردشة (يعرض شاشة الدخول إن لم تكن مسجلاً)
  @Get(['app', 'login', 'signup'])
  appPage(@Res() res: Response) {
    res.sendFile(file('index.html'));
  }

  @Get('download/android')
  android(@Res() res: Response) {
    this.download(res, 'Chatly-Android.apk');
  }

  @Get('download/windows')
  windows(@Res() res: Response) {
    this.download(res, 'Chatly-Windows.exe');
  }

  @Get('download')
  downloadsPage(@Res() res: Response) {
    res.sendFile(file('landing.html'));
  }

  private download(res: Response, name: string) {
    const path = file('downloads', name);
    if (!existsSync(path)) {
      res.status(404).json({ message: 'الملف غير متوفر حالياً' });
      return;
    }
    res.download(path, name, (err) => {
      if (err && !res.headersSent) res.status(404).json({ message: 'الملف غير متوفر حالياً' });
    });
  }

  @Get('logo.png')
  logo(@Res() res: Response) {
    res.sendFile(file('logo.png'));
  }

  @Get('manifest.webmanifest')
  manifest() {
    return {
      name: 'Chatly',
      short_name: 'Chatly',
      description: 'دردشة سريعة وآمنة مع تشفير طرف-لطرف',
      start_url: '/app',
      scope: '/',
      display: 'standalone',
      orientation: 'any',
      background_color: '#0f1420',
      theme_color: '#0a5cff',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/logo.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      ],
      shortcuts: [
        { name: 'المحادثات', url: '/app', icons: [{ src: '/logo.png', sizes: '512x512', type: 'image/png' }] },
        { name: 'المساعد الذكي', url: '/app#bot', icons: [{ src: '/logo.png', sizes: '512x512', type: 'image/png' }] },
      ],
    };
  }

  @Get('e2e.js')
  e2e(@Res() res: Response) {
    res.sendFile(file('e2e.js'));
  }

  @Get('landing.js')
  landingJs(@Res() res: Response) {
    res.sendFile(file('landing.js'));
  }

  // الإصدار الثاني من الواجهة (Liquid Glass Premium): يُحمَّل بعد السكربت الأساسي
  @Get('v2.css')
  v2css(@Res() res: Response) {
    res.set('Cache-Control', 'no-cache');
    res.type('text/css').sendFile(file('v2.css'));
  }

  @Get('v2.js')
  v2js(@Res() res: Response) {
    if (!existsSync(file('v2.js'))) return res.status(404).end();
    res.set('Cache-Control', 'no-cache');
    res.type('application/javascript').sendFile(file('v2.js'));
  }
}

export class AppModule {
  static with(db: Db): DynamicModule {
    return { module: AppModule, controllers: [AppController, AuthController, ChatController, MediaController, ExtrasController, AuthExtrasController, IdController], providers: [AuthController, Hub, PushService, { provide: DB, useValue: db }] };
  }
}
