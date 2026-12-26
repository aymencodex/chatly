import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'fs';
import request from 'supertest';
import { AppModule } from '../src/app.module';

it('serves the landing page, auth pages, manifest and download links', async () => {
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

  for (const path of ['/app', '/login', '/signup']) {
    const r = await http.get(path).expect(200);
    expect(r.text).toContain('Chatly');
    expect(r.text).toContain("api('/auth/me')");
  }

  const manifest = await http.get('/manifest.webmanifest').expect(200);
  expect(manifest.body.start_url).toBe('/app');

  const win = await http.head('/download/windows').expect(200);
  expect(win.headers['content-disposition']).toContain('Chatly-Windows.exe');
  const apk = await http.head('/download/android').expect(200);
  expect(apk.headers['content-disposition']).toContain('Chatly-Android.apk');

  const health = await http.get('/health').expect(200);
  expect(health.body.status).toBe('ok');

  await app.close();
  await pg.close();
}, 60_000);
