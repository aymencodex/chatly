import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ChatController, Hub } from '../src/chat';
import { scanLink } from '../src/links';

it('supports Chatly 1.6: statuses, saved messages, drafts, polls/events/lists, link guard, occasions and scheduled/silent messages', async () => {
  const pg = new PGlite();
  await pg.exec(readFileSync('schema.sql', 'utf8'));
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const app = (await Test.createTestingModule({ imports: [AppModule.with(pg as any)] }).compile()).createNestApplication();
  app.get(Hub).attach(app.getHttpServer());
  await app.listen(0, '127.0.0.1');

  async function join(username: string) {
    const http = request.agent(app.getHttpServer());
    const user = { email: `${username}@test.dz`, password: 'Str0ng-pass-1' };
    await http.post('/auth/register').send(user).expect(201);
    await http.post('/auth/verify').send({ ...user, code: String(log.mock.calls.at(-1)![0]).slice(-6) }).expect(200);
    await http.post('/auth/login').send(user).expect(200);
    await http.post('/auth/profile').send({ username, name: username }).expect(200);
    return { http };
  }
  const ali = await join('ali');
  const sara = await join('sara');
  const mona = await join('mona');
  const eve = await join('eve');

  // صداقات: ali↔sara، ali↔mona، sara↔mona، أما eve فغريب
  for (const [a, b] of [[ali, 'sara'], [ali, 'mona'], [sara, 'mona']] as const) {
    const other = b === 'sara' ? sara : b === 'mona' ? mona : ali;
    const aName = a === ali ? 'ali' : 'sara';
    await a.http.post('/chat/friends').send({ username: b }).expect(200);
    await other.http.post('/chat/friends').send({ username: aName }).expect(200);
  }

  // ---------- 1) الحالات 24 ساعة + المقربون ----------
  await ali.http.get('/chat/statuses').expect(200);
  await ali.http.post('/chat/status').send({ text: '' }).expect(400);
  await ali.http.post('/chat/status').send({ text: 'x'.repeat(400) }).expect(200); // يُقتطع إلى 300
  // نحذفها لنبدأ نظيفاً
  let st = (await ali.http.get('/chat/statuses').expect(200)).body;
  expect(st.mine).toHaveLength(1);
  expect(st.mine[0].text.length).toBe(300);
  expect(st.mine[0].bg).toBe('a');
  await ali.http.post('/chat/status/delete').send({ id: st.mine[0].id }).expect(200);

  // حالة للجميع
  const pub = await ali.http.post('/chat/status').send({ text: 'مرحبا', bg: 'c' }).expect(200);
  st = (await sara.http.get('/chat/statuses').expect(200)).body;
  expect(st.friends).toHaveLength(1);
  expect(st.friends[0]).toMatchObject({ username: 'ali', name: 'ali', unseen: 1 });
  expect(st.friends[0].statuses[0]).toMatchObject({ id: pub.body.id, text: 'مرحبا', bg: 'c', media: false, seen: false });
  expect((await mona.http.get('/chat/statuses').expect(200)).body.friends).toHaveLength(1);
  expect((await eve.http.get('/chat/statuses').expect(200)).body.friends).toHaveLength(0);
  await eve.http.post('/chat/status/view').send({ id: pub.body.id }).expect(404);

  // مشاهدة
  await sara.http.post('/chat/status/view').send({ id: pub.body.id }).expect(200);
  st = (await ali.http.get('/chat/statuses').expect(200)).body;
  expect(st.mine[0].viewers).toEqual(['sara']);
  let sView = (await sara.http.get('/chat/statuses').expect(200)).body;
  expect(sView.friends[0].unseen).toBe(0);
  expect(sView.friends[0].statuses[0].seen).toBe(true);

  // الأصدقاء المقربون
  await ali.http.post('/chat/close').send({ username: 'sara', on: true }).expect(200, { list: ['sara'] });
  await ali.http.post('/chat/close').send({ username: 'eve', on: true }).expect(403);
  expect((await ali.http.get('/chat/close').expect(200)).body).toEqual({ list: ['sara'] });
  const close = await ali.http.post('/chat/status').send({ text: 'للمقربين', bg: 'b', audience: 'close' }).expect(200);
  expect((await sara.http.get('/chat/statuses').expect(200)).body.friends[0].statuses.map((x: any) => x.id)).toContain(close.body.id);
  expect((await mona.http.get('/chat/statuses').expect(200)).body.friends[0].statuses.map((x: any) => x.id)).not.toContain(close.body.id);
  await mona.http.post('/chat/status/view').send({ id: close.body.id }).expect(404);

  // صورة الحالة
  await ali.http.post('/chat/status/upload').set('Content-Type', 'application/octet-stream')
    .send(Buffer.from('ffd8ffe000104a4649460001', 'hex')).expect(200).then(async (up) => {
      const img = await ali.http.post('/chat/status').send({ media: up.body.id, audience: 'close' }).expect(200);
      await sara.http.get('/media/status/' + img.body.id).expect(200);
      await mona.http.get('/media/status/' + img.body.id).expect(404);
      await eve.http.get('/media/status/' + img.body.id).expect(404);
      // نفس الملف لا يُستعمل مرتين
      await ali.http.post('/chat/status').send({ media: up.body.id }).expect(400);
      // ملكية الملف: سارة لا تستطيع استخدام ملف علي
      const up2 = await ali.http.post('/chat/status/upload').set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('ffd8ffe000104a4649460002', 'hex')).expect(200);
      await sara.http.post('/chat/status').send({ media: up2.body.id }).expect(400);
      // الحذف يحذف الصورة
      await sara.http.post('/chat/status/delete').send({ id: img.body.id }).expect(404);
      await ali.http.post('/chat/status/delete').send({ id: img.body.id }).expect(200);
      await ali.http.get('/media/status/' + img.body.id).expect(404);
    });
  // انتهاء الصلاحية بعد 24 ساعة
  await pg.query("UPDATE statuses SET expires_at = now() - interval '1 minute' WHERE user_id = (SELECT id FROM users WHERE username = 'ali')");
  expect((await sara.http.get('/chat/statuses').expect(200)).body.friends).toHaveLength(0);
  expect((await ali.http.get('/chat/statuses').expect(200)).body.mine).toHaveLength(0);
  expect(((await pg.query('SELECT count(*)::int AS n FROM statuses')) as any).rows[0].n).toBe(0);

  // ---------- 2) الرسائل المحفوظة ----------
  const keyBody = 'B' + 'A'.repeat(86) + '=';
  await ali.http.post('/chat/key').send({ key: keyBody, deviceId: 'alidevice01' }).expect(200);
  await sara.http.post('/chat/key').send({ key: 'B' + 'B'.repeat(86) + '=', deviceId: 'saradevice01' }).expect(200);
  const savedKeys = (await ali.http.get('/chat/keys?saved=1').expect(200)).body;
  expect(savedKeys.devices.map((d: any) => d.id)).toEqual(['alidevice01']);
  expect(savedKeys.devices[0].user).toBe('ali');
  const cidSaved = randomUUID();
  await ali.http.post('/chat/send').send({ saved: true, clientId: cidSaved, body: 'e2e2:noted' }).expect(200, { status: 'SENT' });
  const savedMsgs = (await ali.http.get('/chat/messages?saved=1').expect(200)).body;
  expect(savedMsgs).toHaveLength(1);
  expect(savedMsgs[0]).toMatchObject({ clientId: cidSaved, sender: 'ali', body: 'e2e2:noted' });
  expect((await sara.http.get('/chat/messages?saved=1').expect(200)).body).toEqual([]);
  expect((await ali.http.get('/chat/messages?with=sara').expect(200)).body).toEqual([]);
  await ali.http.post('/chat/read').send({ saved: true }).expect(200, {});

  // ---------- 3) المسودات السحابية ----------
  await ali.http.get('/chat/drafts').expect(200, []);
  await ali.http.post('/chat/drafts').send({ conv: '', body: 'x' }).expect(400);
  await ali.http.post('/chat/drafts').send({ conv: '../bad conv', body: 'x' }).expect(400);
  await ali.http.post('/chat/drafts').send({ conv: 'sara', body: 'e2e2:draft-body' }).expect(200, { ok: true });
  const drafts = (await ali.http.get('/chat/drafts').expect(200)).body;
  expect(drafts).toHaveLength(1);
  expect(drafts[0]).toMatchObject({ conv: 'sara', body: 'e2e2:draft-body' });
  expect(drafts[0].at).toBeTruthy();
  expect((await sara.http.get('/chat/drafts').expect(200)).body).toEqual([]); // لكل مستخدم مسوداته
  await ali.http.post('/chat/drafts').send({ conv: 'sara', body: '   ' }).expect(200);
  expect((await ali.http.get('/chat/drafts').expect(200)).body).toEqual([]);

  // ---------- 4) المجموعات: استطلاع/حدث/قائمة + رسائل صامتة ----------
  const gid = (await ali.http.post('/chat/groups').send({ title: 'فريق', members: ['sara', 'mona'] }).expect(200)).body.id;
  const cidPoll = randomUUID();
  await ali.http.post('/chat/send').send({ to: 'sara', clientId: randomUUID(), body: 'x', kind: 'poll' }).expect(400);
  await ali.http.post('/chat/send').send({ group: gid, clientId: cidPoll, body: 'e2e2:poll', kind: 'poll' }).expect(200, { status: 'SENT' });
  let msgs = (await sara.http.get('/chat/messages?group=' + gid).expect(200)).body;
  const poll = msgs.find((m: any) => m.clientId === cidPoll);
  expect(poll).toMatchObject({ kind: 'poll', votes: [], items: [] });
  expect(poll.body).toBe('e2e2:poll');
  const seqPoll = poll.seq;
  await sara.http.post('/chat/feature/vote').send({ seq: seqPoll, choice: 1 }).expect(200);
  const v2 = await ali.http.post('/chat/feature/vote').send({ seq: seqPoll, choice: 0 }).expect(200);
  expect(v2.body.votes).toEqual([{ choice: 1, users: ['sara'] }, { choice: 0, users: ['ali'] }]);
  // إعادة التصويت على نفس الاختيار تلغي الصوت
  const v3 = await sara.http.post('/chat/feature/vote').send({ seq: seqPoll, choice: 1 }).expect(200);
  expect(v3.body.votes).toEqual([{ choice: 0, users: ['ali'] }]);
  // تغيير الاختيار
  await sara.http.post('/chat/feature/vote').send({ seq: seqPoll, choice: 1 }).expect(200);
  expect((await ali.http.post('/chat/feature/vote').send({ seq: seqPoll, choice: 1 }).expect(200)).body.votes).toEqual([{ choice: 1, users: ['sara', 'ali'] }]);
  await ali.http.post('/chat/feature/vote').send({ seq: seqPoll, choice: 99 }).expect(400);
  await eve.http.post('/chat/feature/vote').send({ seq: seqPoll, choice: 0 }).expect(404);
  await sara.http.post('/chat/feature/vote').send({ seq: poll.seq - 1, choice: 0 }).expect(404);

  const cidEv = randomUUID();
  await ali.http.post('/chat/send').send({ group: gid, clientId: cidEv, body: 'e2e2:event', kind: 'event' }).expect(200);
  const evSeq = (await ali.http.get('/chat/messages?group=' + gid).expect(200)).body.find((m: any) => m.clientId === cidEv).seq;
  await sara.http.post('/chat/feature/vote').send({ seq: evSeq, choice: 0 }).expect(400); // ليس استطلاعاً
  await sara.http.post('/chat/feature/item').send({ seq: evSeq, id: 'item0001', action: 'add', cipher: 'e2e2:x' }).expect(400); // ليس قائمة

  const cidList = randomUUID();
  await sara.http.post('/chat/send').send({ group: gid, clientId: cidList, body: 'e2e2:list', kind: 'list' }).expect(200);
  const listSeq = (await ali.http.get('/chat/messages?group=' + gid).expect(200)).body.find((m: any) => m.clientId === cidList).seq;
  const li1 = await sara.http.post('/chat/feature/item').send({ seq: listSeq, id: 'item0001', action: 'add', cipher: 'e2e2:first' }).expect(200);
  expect(li1.body.items).toEqual([expect.objectContaining({ id: 'item0001', cipher: 'e2e2:first', by: 'sara', done: false, doneBy: null })]);
  await sara.http.post('/chat/feature/item').send({ seq: listSeq, id: 'item0001', action: 'add', cipher: 'e2e2:dup' }).expect(200); // لا تكرار
  const li2 = await mona.http.post('/chat/feature/item').send({ seq: listSeq, id: 'item0001', action: 'toggle' }).expect(200);
  expect(li2.body.items[0]).toMatchObject({ done: true, doneBy: 'mona' });
  await mona.http.post('/chat/feature/item').send({ seq: listSeq, id: 'nope', action: 'toggle' }).expect(404);
  await ali.http.post('/chat/feature/item').send({ seq: listSeq, id: 'item0002', action: 'add', cipher: 'e2e2:second' }).expect(200);
  // الحذف: المضيف فقط أو مشرف المجموعة
  await sara.http.post('/chat/feature/item').send({ seq: listSeq, id: 'item0002', action: 'delete' }).expect(403);
  await eve.http.post('/chat/feature/item').send({ seq: listSeq, id: 'item0001', action: 'delete' }).expect(404);
  const li3 = await ali.http.post('/chat/feature/item').send({ seq: listSeq, id: 'item0002', action: 'delete' }).expect(200);
  expect(li3.body.items.map((i: any) => i.id)).toEqual(['item0001']);
  const li4 = await sara.http.post('/chat/feature/item').send({ seq: listSeq, id: 'item0001', action: 'delete' }).expect(200);
  expect(li4.body.items).toEqual([]);
  const li5 = await ali.http.post('/chat/feature/item').send({ seq: listSeq, id: 'item0003', action: 'add', cipher: 'e2e2:third' }).expect(200);
  expect(li5.body.items[0].by).toBe('ali');
  const li6 = await ali.http.post('/chat/feature/item').send({ seq: listSeq, id: 'item0003', action: 'delete' }).expect(200);
  expect(li6.body.items).toEqual([]);
  await sara.http.post('/chat/feature/item').send({ seq: listSeq, id: 'item0001', action: 'bogus' }).expect(400);

  // رسالة صامتة
  const cidSilent = randomUUID();
  await sara.http.post('/chat/send').send({ to: 'ali', clientId: cidSilent, body: 'e2e2:quiet', silent: true }).expect(200);
  await ali.http.post('/chat/send').send({ to: 'sara', clientId: randomUUID(), body: 'e2e2:loud' }).expect(200);
  msgs = (await ali.http.get('/chat/messages?with=sara').expect(200)).body;
  expect(msgs.find((m: any) => m.clientId === cidSilent).silent).toBe(true);
  expect(msgs.filter((m: any) => m.sender === 'sara').every((m: any) => m.silent === true)).toBe(true);
  expect(msgs.filter((m: any) => m.sender === 'ali').every((m: any) => m.silent === false)).toBe(true);

  // ---------- 5) ماسح الروابط ----------
  const safe = await ali.http.get('/chat/link/check?url=' + encodeURIComponent('https://example.com/page')).expect(200);
  expect(safe.body).toMatchObject({ level: 'safe', reasons: [], host: 'example.com', reports: 0 });
  const official = await ali.http.get('/chat/link/check?url=' + encodeURIComponent('https://www.google.com/search?q=chatly')).expect(200);
  expect(official.body.level).toBe('safe');
  const phish = await ali.http.get('/chat/link/check?url=' + encodeURIComponent('http://paypal-login.xyz/verify-account')).expect(200);
  expect(phish.body.level).toBe('dangerous');
  expect(phish.body.reasons).toEqual(expect.arrayContaining(['http', 'brand', 'tld', 'bait']));
  const js = await ali.http.get('/chat/link/check?url=' + encodeURIComponent('javascript:alert(1)')).expect(200);
  expect(js.body.level).toBe('dangerous');
  expect(js.body.reasons).toContain('scheme');
  const ip = await ali.http.get('/chat/link/check?url=' + encodeURIComponent('http://192.168.1.1/login')).expect(200);
  expect(ip.body.level).toBe('dangerous');
  expect(ip.body.reasons).toEqual(expect.arrayContaining(['ip', 'http', 'bait']));
  const short = await ali.http.get('/chat/link/check?url=' + encodeURIComponent('https://bit.ly/abc')).expect(200);
  expect(short.body.level).toBe('suspicious');
  expect(short.body.reasons).toContain('shortener');
  const creds = await ali.http.get('/chat/link/check?url=' + encodeURIComponent('https://user@chatly.app/')).expect(200);
  expect(creds.body.level).toBe('dangerous');
  expect(creds.body.reasons).toContain('creds');
  const bad = await ali.http.get('/chat/link/check?url=' + encodeURIComponent('not a url')).expect(200);
  expect(bad.body.level).toBe('suspicious');
  expect(bad.body.reasons).toContain('invalid');
  // الإبلاغ: لا تكرار لنفس المبلغ، و3 بلاغات ترفع المستوى إلى مشبوه
  const cleanUrl = 'https://example.org/ok';
  const before = await ali.http.get('/chat/link/check?url=' + encodeURIComponent(cleanUrl)).expect(200);
  expect(before.body).toMatchObject({ level: 'safe', reasons: [], reports: 0 });
  await ali.http.post('/chat/link/report').send({ url: cleanUrl, reason: 'phishing' }).expect(200);
  const dup = await ali.http.post('/chat/link/report').send({ url: cleanUrl, reason: 'phishing' }).expect(200);
  expect(dup.body.reports).toBe(1);
  const one = await ali.http.get('/chat/link/check?url=' + encodeURIComponent(cleanUrl)).expect(200);
  expect(one.body).toMatchObject({ level: 'safe', reports: 1 });
  await sara.http.post('/chat/link/report').send({ url: cleanUrl }).expect(200);
  await mona.http.post('/chat/link/report').send({ url: cleanUrl }).expect(200);
  const promoted = await ali.http.get('/chat/link/check?url=' + encodeURIComponent(cleanUrl)).expect(200);
  expect(promoted.body.reports).toBe(3);
  expect(promoted.body.level).toBe('suspicious');
  expect(promoted.body.reasons).toContain('reported');
  await ali.http.post('/chat/link/report').send({ url: '' }).expect(400);

  // ---------- 6) أعياد الميلاد والمناسبات ----------
  const now = new Date();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  await ali.http.post('/auth/birthday').send({ date: '1990-13-40' }).expect(400);
  await ali.http.post('/auth/birthday').send({ date: '2999-01-01' }).expect(400);
  await ali.http.post('/auth/birthday').send({ date: '' }).expect(200, { birthday: null });
  const bd = `1992-${mm}-${dd}`;
  await ali.http.post('/auth/birthday').send({ date: bd }).expect(200, { birthday: bd });
  expect((await ali.http.get('/auth/me').expect(200)).body.birthday).toBe(bd);
  const saraFriends = (await sara.http.get('/chat/friends').expect(200)).body;
  expect(saraFriends.find((f: any) => f.username === 'ali')).toMatchObject({ state: 'friend', birthday: bd, online: false });
  expect((await eve.http.get('/chat/friends').expect(200)).body).not.toContainEqual(expect.objectContaining({ username: 'ali' }));
  // طلب صداقة معلّق لا يكشف عيد الميلاد
  await ali.http.post('/chat/friends').send({ username: 'eve' }).expect(200);
  const evFriends = (await eve.http.get('/chat/friends').expect(200)).body;
  expect(evFriends.find((f: any) => f.username === 'ali')).toMatchObject({ state: 'incoming', birthday: null });
  const occ = (await sara.http.get('/chat/occasions').expect(200)).body;
  expect(occ.today).toBe(`${now.getUTCFullYear()}-${mm}-${dd}`);
  const bdayItem = occ.items.find((x: any) => x.key === 'bday:ali');
  expect(bdayItem).toMatchObject({ type: 'birthday', username: 'ali', name: 'ali', date: `${mm}-${dd}`, inDays: 0, today: true });
  for (const it of occ.items) {
    expect(it.inDays).toBeGreaterThanOrEqual(0);
    expect(it.inDays).toBeLessThanOrEqual(30);
  }
  expect(scanLink('https://xn--80ak6aa92e.com/').reasons).toContain('punycode');
  expect(scanLink('http://example.com:8080/a?next=https://x.test').reasons).toEqual(expect.arrayContaining(['http', 'port', 'redirect']));
  // مسح التاريخ
  await ali.http.post('/auth/birthday').send({ date: '' }).expect(200, { birthday: null });
  expect((await sara.http.get('/chat/occasions').expect(200)).body.items.some((x: any) => x.key === 'bday:ali')).toBe(false);

  // ---------- 7) الرسائل المجدولة ----------
  await ali.http.get('/chat/schedule').expect(200, []);
  const scr = randomUUID();
  await sara.http.post('/chat/schedule').send({ to: 'ali', clientId: randomUUID(), body: 'e2e2:past', sendAt: Date.now() - 5000 }).expect(400);
  await sara.http.post('/chat/schedule').send({ to: 'ali', clientId: 'bad', body: 'e2e2:x', sendAt: Date.now() + 60000 }).expect(400);
  await eve.http.post('/chat/schedule').send({ to: 'ali', clientId: randomUUID(), body: 'e2e2:x', sendAt: Date.now() + 60000 }).expect(403);
  await sara.http.post('/chat/schedule').send({ to: 'ali', clientId: randomUUID(), body: 'e2e2:x', sendAt: Date.now() + 60000, kind: 'poll' }).expect(400);
  await ali.http.post('/chat/schedule').send({ to: 'ali', clientId: randomUUID(), body: 'e2e2:x', sendAt: Date.now() + 60000 }).expect(400);
  const future = new Date(Date.now() + 3600_000).toISOString();
  const made = await sara.http.post('/chat/schedule').send({ to: 'ali', clientId: scr, body: 'e2e2:later', sendAt: future }).expect(200);
  expect(made.body.id).toBeGreaterThan(0);
  let pending = (await sara.http.get('/chat/schedule').expect(200)).body;
  expect(pending).toHaveLength(1);
  expect(pending[0]).toMatchObject({ id: made.body.id, clientId: scr, body: 'e2e2:later', kind: null, silent: false, to: 'ali', group: null });
  expect(pending[0].sendAt).toBeTruthy();
  expect((await ali.http.get('/chat/schedule').expect(200)).body).toEqual([]);
  await ali.http.post('/chat/schedule/cancel').send({ id: made.body.id }).expect(404); // ليست له
  await sara.http.post('/chat/schedule/cancel').send({ id: made.body.id }).expect(200, {});
  await sara.http.post('/chat/schedule/cancel').send({ id: made.body.id }).expect(404);
  expect((await sara.http.get('/chat/schedule').expect(200)).body).toEqual([]);
  // إعادة الجدولة بنفس clientId بعد الإلغاء تعمل ثم نلغيها
  const again = await sara.http.post('/chat/schedule').send({ to: 'ali', clientId: scr, body: 'e2e2:later2', sendAt: future }).expect(200);
  expect(again.body.id).toBeGreaterThan(made.body.id);
  await sara.http.post('/chat/schedule/cancel').send({ id: again.body.id }).expect(200, {});

  // رسائل مستحقة: فردية عادية، فردية صامتة، مجموعة (استطلاع)
  const dueDm = randomUUID();
  await sara.http.post('/chat/schedule').send({ to: 'ali', clientId: dueDm, body: 'e2e2:due-now', sendAt: new Date(Date.now() + 90_000).toISOString() }).expect(200);
  const dueSilent = randomUUID();
  await ali.http.post('/chat/schedule').send({ to: 'sara', clientId: dueSilent, body: 'e2e2:due-silent', sendAt: new Date(Date.now() + 90_000).toISOString(), silent: true }).expect(200);
  const duePoll = randomUUID();
  await ali.http.post('/chat/schedule').send({ group: gid, clientId: duePoll, body: 'e2e2:due-poll', sendAt: new Date(Date.now() + 90_000).toISOString(), kind: 'poll' }).expect(200);
  // لا شيء مستحق بعد
  const ctl = app.get(ChatController);
  expect(await ctl.dispatchDue()).toBe(0);
  // نُقدّم مواعيد الرسائل الثلاث في قاعدة البيانات بدل انتظار حقيقي طويل
  for (const cid of [dueDm, dueSilent, duePoll]) {
    await pg.query("UPDATE scheduled_messages SET send_at = now() - interval '1 second' WHERE client_id = $1", [cid]);
  }
  const sentCount = await ctl.dispatchDue();
  expect(sentCount).toBe(3);
  expect(await ctl.dispatchDue()).toBe(0); // لا تكرار
  const dmView = (await ali.http.get('/chat/messages?with=sara').expect(200)).body;
  expect(dmView.find((m: any) => m.clientId === dueDm)).toMatchObject({ body: 'e2e2:due-now', silent: false, sender: 'sara' });
  expect(dmView.find((m: any) => m.clientId === dueSilent)).toMatchObject({ body: 'e2e2:due-silent', silent: true, sender: 'ali' });
  const gView = (await mona.http.get('/chat/messages?group=' + gid).expect(200)).body;
  const gp = gView.find((m: any) => m.clientId === duePoll);
  expect(gp).toMatchObject({ kind: 'poll', body: 'e2e2:due-poll', votes: [], items: [], sender: 'ali' });
  expect((await sara.http.get('/chat/schedule').expect(200)).body).toEqual([]);

  // مغادرة المرسل للمجموعة قبل موعد الإرسال: لا تُرسل
  const dueLeave = randomUUID();
  await mona.http.post('/chat/schedule').send({ group: gid, clientId: dueLeave, body: 'e2e2:after-leave', sendAt: new Date(Date.now() + 90_000).toISOString() }).expect(200);
  await mona.http.post('/chat/group').send({ group: gid, action: 'leave' }).expect(200);
  await pg.query("UPDATE scheduled_messages SET send_at = now() - interval '1 second' WHERE client_id = $1", [dueLeave]);
  expect(await ctl.dispatchDue()).toBe(0);
  expect((await ali.http.get('/chat/messages?group=' + gid).expect(200)).body.some((m: any) => m.body === 'e2e2:after-leave')).toBe(false);
  expect(((await pg.query('SELECT count(*)::int AS n FROM scheduled_messages WHERE sent_at IS NULL')) as any).rows[0].n).toBe(0);

  // نفس clientId المستخدم لرسالة أُرسلت لا يُنشئ رسالة ثانية عند إعادة الجدولة
  await sara.http.post('/chat/schedule').send({ to: 'ali', clientId: dueDm, body: 'e2e2:dup', sendAt: future }).expect(409);

  log.mockRestore();
  await app.close();
  await pg.close();
}, 120_000);
