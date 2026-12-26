import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import request from 'supertest';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module';
import { Hub } from '../src/chat';

it('delivers in real time, stores once, rejects strangers', async () => {
  const pg = new PGlite();
  await pg.exec(readFileSync('schema.sql', 'utf8'));
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const app = (await Test.createTestingModule({ imports: [AppModule.with(pg as any)] }).compile()).createNestApplication();
  app.get(Hub).attach(app.getHttpServer());
  await app.listen(0, '127.0.0.1');
  const host = `127.0.0.1:${(app.getHttpServer().address() as any).port}`;

  async function join(username: string) {
    const http = request.agent(app.getHttpServer());
    const user = { email: `${username}@test.dz`, password: 'Str0ng-pass-1' };
    await http.post('/auth/register').send(user).expect(201);
    await http.post('/auth/verify').send({ ...user, code: String(log.mock.calls.at(-1)![0]).slice(-6) }).expect(200);
    const res = await http.post('/auth/login').send(user).expect(200);
    await http.post('/auth/profile').send({ username, name: username }).expect(200);
    return { http, cookie: res.headers['set-cookie'][0].split(';')[0] };
  }
  const ali = await join('ali');
  const sara = await join('sara');
  const eve = await join('eve');

  await request(app.getHttpServer()).post('/auth/login').send({ email: 'ali', password: 'Str0ng-pass-1' }).expect(200);
  const ws = new WebSocket(`ws://${host}/ws`, { headers: { cookie: sara.cookie, origin: `http://${host}` } });
  await new Promise((ok, no) => ws.on('open', ok).on('error', no));
  const got = new Promise<any>((ok) => ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.body) ok(m); }));
  await ali.http.post('/chat/send').send({ to: 'sara', clientId: randomUUID(), body: 'x' }).expect(403);
  expect((await ali.http.get('/chat/search?q=sa')).body[0].state).toBe('none');
  await ali.http.post('/chat/friends').send({ username: 'sara' }).expect(200);
  expect((await sara.http.get('/chat/search?q=al')).body[0].state).toBe('incoming');
  await sara.http.post('/chat/friends').send({ username: 'ali' }).expect(200);
  await new Promise((ok) => setTimeout(ok, 300));
  got.catch(() => {});
  const msg = { to: 'sara', clientId: randomUUID(), body: 'سلام' };
  await ali.http.post('/chat/send').send(msg).expect(200, { status: 'SENT' });
  expect((await got).body).toBe('سلام');
  await ali.http.post('/chat/send').send(msg).expect(200); // إعادة إرسال
  expect((await sara.http.get('/chat/messages?with=ali')).body).toHaveLength(1);
  expect((await eve.http.get('/chat/messages?with=ali')).body).toHaveLength(0);
  await request(app.getHttpServer()).get('/chat/messages?with=ali').expect(401);

  const bad = new WebSocket(`ws://${host}/ws`, { headers: { cookie: sara.cookie, origin: 'http://evil.test' } });
  await new Promise((ok) => bad.on('error', ok));
  expect((await sara.http.get('/chat/list').expect(200)).body[0].username).toBe('ali');
  expect((await eve.http.get('/chat/list')).body).toEqual([]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  await ali.http.post('/media/avatar').set('Content-Type', 'image/jpeg').send(jpg).expect(200);
  await sara.http.get('/media/avatar/ali').expect(200);
  await ali.http.post('/media/avatar').set('Content-Type', 'image/jpeg').send(Buffer.from('<html>')).expect(415);
  await ali.http.post(`/chat/upload?to=sara&clientId=${randomUUID()}`).set('Content-Type', 'image/jpeg').send(jpg).expect(200);
  const media = (await sara.http.get('/chat/messages?with=ali')).body.at(-1).media;
  await sara.http.get('/media/file/' + media).expect(200);
  await eve.http.get('/media/file/' + media).expect(404);
  const up = (kind: string, name: string, data: Buffer) => ali.http.post(`/chat/upload?to=sara&kind=${kind}&name=${name}&clientId=${randomUUID()}`)
    .set('Content-Type', 'application/octet-stream').send(data);
  await up('file', 'a.exe', jpg).expect(415);
  await up('voice', 'v', jpg).expect(415);
  await up('once', 'x', jpg).expect(200);
  const once = (await sara.http.get('/chat/messages?with=ali')).body.at(-1).media;
  await ali.http.get('/media/file/' + once).expect(403);
  await sara.http.get('/media/file/' + once).expect(200);
  await sara.http.get('/media/file/' + once).expect(410);
  await up('file', 'a.pdf', jpg).expect(200);
  expect((await eve.http.get('/auth/username?u=ALI')).body.available).toBe(false);
  await sara.http.post('/chat/read').send({ with: 'ali' }).expect(200);
  expect((await ali.http.get('/chat/messages?with=sara')).body[0].read).toBe(true);
  await sara.http.post('/chat/delete').send({ clientId: msg.clientId }).expect(200);
  expect((await ali.http.get('/chat/messages?with=sara')).body).toHaveLength(4); // لا يحذف رسالة غيره
  await ali.http.post('/chat/delete').send({ clientId: msg.clientId }).expect(200);
  expect((await ali.http.get('/chat/messages?with=sara')).body).toHaveLength(3);
  const gid = (await ali.http.post('/chat/groups').send({ title: 'G', members: ['sara'] }).expect(200)).body.id;
  await ali.http.post('/chat/groups').send({ title: 'G', members: ['eve'] }).expect(403);
  await sara.http.post('/chat/send').send({ group: gid, clientId: randomUUID(), body: 'hi' }).expect(200);
  expect((await ali.http.get('/chat/groups')).body[0].unread).toBe(1);
  expect((await ali.http.get('/chat/list')).body).toHaveLength(1);
  await eve.http.get('/chat/messages?group=' + gid).expect(404);
  await sara.http.post('/chat/group').send({ group: gid, action: 'remove', username: 'ali' }).expect(403);
  await ali.http.post('/chat/group').send({ group: gid, action: 'remove', username: 'sara' }).expect(200);
  await sara.http.get('/chat/messages?group=' + gid).expect(404);
  await sara.http.post('/chat/friends').send({ username: 'ali', action: 'block' }).expect(200);
  await ali.http.post('/chat/send').send({ ...msg, clientId: randomUUID() }).expect(403);
  await ali.http.post('/chat/friends').send({ username: 'sara' }).expect(404);
  await eve.http.post('/chat/delete-account').send({ password: 'wrongpass1' }).expect(400);
  await pg.query("UPDATE users SET phone = '+213550000001' WHERE username = 'eve'");
  expect((await ali.http.get('/chat/phone?q=0550000001')).body).toEqual([]);
  await eve.http.post('/chat/discoverable').send({ on: true }).expect(200);
  expect((await ali.http.get('/chat/phone?q=0550000001')).body[0]).toEqual({ username: 'eve', name: 'eve', state: 'none' });
  await eve.http.post('/chat/delete-account').send({ password: 'Str0ng-pass-1' }).expect(200);
  await eve.http.get('/auth/me').expect(401);
  const notes = (await ali.http.get('/chat/notifications').expect(200)).body;
  expect(notes.length).toBeGreaterThan(0);
  await eve.http.get('/chat/notifications');
  await sara.http.post('/chat/notifications').send({ action: 'delete', id: notes[0].id }).expect(200);
  expect((await ali.http.get('/chat/notifications')).body).toHaveLength(notes.length); // لا يحذف إشعار غيره
  await ali.http.post('/chat/notifications').send({ action: 'delete' }).expect(200);
  expect((await ali.http.get('/chat/notifications')).body).toEqual([]);
  delete process.env.GEMINI_API_KEY;
  await ali.http.post('/chat/bot').send({ messages: [{ role: 'user', content: 'hi' }] }).expect(503);
  process.env.GEMINI_API_KEY = 'test-key';
  const fake = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] })));
  await ali.http.post('/chat/bot').send({ messages: [{ role: 'user', content: 'hi' }] }).expect(200, { reply: 'ok' });
  fake.mockRestore();
  ws.close();
  await app.close();
  await pg.close();
}, 60_000);
