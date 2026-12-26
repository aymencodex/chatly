import { Controller, DynamicModule, Get, Res } from '@nestjs/common';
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
