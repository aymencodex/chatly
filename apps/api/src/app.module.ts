import { Controller, DynamicModule, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { existsSync } from 'fs';
import { join } from 'path';
import { AuthController, Db, DB } from './auth';
import { ChatController, Hub } from './chat';
import { MediaController } from './media';

const root = process.cwd();
const file = (...parts: string[]) => join(root, 'public', ...parts);

@Controller()
export class AppController {
  @Get('health')
  check() {
    return {
      status: 'ok',
      email: !!(process.env.BREVO_API_KEY && process.env.MAIL_FROM),
      ai: !!process.env.GEMINI_API_KEY,
    };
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
      start_url: '/app',
      display: 'standalone',
      background_color: '#0f1420',
      theme_color: '#0a5cff',
      icons: [{ src: '/logo.png', sizes: '512x512', type: 'image/png' }],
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
}

export class AppModule {
  static with(db: Db): DynamicModule {
    return { module: AppModule, controllers: [AppController, AuthController, ChatController, MediaController], providers: [AuthController, Hub, { provide: DB, useValue: db }] };
  }
}
