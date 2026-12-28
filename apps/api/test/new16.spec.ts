import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Hub } from '../src/chat';

it('supports key vault, password verify, clear chat and cross-device key ring', async () => {
  const pg = new PGlite();
  await pg.exec(readFileSync('schema.sql', 'utf8'));
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const app = (await Test.createTestingModule({ imports: [AppModule.with(pg as any)] }).compile()).createNestApplication();
  app.get(Hub).attach(app.getHttpServer());
  await app.listen(0, '127.0.0.1');
  const server = app.getHttpServer();

  async function join(username: string) {
    const http = request.agent(server);
    const user = { email: `${username}@test.dz`, password: 'Str0ng-pass-1' };
    await http.post('/auth/register').send(user).expect(201);
    await http.post('/auth/verify').send({ ...user, code: String(log.mock.calls.at(-1)![0]).slice(-6) }).expect(200);
    await http.post('/auth/login').send(user).expect(200);
    await http.post('/auth/profile').send({ username, name: username }).expect(200);
    return { http, email: user.email };
  }
  const ali = await join('ali');
  const sara = await join('sara');
  const mona = await join('mona');
  const kimi = await join('kimi');

  for (const [a, b] of [[ali, 'sara'], [ali, 'mona'], [sara, 'mona']] as const) {
    const other = b === 'sara' ? sara : b === 'mona' ? mona : ali;
    const aName = a === ali ? 'ali' : 'sara';
    await a.http.post('/chat/friends').send({ username: b }).expect(200);
    await other.http.post('/chat/friends').send({ username: aName }).expect(200);
  }

  // ---------- 1) صندوق مفاتيح الحساب ----------
  const box1 = { v: 1, it: 150000, salt: 'c2FsdA==', iv: 'aXY=', ct: 'Y3Q=' };
  const box2 = { ...box1, ct: 'bmV3' };
  await request(server).get('/chat/keybox').expect(401);
  await request(server).post('/chat/keybox').send({ blob: box1 }).expect(401);
  expect((await kimi.http.get('/chat/keybox').expect(200)).body).toEqual({ blob: null });
  await kimi.http.post('/chat/keybox').send({}).expect(400);
  await kimi.http.post('/chat/keybox').send({ blob: 'x' }).expect(400);
  await kimi.http.post('/chat/keybox').send({ blob: { x: 'a'.repeat(13000) } }).expect(400);
  await kimi.http.post('/chat/keybox').send({ blob: box1 }).expect(200, { ok: true });
  expect((await kimi.http.get('/chat/keybox').expect(200)).body).toEqual({ blob: box1 });
  await kimi.http.post('/chat/keybox').send({ blob: box2 }).expect(200, { ok: true });
  expect((await kimi.http.get('/chat/keybox').expect(200)).body).toEqual({ blob: box2 });

  // ---------- 2) تأكيد كلمة المرور الحالية ----------
  await request(server).post('/auth/password/verify').send({ password: 'Str0ng-pass-1' }).expect(401);
  await kimi.http.post('/auth/password/verify').send({ password: 'wrong-pass-1' }).expect(400);
  await kimi.http.post('/auth/password/verify').send({ password: 'Str0ng-pass-1' }).expect(200, { ok: true });
  expect((await kimi.http.get('/auth/me').expect(200)).body.email).toBe(kimi.email);

  // تغيير كلمة المرور يحذف الصندوق القديم (العميل يعيد تغليفه بالجديدة)
  await kimi.http.post('/auth/password/change').send({ password: 'Str0ng-pass-1', newPassword: 'New-pass-123' }).expect(200);
  expect((await kimi.http.get('/chat/keybox').expect(200)).body).toEqual({ blob: null });
  await kimi.http.post('/chat/keybox').send({ blob: box1 }).expect(200, { ok: true });
  await request(server).post('/auth/login').send({ email: kimi.email, password: 'Str0ng-pass-1' }).expect(401);
  await request(server).post('/auth/login').send({ email: kimi.email, password: 'New-pass-123' }).expect(200);

  // استعادة كلمة المرور تحذف الصندوق وكل الجلسات
  await kimi.http.post('/auth/password/forgot').send({ email: kimi.email }).expect(200);
  const code = String(log.mock.calls.at(-1)![0]).slice(-6);
  await kimi.http.post('/auth/password/reset').send({ email: kimi.email, code, password: 'Reset-pass-123' }).expect(200);
  await kimi.http.get('/chat/keybox').expect(401);
  const k2 = request.agent(server);
  await k2.post('/auth/login').send({ email: kimi.email, password: 'Reset-pass-123' }).expect(200);
  expect((await k2.get('/chat/keybox').expect(200)).body).toEqual({ blob: null });
  // بعد إعادة التعيين يمكن تغليف صندوق جديد
  await k2.post('/chat/keybox').send({ blob: box2 }).expect(200, { ok: true });
  expect((await k2.get('/chat/keybox').expect(200)).body).toEqual({ blob: box2 });

  // ---------- 3) حذف الدردشة من قائمة مستخدم واحد ----------
  const c1 = randomUUID(), c2 = randomUUID(), c3 = randomUUID();
  await ali.http.post('/chat/send').send({ to: 'sara', clientId: c1, body: 'e2e2:one' }).expect(200);
  await sara.http.post('/chat/send').send({ to: 'ali', clientId: c2, body: 'e2e2:two' }).expect(200);
  await ali.http.post('/chat/drafts').send({ conv: 'sara', body: 'e2e2:draft' }).expect(200, { ok: true });
  expect((await ali.http.get('/chat/list').expect(200)).body.some((c: any) => c.username === 'sara')).toBe(true);
  expect((await ali.http.get('/chat/messages?with=sara').expect(200)).body).toHaveLength(2);

  await ali.http.post('/chat/clear').send({ conv: '' }).expect(400);
  await ali.http.post('/chat/clear').send({ conv: 'sara' }).expect(200, { cleared: true, conv: 'sara' });
  expect((await ali.http.get('/chat/messages?with=sara').expect(200)).body).toEqual([]);
  expect((await ali.http.get('/chat/list').expect(200)).body.some((c: any) => c.username === 'sara')).toBe(false);
  expect((await ali.http.get('/chat/drafts').expect(200)).body).toEqual([]);
  // الطرف الآخر يحتفظ بكل شيء
  expect((await sara.http.get('/chat/messages?with=ali').expect(200)).body).toHaveLength(2);
  expect((await sara.http.get('/chat/list').expect(200)).body.some((c: any) => c.username === 'ali')).toBe(true);
  // الرسائل الجديدة تظهر من جديد
  await sara.http.post('/chat/send').send({ to: 'ali', clientId: c3, body: 'e2e2:three' }).expect(200);
  expect((await ali.http.get('/chat/messages?with=sara').expect(200)).body.map((m: any) => m.clientId)).toEqual([c3]);
  expect((await ali.http.get('/chat/list').expect(200)).body.find((c: any) => c.username === 'sara')).toMatchObject({ unread: 1 });
  // لا يؤثر حذف محادثة على محادثة أخرى
  expect((await sara.http.get('/chat/messages?with=ali').expect(200)).body).toHaveLength(3);

  // ---------- 4) حذف دردشة مجموعة يخص المستخدم فقط ----------
  const gid = (await ali.http.post('/chat/groups').send({ title: 'فريق', members: ['sara', 'mona'] }).expect(200)).body.id;
  const g1 = randomUUID(), g2 = randomUUID();
  await ali.http.post('/chat/send').send({ group: gid, clientId: g1, body: 'e2e2:group1' }).expect(200);
  expect((await ali.http.get('/chat/groups').expect(200)).body.some((g: any) => g.id === gid)).toBe(true);
  await ali.http.post('/chat/clear').send({ conv: 'g:' + gid }).expect(200, { cleared: true, conv: 'g:' + gid });
  expect((await ali.http.get('/chat/messages?group=' + gid).expect(200)).body).toEqual([]);
  expect((await ali.http.get('/chat/groups').expect(200)).body.some((g: any) => g.id === gid)).toBe(false);
  expect((await sara.http.get('/chat/messages?group=' + gid).expect(200)).body.map((m: any) => m.clientId)).toEqual([g1]);
  expect((await sara.http.get('/chat/groups').expect(200)).body.some((g: any) => g.id === gid)).toBe(true);
  await mona.http.post('/chat/send').send({ group: gid, clientId: g2, body: 'e2e2:group2' }).expect(200);
  expect((await ali.http.get('/chat/messages?group=' + gid).expect(200)).body.map((m: any) => m.clientId)).toEqual([g2]);
  expect((await ali.http.get('/chat/groups').expect(200)).body.some((g: any) => g.id === gid)).toBe(true);

  await app.close();
  await pg.close();
}, 60_000);
