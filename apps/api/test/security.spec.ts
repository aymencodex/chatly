import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'fs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { harden } from '../src/security';

it('sets headers, blocks foreign origins, weak passwords and brute force', async () => {
  const pg = new PGlite();
  await pg.exec(readFileSync('schema.sql', 'utf8'));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  const app = (await Test.createTestingModule({ imports: [AppModule.with(pg as any)] }).compile()).createNestApplication();
  harden(app);
  await app.init();
  const http = request(app.getHttpServer());

  const page = await http.get('/').expect(200);
  expect(page.headers['content-security-policy']).toContain("script-src 'self' 'sha256-");
  expect(page.headers['content-security-policy']).toContain("worker-src 'self'");
  expect(page.headers['content-security-policy']).toContain("manifest-src 'self'");
  expect(page.headers['x-frame-options']).toBe('DENY');
  expect(page.headers['x-powered-by']).toBeUndefined();
  expect(page.headers['cross-origin-opener-policy']).toBe('same-origin');
  expect(page.headers['cross-origin-resource-policy']).toBe('same-origin');
  expect(page.headers['x-permitted-cross-domain-policies']).toBe('none');
  expect(page.headers['x-dns-prefetch-control']).toBe('off');
  expect(page.headers['permissions-policy']).toContain('geolocation=()');
  // HSTS يُرسل في الإنتاج فقط (حتى لا يفرض HTTPS على بيئة التطوير المحلية)
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const prod = await http.get('/').expect(200);
    expect(prod.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
  await http.post('/auth/logout').set('Origin', 'https://evil.test').expect(403);
  await http.post('/auth/register').send({ email: 'a@b.dz', password: '12345678' }).expect(400);
  await http.post('/chat/send').send({ to: 'x', body: 'y' }).expect(401);
  // تخمين على عدة حسابات من نفس العنوان
  let last = 0;
  for (let i = 0; i < 62; i++) last = (await http.post('/auth/login').send({ email: `u${i}@b.dz`, password: 'wrongpass1' })).status;
  expect(last).toBe(429);
  await app.close();
  await pg.close();
}, 90_000);
