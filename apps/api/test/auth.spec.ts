import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'fs';
import request from 'supertest';
import { AppModule } from '../src/app.module';

it('register, verify, login, logout and failure cases', async () => {
  const pg = new PGlite();
  await pg.exec(readFileSync('schema.sql', 'utf8'));
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const ref = await Test.createTestingModule({ imports: [AppModule.with(pg as any)] }).compile();
  const app = ref.createNestApplication();
  await app.init();
  const http = request.agent(app.getHttpServer());
  const user = { email: 'a@test.dz', password: 'Str0ng-pass-1' };

  await http.get('/health').expect(200);
  await http.get('/').expect(200);
  await http.post('/auth/register').send({ email: 'bad', password: '1' }).expect(400);
  await http.post('/auth/register').send(user).expect(201);
  const code = String(log.mock.calls[0][0]).slice(-6);
  await http.post('/auth/login').send(user).expect(401); // غير مفعل
  await http.post('/auth/verify').send({ ...user, code: 'xxxxxx' }).expect(400);
  await http.post('/auth/verify').send({ ...user, password: 'otherpass1', code }).expect(400);
  await http.post('/auth/verify').send({ ...user, code }).expect(200);
  await http.post('/auth/login').send({ ...user, password: 'wrongpass1' }).expect(401);
  const res = await http.post('/auth/login').send(user).expect(200);
  const cookie = res.headers['set-cookie'][0];
  expect(cookie).toContain('HttpOnly');
  await http.get('/auth/me').expect(200, { email: user.email, username: null, name: null, birthday: null });
  await http.post('/auth/profile').send({ username: 'A!', name: 'x' }).expect(400);
  await http.post('/auth/profile').send({ username: 'aymen', name: 'Aymen' }).expect(200);
  await http.post('/auth/password/change').send({ password: 'wrongpass1', newPassword: 'newpass123' }).expect(400);
  await http.post('/auth/password/change').send({ password: user.password, newPassword: 'newpass123' }).expect(200);
  await http.post('/auth/password/forgot').send(user).expect(200);
  const reset = String(log.mock.calls.at(-1)![0]).slice(-6);
  await http.post('/auth/password/reset').send({ ...user, code: 'xxxxxx' }).expect(400);
  await http.post('/auth/password/reset').send({ ...user, code: reset }).expect(200);
  await http.get('/auth/me').expect(401); // الاستعادة تنهي كل الجلسات
  await http.post('/auth/password/reset').send({ ...user, code: reset }).expect(400); // الرمز لمرة واحدة
  await http.post('/auth/login').send(user).expect(200);
  const two = { email: 'b@test.dz', password: 'Str0ng-pass-1' };
  await http.post('/auth/register').send(two).expect(201);
  await http.post('/auth/verify').send({ ...two, code: String(log.mock.calls.at(-1)![0]).slice(-6) }).expect(200);
  await http.post('/auth/login').send(two).expect(200);
  expect((await http.get('/auth/accounts')).body).toHaveLength(2);
  await http.post('/auth/switch').send({ email: user.email }).expect(200);
  expect((await http.get('/auth/me')).body.email).toBe(user.email);
  await http.post('/auth/switch').send({ email: 'x@test.dz' }).expect(401);
  const other = request.agent(app.getHttpServer());
  await other.post('/auth/login').send(user).expect(200);
  expect((await http.get('/auth/sessions').expect(200)).body).toHaveLength(2);
  await http.post('/auth/sessions/revoke-others').expect(200);
  await other.get('/auth/me').expect(401);
  await http.post('/auth/phone/send').send({ phone: '0550' }).expect(400);
  await http.post('/auth/phone/send').send({ phone: '+213550000000' }).expect(200);
  const sms = String(log.mock.calls.at(-1)![0]).slice(-6);
  await http.post('/auth/phone/verify').send({ code: 'xxxxxx' }).expect(400);
  await http.post('/auth/phone/verify').send({ code: sms }).expect(200);
  await http.post('/auth/logout').expect(204);
  await request(app.getHttpServer()).get('/auth/me').set('Cookie', cookie).expect(401);
  await app.close();
  await pg.close();
}, 60_000);
