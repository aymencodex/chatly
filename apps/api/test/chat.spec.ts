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
  // ---------- المساعد الذكي: شخصية، مرفقات، وضع المكالمة الصوتية ----------
  delete process.env.GEMINI_API_KEY;
  await ali.http.post('/chat/bot').send({ messages: [{ role: 'user', content: 'hi' }] }).expect(503);
  await ali.http.post('/chat/bot').send({ messages: [] }).expect(400);
  // رفع المرفقات: يتحقق من المحتوى الفعلي لا من الترويسة
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)]);
  const upImg = await ali.http.post('/chat/bot/upload?name=photo.png').set('Content-Type', 'application/octet-stream').send(png).expect(200);
  expect(upImg.body).toMatchObject({ kind: 'image', mime: 'image/png', name: 'photo.png', size: png.length });
  expect(upImg.body.id).toMatch(/^bf_[a-f0-9]{24}$/);
  const upTxt = await ali.http.post('/chat/bot/upload?name=notes.txt&type=text/plain').set('Content-Type', 'application/octet-stream').send(Buffer.from('مرحبا من الملف')).expect(200);
  expect(upTxt.body).toMatchObject({ kind: 'text', mime: 'text/plain' });
  // حاوية MP4: الترويسة الصوتية تُعامل كصوت والفيديو كفيديو
  const mp4 = Buffer.concat([Buffer.from('00000018667479706d703432', 'hex'), Buffer.alloc(32)]);
  const upM4a = await ali.http.post('/chat/bot/upload?name=voice.mp4&type=audio/mp4').set('Content-Type', 'application/octet-stream').send(mp4).expect(200);
  expect(upM4a.body).toMatchObject({ kind: 'audio', mime: 'audio/mp4' });
  const upMp4 = await ali.http.post('/chat/bot/upload?name=clip.mp4&type=video/mp4').set('Content-Type', 'application/octet-stream').send(mp4).expect(200);
  expect(upMp4.body).toMatchObject({ kind: 'video', mime: 'video/mp4' });
  await ali.http.post('/chat/bot/upload?name=x.bin').set('Content-Type', 'application/octet-stream').send(Buffer.from('<html>hi</html>')).expect(415);
  await ali.http.post('/chat/bot/upload?name=x.jpg').set('Content-Type', 'application/octet-stream').expect(400);

  process.env.GEMINI_API_KEY = 'test-key';
  let botBody: any = null;
  let calls = 0;
  const fake = jest.spyOn(global, 'fetch').mockImplementation(async (_url: any, init: any) => {
    calls++;
    botBody = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }));
  });
  await ali.http.post('/chat/bot').send({ messages: [{ role: 'user', content: 'hi' }] }).expect(200, { reply: 'ok' });
  // الشخصية: من صنع المبرمج أيمن، مع تاريخ اليوم وليس نموذجاً تجارياً
  const sys = botBody.systemInstruction.parts[0].text;
  expect(sys).toContain('Aymen');
  expect(sys).toContain('created');
  expect(sys).not.toContain('You are Gemini');
  expect(botBody.contents.at(-1)).toEqual({ role: 'user', parts: [{ text: 'hi' }] });
  // صورة + ملف نصي + تاريخ المحادثة في طلب أصلي واحد
  await ali.http.post('/chat/bot').send({
    messages: [{ role: 'user', content: 'سؤال سابق' }, { role: 'assistant', content: 'جواب' }, { role: 'user', content: 'شنو في الصورة والملف؟' }],
    attachments: [upImg.body.id, upTxt.body.id],
  }).expect(200, { reply: 'ok' });
  expect(botBody.contents).toHaveLength(3);
  const lastParts = botBody.contents[2].parts;
  expect(lastParts[0]).toEqual({ text: 'شنو في الصورة والملف؟' });
  expect(lastParts[1].inline_data.mime_type).toBe('image/png');
  expect(Buffer.from(lastParts[1].inline_data.data, 'base64').subarray(0, 4).toString('hex')).toBe('89504e47');
  expect(lastParts[2].text).toContain('مرحبا من الملف');
  // وضع المكالمة الصوتية: إجابة قصيرة منطوقة
  await ali.http.post('/chat/bot').send({ messages: [{ role: 'user', content: 'سلام' }], voice: true }).expect(200, { reply: 'ok' });
  expect(botBody.systemInstruction.parts[0].text).toContain('VOICE CALL MODE');
  expect(botBody.generationConfig.maxOutputTokens).toBe(600);
  // مرفق مستخدم آخر مرفوض
  await sara.http.post('/chat/bot').send({ messages: [{ role: 'user', content: 'hi' }], attachments: [upImg.body.id] }).expect(400);
  await ali.http.post('/chat/bot').send({ messages: [{ role: 'user', content: 'hi' }], attachments: ['bf_000000000000000000000000'] }).expect(400);
  // حصة منتهية على كل النماذج → 429
  fake.mockImplementation(async () => new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 429 }));
  await ali.http.post('/chat/bot').send({ messages: [{ role: 'user', content: 'hi' }] }).expect(429);
  // النموذج الأول غير متاح (404) → يعمل النموذج البديل تلقائياً
  calls = 0;
  fake.mockImplementation(async () => {
    calls++;
    return calls === 1
      ? new Response(JSON.stringify({ error: { message: 'models/foo is not found' } }), { status: 404 })
      : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'backup' }] } }] }));
  });
  await ali.http.post('/chat/bot').send({ messages: [{ role: 'user', content: 'hi' }] }).expect(200, { reply: 'backup' });
  expect(calls).toBeGreaterThan(1);
  fake.mockRestore();
  ws.close();
  await app.close();
  await pg.close();
}, 60_000);
