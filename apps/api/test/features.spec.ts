import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import request from 'supertest';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module';
import { Hub } from '../src/chat';

const E2E: any = require('../public/e2e.js');

it('supports Chatly 1.5: multi-device E2E, messaging controls, groups, TTL, calls, push and AI', async () => {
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
  const mona = await join('mona');
  const eve = await join('eve');

  // صداقات: ali مع الجميع
  for (const name of ['sara', 'mona', 'eve']) {
    await ali.http.post('/chat/friends').send({ username: name }).expect(200);
    await (name === 'sara' ? sara : name === 'mona' ? mona : eve).http.post('/chat/friends').send({ username: 'ali' }).expect(200);
  }

  // ---------- 1) مفاتيح متعددة الأجهزة + e2e2 ----------
  const [ali1, ali2, sara1, mona1, eve1] = await Promise.all([
    E2E.generate(), E2E.generate(), E2E.generate(), E2E.generate(), E2E.generate(),
  ]);
  ali1.deviceId = 'alidevice01';
  ali2.deviceId = 'alidevice02';
  sara1.deviceId = 'saradevice01';
  eve1.deviceId = 'evedevice01';
  const reg = (user: any, key: any, deviceId?: string) =>
    user.http.post('/chat/key').send({ key: key.pub, deviceId }).expect(200, { key: key.pub });
  await reg(ali, ali1, 'alidevice01');
  await reg(ali, ali2, 'alidevice02');
  await reg(sara, sara1, 'saradevice01');
  await reg(eve, eve1, 'evedevice01');
  await ali.http.post('/chat/key').send({ key: 'bad-key', deviceId: 'alidevice01' }).expect(400);
  // مفتاح قديم بدون deviceId يبقى في public_keys (توافق خلفي)
  await mona.http.post('/chat/key').send({ key: mona1.pub }).expect(200, { key: mona1.pub });

  const saraView = (await sara.http.get('/chat/keys?with=ali').expect(200)).body;
  expect(saraView.legacy).toBeNull();
  expect(saraView.devices.map((d: any) => d.id).sort()).toEqual(['alidevice01', 'alidevice02', 'saradevice01']);
  expect(saraView.devices.find((d: any) => d.id === 'alidevice01')).toMatchObject({ key: ali1.pub, user: 'ali' });
  const aliView = (await ali.http.get('/chat/keys?with=mona').expect(200)).body;
  expect(aliView.devices.map((d: any) => d.id).sort()).toEqual(['alidevice01', 'alidevice02']);
  expect(aliView.legacy).toBe(mona1.pub);
  expect((await ali.http.get('/chat/keys?with=eve').expect(200)).body.devices.map((d: any) => d.id)).toContain('evedevice01');

  const cidV2 = randomUUID();
  const envV2 = await E2E.seal2(ali1, cidV2, 'رسالة لكل الأجهزة', [
    { id: ali1.deviceId, key: ali1.pub }, { id: ali2.deviceId, key: ali2.pub }, { id: sara1.deviceId, key: sara1.pub },
  ]);
  await ali.http.post('/chat/send').send({ to: 'sara', clientId: cidV2, body: envV2 }).expect(200);
  const saraMsgsV2 = (await sara.http.get('/chat/messages?with=ali').expect(200)).body;
  const gotV2 = saraMsgsV2.find((m: any) => m.clientId === cidV2);
  expect(gotV2.body.startsWith('e2e2:')).toBe(true);
  expect(gotV2.body).not.toContain('رسالة لكل الأجهزة');
  expect((await E2E.open2(sara1, 'saradevice01', gotV2.body, cidV2)).text).toBe('رسالة لكل الأجهزة');
  // جهاز ali الثاني يقرأ نفس الرسالة (نسخة المرسل)
  expect((await E2E.open2(ali2, 'alidevice02', envV2, cidV2)).text).toBe('رسالة لكل الأجهزة');
  // جهاز غير مستهدف لا يستطيع فكها
  await expect(E2E.open2(eve1, 'evedevice01', gotV2.body, cidV2)).rejects.toThrow();
  expect((await eve.http.get('/chat/messages?with=ali').expect(200)).body).toEqual([]);
  // حجم e2e2 يسمح بنص أطول من e2e1، ويرفض ما يتجاوز 64000
  const cidLong = randomUUID();
  const envLong = await E2E.seal2(ali1, cidLong, 'a'.repeat(20000), [
    { id: ali1.deviceId, key: ali1.pub }, { id: sara1.deviceId, key: sara1.pub },
  ]);
  expect(envLong.length).toBeGreaterThan(20000);
  expect(envLong.length).toBeLessThan(64000);
  await ali.http.post('/chat/send').send({ to: 'sara', clientId: cidLong, body: envLong }).expect(200);
  const envTooLong = await E2E.seal2(ali1, randomUUID(), 'a'.repeat(50000), [
    { id: ali1.deviceId, key: ali1.pub }, { id: sara1.deviceId, key: sara1.pub },
  ]);
  expect(envTooLong.length).toBeGreaterThan(64000);
  expect(envTooLong.length).toBeLessThan(100000);
  await ali.http.post('/chat/send').send({ to: 'sara', clientId: randomUUID(), body: envTooLong }).expect(400);
  // e2e1 القديم ما زال يعمل
  const cidOld = randomUUID();
  const envOld = await E2E.seal(ali1, sara1.pub, cidOld, 'قديم');
  await ali.http.post('/chat/send').send({ to: 'sara', clientId: cidOld, body: envOld }).expect(200);
  expect((await E2E.open(sara1, envOld, cidOld, false)).text).toBe('قديم');

  // ---------- 2) رد/تفاعل/تعديل/تثبيت/حذف + ملصقات ----------
  const cid1 = randomUUID();
  await ali.http.post('/chat/send').send({ to: 'sara', clientId: cid1, body: 'hello' }).expect(200, { status: 'SENT' });
  const seqOf = async (user: any, cid: string) => {
    const list = (await user.http.get('/chat/messages?with=ali').expect(200)).body;
    return list.find((m: any) => m.clientId === cid);
  };
  const m1 = await seqOf(sara, cid1);
  expect(m1.seq).toBeGreaterThan(0);

  const cid2 = randomUUID();
  await sara.http.post('/chat/send').send({ to: 'ali', clientId: cid2, body: 'رد مع اقتباس', replyTo: m1.seq }).expect(200);
  const replyMsg = (await ali.http.get('/chat/messages?with=sara').expect(200)).body.find((m: any) => m.clientId === cid2);
  expect(replyMsg.replyTo).toBe(m1.seq);
  expect(replyMsg.reply).toMatchObject({ seq: m1.seq, clientId: cid1, body: 'hello', sender: 'ali' });
  await sara.http.post('/chat/send').send({ to: 'ali', clientId: randomUUID(), body: 'x', replyTo: 999999 }).expect(400);

  const rx1 = await sara.http.post('/chat/react').send({ seq: m1.seq, emoji: '❤️' }).expect(200);
  expect(rx1.body.reactions).toEqual([{ emoji: '❤️', users: ['sara'] }]);
  expect((await ali.http.get('/chat/messages?with=sara').expect(200)).body.find((m: any) => m.clientId === cid1).reactions)
    .toEqual([{ emoji: '❤️', users: ['sara'] }]);
  const rx2 = await sara.http.post('/chat/react').send({ seq: m1.seq, emoji: '❤️' }).expect(200);
  expect(rx2.body.reactions).toEqual([]);
  await sara.http.post('/chat/react').send({ seq: 999999, emoji: '❤️' }).expect(404);
  await eve.http.post('/chat/react').send({ seq: m1.seq, emoji: '❤️' }).expect(404); // ليس عضواً في المحادثة

  await sara.http.post('/chat/edit').send({ clientId: cid1, body: 'hack' }).expect(404);
  const ed = await ali.http.post('/chat/edit').send({ clientId: cid1, body: 'hello edited' }).expect(200);
  expect(ed.body.seq).toBe(m1.seq);
  expect(ed.body.editedAt).toBeTruthy();
  const edited = (await sara.http.get('/chat/messages?with=ali').expect(200)).body.find((m: any) => m.clientId === cid1);
  expect(edited.body).toBe('hello edited');
  expect(edited.editedAt).toBeTruthy();
  await ali.http.post('/chat/edit').send({ clientId: cid1, body: '' }).expect(400);

  await eve.http.post('/chat/pin').send({ seq: m1.seq, pinned: true }).expect(404);
  await sara.http.post('/chat/pin').send({ seq: m1.seq, pinned: true }).expect(200, { pinned: true });
  expect((await ali.http.get('/chat/messages?with=sara').expect(200)).body.find((m: any) => m.clientId === cid1).pinned).toBe(true);
  await sara.http.post('/chat/pin').send({ seq: m1.seq, pinned: false }).expect(200, { pinned: false });
  expect((await ali.http.get('/chat/messages?with=sara').expect(200)).body.find((m: any) => m.clientId === cid1).pinned).toBe(false);

  // ملصق (sticker) في المحادثة الفردية
  const cidStk = randomUUID();
  await ali.http.post('/chat/send').send({ to: 'sara', clientId: cidStk, body: '🎉', sticker: true }).expect(200);
  const stk = await seqOf(sara, cidStk);
  expect(stk.kind).toBe('sticker');
  expect(stk.body).toBe('🎉');

  // حذف: فقط المرسل
  await sara.http.post('/chat/delete').send({ clientId: cid1 }).expect(200);
  expect((await ali.http.get('/chat/messages?with=sara').expect(200)).body.some((m: any) => m.clientId === cid1)).toBe(true);
  await ali.http.post('/chat/delete').send({ clientId: cid1 }).expect(200);
  expect((await sara.http.get('/chat/messages?with=ali').expect(200)).body.some((m: any) => m.clientId === cid1)).toBe(false);

  // ---------- 3) إعدادات المحادثة (كتم/تثبيت/أرشفة) ----------
  await ali.http.post('/chat/prefs').send({ conv: '' }).expect(400);
  const p1 = await sara.http.post('/chat/prefs').send({ conv: 'ali', muted: true }).expect(200);
  expect(p1.body).toEqual({ conv: 'ali', muted: true, pinned: false, archived: false, theme: '' });
  const p2 = await sara.http.post('/chat/prefs').send({ conv: 'ali', pinned: true, theme: 'ocean' }).expect(200);
  expect(p2.body).toEqual({ conv: 'ali', muted: true, pinned: true, archived: false, theme: 'ocean' });
  await sara.http.post('/chat/prefs').send({ conv: 'ali', theme: 'rainbow' }).expect(400);
  expect((await sara.http.get('/chat/prefs').expect(200)).body.find((x: any) => x.conv === 'ali'))
    .toEqual({ conv: 'ali', muted: true, pinned: true, archived: false, theme: 'ocean' });
  await sara.http.post('/chat/prefs').send({ conv: 'ali', theme: '' }).expect(200);

  // ---------- 4) المجموعات: دعوة، مفاتيح، e2e، صورة، إدارة ----------
  const gid = (await ali.http.post('/chat/groups').send({ title: 'فريق', members: ['sara'] }).expect(200)).body.id;
  expect(gid).toBeTruthy();
  await ali.http.post('/chat/prefs').send({ conv: 'g:' + gid, archived: false }).expect(200);
  const gp = await sara.http.post('/chat/prefs').send({ conv: 'g:' + gid, muted: true, archived: true }).expect(200);
  expect(gp.body).toMatchObject({ conv: 'g:' + gid, muted: true, archived: true });

  const inv = await ali.http.post('/chat/group/invite').send({ group: gid }).expect(200);
  expect(inv.body.url).toBe('/join/' + inv.body.token);
  await sara.http.post('/chat/group/invite').send({ group: gid }).expect(403);
  const info = await mona.http.get('/chat/invite?token=' + inv.body.token).expect(200);
  expect(info.body).toMatchObject({ id: gid, name: 'فريق', avatar: false, members: 2, joined: false });
  await mona.http.get('/chat/invite?token=nope').expect(404);
  await mona.http.post('/chat/join').send({ token: 'nope' }).expect(404);
  const joined = await mona.http.post('/chat/join').send({ token: inv.body.token }).expect(200);
  expect(joined.body).toEqual({ id: gid, title: 'فريق' });
  expect((await mona.http.get('/chat/invite?token=' + inv.body.token).expect(200)).body).toMatchObject({ members: 3, joined: true });
  expect((await ali.http.get('/chat/group?id=' + gid).expect(200)).body.members.map((m: any) => m.username).sort())
    .toEqual(['ali', 'mona', 'sara']);
  await eve.http.get('/chat/messages?group=' + gid).expect(404);
  await eve.http.get('/chat/keys?group=' + gid).expect(404);
  const gkeys = (await mona.http.get('/chat/keys?group=' + gid).expect(200)).body;
  expect(gkeys.devices.map((d: any) => d.id).sort()).toEqual(['alidevice01', 'alidevice02', 'saradevice01']);

  // رسالة مجموعة مشفرة لكل أجهزة الأعضاء المسجلين
  const cidG = randomUUID();
  const envG = await E2E.seal2(sara1, cidG, 'سر المجموعة', [
    { id: ali1.deviceId, key: ali1.pub }, { id: ali2.deviceId, key: ali2.pub }, { id: sara1.deviceId, key: sara1.pub },
  ]);
  await sara.http.post('/chat/send').send({ group: gid, clientId: cidG, body: envG }).expect(200);
  const gmsg = (await ali.http.get('/chat/messages?group=' + gid).expect(200)).body.find((m: any) => m.clientId === cidG);
  expect(gmsg.body.startsWith('e2e2:')).toBe(true);
  expect((await E2E.open2(ali1, 'alidevice01', gmsg.body, cidG)).text).toBe('سر المجموعة');
  expect((await E2E.open2(sara1, 'saradevice01', gmsg.body, cidG)).text).toBe('سر المجموعة');

  // ملصقات ورد وتفاعل وتثبيت داخل المجموعة
  const cidGs = randomUUID();
  await ali.http.post('/chat/send').send({ group: gid, clientId: cidGs, body: '😂', sticker: true }).expect(200);
  const gs = (await mona.http.get('/chat/messages?group=' + gid).expect(200)).body.find((m: any) => m.clientId === cidGs);
  expect(gs.kind).toBe('sticker');
  const cidGr = randomUUID();
  await mona.http.post('/chat/send').send({ group: gid, clientId: cidGr, body: 'رد', replyTo: gs.seq }).expect(200);
  const gr = (await ali.http.get('/chat/messages?group=' + gid).expect(200)).body.find((m: any) => m.clientId === cidGr);
  expect(gr.replyTo).toBe(gs.seq);
  expect(gr.reply).toMatchObject({ seq: gs.seq, clientId: cidGs, sender: 'ali' });
  await sara.http.post('/chat/pin').send({ seq: gs.seq, pinned: true }).expect(200, { pinned: true });
  expect((await mona.http.get('/chat/messages?group=' + gid).expect(200)).body.find((m: any) => m.clientId === cidGs).pinned).toBe(true);
  const grx = await mona.http.post('/chat/react').send({ seq: gs.seq, emoji: '🔥' }).expect(200);
  expect(grx.body.reactions).toEqual([{ emoji: '🔥', users: ['mona'] }]);

  // صورة المجموعة: المشرف فقط يغيّرها والأعضاء فقط يرونها
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  await sara.http.post(`/media/group/${gid}/avatar`).set('Content-Type', 'image/jpeg').send(jpg).expect(403);
  await eve.http.post(`/media/group/${gid}/avatar`).set('Content-Type', 'image/jpeg').send(jpg).expect(403);
  await ali.http.post(`/media/group/${gid}/avatar`).set('Content-Type', 'image/jpeg').send(jpg).expect(200);
  expect((await sara.http.get(`/media/group/${gid}/avatar`).expect(200)).headers['content-type']).toContain('image/jpeg');
  expect((await mona.http.get(`/media/group/${gid}/avatar`).expect(200)).status).toBe(200);
  await eve.http.get(`/media/group/${gid}/avatar`).expect(404);
  expect((await mona.http.get('/chat/group?id=' + gid).expect(200)).body.avatar).toBe(true);

  // إعادة تسمية وترقية مشرف
  await sara.http.post('/chat/group').send({ group: gid, action: 'rename', title: 'x' }).expect(403);
  await ali.http.post('/chat/group').send({ group: gid, action: 'rename', title: 'فريق جديد' }).expect(200);
  expect((await mona.http.get('/chat/groups').expect(200)).body.find((g: any) => g.id === gid).name).toBe('فريق جديد');
  await ali.http.post('/chat/group').send({ group: gid, action: 'admin', username: 'sara' }).expect(200);
  const ginfo = (await mona.http.get('/chat/group?id=' + gid).expect(200)).body;
  expect(ginfo.members.find((m: any) => m.username === 'sara').admin).toBe(true);
  expect((await sara.http.post('/chat/group/invite').send({ group: gid }).expect(200)).body.token).toBe(inv.body.token);

  // رسائل مختفية للمجموعة
  await mona.http.post('/chat/ttl').send({ group: gid, seconds: 3600 }).expect(403);
  await ali.http.post('/chat/ttl').send({ group: gid, seconds: 42 }).expect(400);
  await ali.http.post('/chat/ttl').send({ group: gid, seconds: 3600 }).expect(200, { seconds: 3600 });
  expect((await mona.http.get('/chat/ttl?group=' + gid).expect(200)).body).toEqual({ seconds: 3600 });
  const cidGt = randomUUID();
  await ali.http.post('/chat/send').send({ group: gid, clientId: cidGt, body: 'تختفي' }).expect(200);
  expect(((await pg.query('SELECT expires_at FROM messages WHERE client_id = $1', [cidGt])) as any).rows[0].expires_at).toBeTruthy();

  // المشرف الجديد يدير المجموعة، والعضو العادي لا يستطيع الطرد
  await mona.http.post('/chat/group').send({ group: gid, action: 'remove', username: 'ali' }).expect(403);
  await sara.http.post('/chat/group').send({ group: gid, action: 'rename', title: 'فريق معدل' }).expect(200);
  expect((await ali.http.get('/chat/group?id=' + gid).expect(200)).body.members).toHaveLength(3);
  // مغادرة العضو
  await mona.http.post('/chat/group').send({ group: gid, action: 'leave' }).expect(200);
  await mona.http.get('/chat/messages?group=' + gid).expect(404);
  expect((await ali.http.get('/chat/group?id=' + gid).expect(200)).body.members.map((m: any) => m.username).sort())
    .toEqual(['ali', 'sara']);

  // ---------- 5) الرسائل المختفية في المحادثة الفردية ----------
  await ali.http.post('/chat/ttl').send({ with: 'sara', seconds: 42 }).expect(400);
  await ali.http.post('/chat/ttl').send({ with: 'sara', seconds: 300 }).expect(200, { seconds: 300 });
  expect((await sara.http.get('/chat/ttl?with=ali').expect(200)).body).toEqual({ seconds: 300 });
  const cidTtl = randomUUID();
  await ali.http.post('/chat/send').send({ to: 'sara', clientId: cidTtl, body: 'تختفي بعد 5 دقائق' }).expect(200);
  expect(((await pg.query('SELECT expires_at FROM messages WHERE client_id = $1', [cidTtl])) as any).rows[0].expires_at).toBeTruthy();
  await pg.query("UPDATE messages SET expires_at = now() - interval '1 second' WHERE client_id = $1", [cidTtl]);
  expect((await sara.http.get('/chat/messages?with=ali').expect(200)).body.some((m: any) => m.clientId === cidTtl)).toBe(false);

  // ---------- 6) المكالمات + WebSocket (مكالمة فائتة/مقبولة + سجل) ----------
  const ws = new WebSocket(`ws://${host}/ws`, { headers: { cookie: sara.cookie, origin: `http://${host}` } });
  const events: any[] = [];
  ws.on('message', (d) => { try { events.push(JSON.parse(String(d))); } catch {} });
  await new Promise((ok, no) => ws.on('open', ok).on('error', no));
  const until = async (pred: () => boolean, ms = 3000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (pred()) return;
      await new Promise((r) => setTimeout(r, 15));
    }
    throw new Error('timeout waiting for ws event');
  };

  // مكالمة فائتة: عرض ثم إنهاء بدون رد
  const offer1 = await ali.http.post('/chat/signal').send({ to: 'sara', data: { kind: 'offer', video: true } }).expect(200);
  expect(offer1.body.online).toBe(true);
  const callId1 = offer1.body.callId;
  await until(() => events.some((e) => e.type === 'call' && e.data?.kind === 'offer' && e.data.callId === callId1));
  const offerEv = events.find((e) => e.type === 'call' && e.data?.kind === 'offer' && e.data.callId === callId1);
  expect(offerEv.from).toBe('ali');
  expect(offerEv.data.video).toBe(true);
  await ali.http.post('/chat/signal').send({ to: 'sara', data: { kind: 'end', missed: true, callId: callId1 } }).expect(200);
  await until(() => events.some((e) => e.type === 'call-missed' && e.callId === callId1));
  expect(events.find((e) => e.type === 'call-missed' && e.callId === callId1)).toMatchObject({ from: 'ali', name: 'ali', callId: callId1 });
  const missedLog = (await sara.http.get('/chat/calls').expect(200)).body[0];
  expect(missedLog).toMatchObject({ username: 'ali', name: 'ali', outgoing: false, status: 'missed', video: true, duration: 0 });
  expect(missedLog.at).toBeTruthy();
  expect((await ali.http.get('/chat/calls').expect(200)).body[0]).toMatchObject({ username: 'sara', outgoing: true, status: 'missed' });

  // مكالمة مقبولة ثم منتهية
  const offer2 = await ali.http.post('/chat/signal').send({ to: 'sara', data: { kind: 'offer', video: false } }).expect(200);
  const callId2 = offer2.body.callId;
  await until(() => events.some((e) => e.type === 'call' && e.data?.kind === 'offer' && e.data.callId === callId2));
  await sara.http.post('/chat/signal').send({ to: 'ali', data: { kind: 'answer', sdp: 'fake', callId: callId2 } }).expect(200);
  await ali.http.post('/chat/signal').send({ to: 'sara', data: { kind: 'end', callId: callId2 } }).expect(200);
  expect((await ali.http.get('/chat/calls').expect(200)).body[0]).toMatchObject({ username: 'sara', outgoing: true, status: 'accepted', video: false });
  expect((await sara.http.get('/chat/calls').expect(200)).body[0]).toMatchObject({ username: 'ali', outgoing: false, status: 'accepted' });
  // حماية الإشارات
  await eve.http.post('/chat/signal').send({ to: 'sara', data: { kind: 'offer' } }).expect(403);
  await ali.http.post('/chat/signal').send({ to: 'sara', data: { kind: 'ice', cand: 'x'.repeat(31000) } }).expect(413);
  await ali.http.post('/chat/signal').send({ to: 'sara', data: {} }).expect(400);
  ws.close();
  await new Promise((r) => ws.on('close', r));

  // ---------- 7) Web Push ----------
  const vk1 = await ali.http.get('/chat/push/key').expect(200);
  const vk2 = await sara.http.get('/chat/push/key').expect(200);
  expect(vk1.body.key).toBe(vk2.body.key);
  expect(Buffer.from(vk1.body.key, 'base64url').length).toBe(65);
  await sara.http.post('/chat/push/subscribe').send({ subscription: { endpoint: 'http://insecure', keys: { p256dh: 'a', auth: 'b' } } }).expect(400);
  await sara.http.post('/chat/push/subscribe').send({ subscription: {
    endpoint: 'https://push.example.test/abc1234567890', keys: { p256dh: 'A'.repeat(87), auth: 'a'.repeat(16) },
  } }).expect(200, { ok: true });
  expect(((await pg.query('SELECT count(*)::int AS n FROM push_subs')) as any).rows[0].n).toBe(1);
  // مستخدم آخر لا يستطيع حذف اشتراك غيره
  await ali.http.post('/chat/push/unsubscribe').send({ endpoint: 'https://push.example.test/abc1234567890' }).expect(200, { ok: true });
  expect(((await pg.query('SELECT count(*)::int AS n FROM push_subs')) as any).rows[0].n).toBe(1);
  await sara.http.post('/chat/push/unsubscribe').send({ endpoint: 'https://push.example.test/abc1234567890' }).expect(200, { ok: true });
  expect(((await pg.query('SELECT count(*)::int AS n FROM push_subs')) as any).rows[0].n).toBe(0);
  await sara.http.post('/chat/push/test').expect(200, { sent: 0 });

  // ---------- 8) الذكاء الاصطناعي: ترجمة، ردود ذكية، ملخص، تفريغ صوتي ----------
  const savedAiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  await ali.http.post('/chat/translate').send({ text: 'hello' }).expect(503);
  await ali.http.post('/chat/translate').send({ text: '' }).expect(400);
  await ali.http.post('/chat/smart').send({ last: 'hello' }).expect(503);
  await ali.http.post('/chat/summary').send({ lines: ['ali: hi'] }).expect(503);
  await ali.http.post('/chat/transcribe').set('Content-Type', 'application/octet-stream').send(Buffer.from('hello')).expect(415);
  const webm = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(64)]);
  await ali.http.post('/chat/transcribe').set('Content-Type', 'application/octet-stream').send(webm).expect(503);

  process.env.GEMINI_API_KEY = 'test-key';
  let aiReply = 'ok';
  const fake = jest.spyOn(global, 'fetch').mockImplementation(async (url: any) => {
    if (String(url).includes(':generateContent')) {
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'نص صوتي' }] } }] }));
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: aiReply } }] }));
  });
  await ali.http.post('/chat/translate').send({ text: 'hello', to: 'ar' }).expect(200, { text: 'ok' });
  aiReply = '["نعم","لا","ربما"]';
  await ali.http.post('/chat/smart').send({ last: 'كيف حالك؟' }).expect(200, { replies: ['نعم', 'لا', 'ربما'] });
  aiReply = 'ok';
  await ali.http.post('/chat/summary').send({ lines: ['ali: مرحبا', 'sara: أهلاً'] }).expect(200, { summary: 'ok' });
  await ali.http.post('/chat/summary').send({ lines: [] }).expect(400);
  await ali.http.post('/chat/transcribe').set('Content-Type', 'application/octet-stream').send(webm).expect(200, { text: 'نص صوتي' });
  fake.mockRestore();
  if (savedAiKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = savedAiKey;

  log.mockRestore();
  await app.close();
  await pg.close();
}, 120_000);
