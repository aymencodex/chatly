import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import { createHash } from 'crypto';
import { readFileSync, statSync } from 'fs';
import request from 'supertest';
import { AppModule } from '../src/app.module';

const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

it('serves the landing page, auth pages, manifest, version and download links', async () => {
  const pg = new PGlite();
  await pg.exec(readFileSync('schema.sql', 'utf8'));
  const app = (await Test.createTestingModule({ imports: [AppModule.with(pg as any)] }).compile()).createNestApplication();
  await app.init();
  const http = request(app.getHttpServer());

  const landing = await http.get('/').expect(200);
  expect(landing.text).toContain('/download/android');
  expect(landing.text).toContain('/download/windows');
  expect(landing.text).toContain('/login');
  expect(landing.text).toContain('/signup');
  expect(landing.text).toContain('أيمن');
  expect(landing.text).not.toContain('سارة');
  expect(landing.text).toContain('/qr.png');
  expect(landing.text).toContain('1.6.0');
  expect(landing.text).toContain('id="trust"');
  expect(landing.text).toContain('id="sha-win"');
  expect(landing.text).toContain('id="sha-apk"');
  expect(landing.text).toContain('تحديث تلقائي');

  for (const path of ['/app', '/login', '/signup', '/join/some-invite-token']) {
    const r = await http.get(path).expect(200);
    expect(r.text).toContain('Chatly');
    expect(r.text).toContain("api('/auth/me')");
  }
  const appPage = await http.get('/app').expect(200);
  expect(appPage.text).toContain('seal2'); // تشفير متعدد الأجهزة
  expect(appPage.text).toContain("'/chat/prefs'");
  expect(appPage.text).toContain('enablePush');
  expect(appPage.text).toContain("const VERSION='1.6.0'");
  expect(appPage.text).toContain("'/chat/statuses'");
  expect(appPage.text).toContain("'/chat/schedule'");
  expect(appPage.text).toContain("'/chat/drafts'");
  expect(appPage.text).toContain("'/chat/link/check?url='");
  expect(appPage.text).toContain('DESK.onUpdate(showDesktopUpdate)');
  expect(appPage.text).toContain('AND.downloadUpdate');
  expect(appPage.text).toContain('DESK?.installUpdate');
  expect(appPage.text).toContain('showLegacyUpdate');
  // المساعد الذكي: مرفقات ومكالمة صوتية، ولا توجد ملاحظة إرسال الرسائل إلى Google
  expect(appPage.text).toContain("'/chat/bot/upload?");
  expect(appPage.text).toContain('SpeechRecognition');
  expect(appPage.text).not.toContain('تُرسل إلى Google');
  // حزمة 1.6.x: مساعد داخل الدردشة، قصص، ثيمات، ألوان، حسابات محفوظة، صندوق مفاتيح، حذف دردشة
  expect(appPage.text).toContain('id="botPane"');
  expect(appPage.text).toContain('function openBot(');
  expect(appPage.text).toContain('function botSettingsSheet(');
  expect(appPage.text).toContain('function openViewer(');
  expect(appPage.text).toContain('function storyGroups(');
  expect(appPage.text).toContain("el('div','accentGrid'");
  expect(appPage.text).toContain("'/chat/keybox'");
  expect(appPage.text).toContain("'/chat/clear'");
  expect(appPage.text).toContain("'/auth/password/verify'");
  expect(appPage.text).toContain('keyboxPrompt');
  expect(appPage.text).toContain('savedAccounts');
  expect(appPage.text).toContain('signInAs');
  expect(appPage.text).toContain('deleteChatSheet');
  expect(appPage.text).toContain('function changePassword(');
  expect(appPage.text).toContain('thCard');
  expect(appPage.text).not.toContain('id="smart"');
  expect(appPage.text).not.toContain('loadSmart');
  expect(appPage.text).not.toContain('function apps(');
  expect(appPage.text).not.toContain("go('bot')");
  expect(appPage.text).not.toContain("view==='bot'");

  const sw = await http.get('/sw.js').expect(200);
  expect(sw.headers['content-type']).toContain('javascript');
  expect(sw.text).toContain('addEventListener');
  expect(sw.text).toContain('push');
  expect(sw.text).toContain("chatly-v1.6.0");
  const qr = await http.get('/qr.png').expect(200);
  expect(qr.headers['content-type']).toContain('image/png');
  expect(qr.body.length).toBeGreaterThan(100);
  const icon = await http.get('/icon-192.png').expect(200);
  expect(icon.headers['content-type']).toContain('image/png');
  expect(icon.body.length).toBeGreaterThan(100);

  const manifest = await http.get('/manifest.webmanifest').expect(200);
  expect(manifest.body.start_url).toBe('/app');
  expect(manifest.body.icons.some((x: any) => x.src === '/icon-192.png')).toBe(true);

  const winSize = statSync('public/downloads/Chatly-Windows.exe').size;
  const winHash = sha256('public/downloads/Chatly-Windows.exe');
  const apkSize = statSync('public/downloads/Chatly-Android.apk').size;
  const apkHash = sha256('public/downloads/Chatly-Android.apk');
  const win = await http.head('/download/windows').expect(200);
  expect(win.headers['content-disposition']).toContain('Chatly-Windows.exe');
  expect(Number(win.headers['content-length'])).toBe(winSize);
  const apk = await http.head('/download/android').expect(200);
  expect(apk.headers['content-disposition']).toContain('Chatly-Android.apk');
  expect(Number(apk.headers['content-length'])).toBe(apkSize);

  const health = await http.get('/health').expect(200);
  expect(health.body.status).toBe('ok');
  expect(health.body.version).toBe('1.6.0');
  const version = await http.get('/version').expect(200);
  expect(version.body.version).toBe('1.6.0');
  expect(version.body.android).toBe('1.6.0');
  expect(version.body.androidCode).toBe(5);
  expect(version.body.windows).toBe('1.6.0');
  // بيانات التحديث التلقائي تطابق الملفات الفعلية (الحجم + SHA-256)
  expect(version.body.files.windows).toEqual({
    version: '1.6.0', url: '/download/windows', size: winSize, sha256: winHash,
  });
  expect(version.body.files.android).toEqual({
    version: '1.6.0', code: 5, url: '/download/android', size: apkSize, sha256: apkHash,
  });
  expect(Array.isArray(version.body.changelog)).toBe(true);
  expect(version.body.changelog[0].version).toBe('1.6.0');
  expect(version.body.changelog[0].items.length).toBeGreaterThan(0);

  await app.close();
  await pg.close();
}, 60_000);
