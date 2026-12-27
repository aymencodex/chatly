import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'fs';
import request from 'supertest';
import { AppModule } from '../src/app.module';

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
  expect(landing.text).toContain('1.5');

  for (const path of ['/app', '/login', '/signup', '/join/some-invite-token']) {
    const r = await http.get(path).expect(200);
    expect(r.text).toContain('Chatly');
    expect(r.text).toContain("api('/auth/me')");
  }
  const appPage = await http.get('/app').expect(200);
  expect(appPage.text).toContain('seal2'); // تشفير متعدد الأجهزة
  expect(appPage.text).toContain("'/chat/prefs'");
  expect(appPage.text).toContain('enablePush');

  const sw = await http.get('/sw.js').expect(200);
  expect(sw.headers['content-type']).toContain('javascript');
  expect(sw.text).toContain('addEventListener');
  expect(sw.text).toContain('push');
  const qr = await http.get('/qr.png').expect(200);
  expect(qr.headers['content-type']).toContain('image/png');
  expect(qr.body.length).toBeGreaterThan(100);
  const icon = await http.get('/icon-192.png').expect(200);
  expect(icon.headers['content-type']).toContain('image/png');
  expect(icon.body.length).toBeGreaterThan(100);

  const manifest = await http.get('/manifest.webmanifest').expect(200);
  expect(manifest.body.start_url).toBe('/app');
  expect(manifest.body.icons.some((x: any) => x.src === '/icon-192.png')).toBe(true);

  const win = await http.head('/download/windows').expect(200);
  expect(win.headers['content-disposition']).toContain('Chatly-Windows.exe');
  const apk = await http.head('/download/android').expect(200);
  expect(apk.headers['content-disposition']).toContain('Chatly-Android.apk');

  const health = await http.get('/health').expect(200);
  expect(health.body.status).toBe('ok');
  expect(health.body.version).toBe('1.5.0');
  const version = await http.get('/version').expect(200);
  expect(version.body.version).toBe('1.5.0');
  expect(version.body.android).toBe('1.5');
  expect(version.body.windows).toBe('1.5.0');
  expect(Array.isArray(version.body.changelog)).toBe(true);
  expect(version.body.changelog[0].items.length).toBeGreaterThan(0);

  await app.close();
  await pg.close();
}, 60_000);
