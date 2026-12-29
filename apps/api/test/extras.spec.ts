import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Hub } from '../src/chat';
import { totpCode } from '../src/twofa';

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02, 0x03]);
const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);

it('supports Chatly Premium backend: settings, 2FA, sessions, privacy, folders, vault, channels, polls, moments, reports', async () => {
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
    return { http, user };
  }
  const ali = await join('ali');
  const sara = await join('sara');
  const mona = await join('mona');
  const eve = await join('eve');
  for (const [a, b] of [[ali, 'sara'], [ali, 'mona'], [sara, 'mona']] as const) {
    const other = b === 'sara' ? sara : b === 'mona' ? mona : ali;
    const aName = a === ali ? 'ali' : 'sara';
    await a.http.post('/chat/friends').send({ username: b }).expect(200);
    await other.http.post('/chat/friends').send({ username: aName }).expect(200);
  }

  // ---------- 1) الإعدادات المتزامنة ----------
  const def = await ali.http.get('/chat/settings').expect(200);
  expect(def.body.settings).toMatchObject({ theme: 'system', deliveryMode: 'readable', wallpaper: 'aurora', blur: 28, glow: 0.6, density: 'comfortable', motion: true, adaptive: true });
  expect(def.body.settings.notifications).toEqual({ sound: true, preview: true });
  expect(def.body.settings.privacy).toEqual({ lastSeen: 'everyone', online: true, readReceipts: true, profilePhoto: 'everyone', phoneSearch: false });
  const s1 = await ali.http.post('/chat/settings').send({ settings: { theme: 'dark', accent: '#00AAFF', blur: 99, glow: 2, wallpaper: 'ocean', density: 'compact', focus: { dnd: true, quietStart: '23:00', quietEnd: '07:00', tzOffset: 60 }, privacy: { phoneSearch: true } } }).expect(200);
  expect(s1.body.settings).toMatchObject({ theme: 'dark', accent: '#00aaff', blur: 48, glow: 1, wallpaper: 'ocean', density: 'compact', deliveryMode: 'readable' });
  expect(s1.body.settings.focus).toMatchObject({ dnd: true, quietStart: '23:00', quietEnd: '07:00', tzOffset: 60 });
  expect(s1.body.settings.privacy.phoneSearch).toBe(true);
  const bad = await ali.http.post('/chat/settings').send({ theme: 'neon', wallpaper: 'nope', deliveryMode: 'x', focus: { quietStart: '99:99' }, translate: { target: 'de' } }).expect(200);
  expect(bad.body.settings).toMatchObject({ theme: 'dark', wallpaper: 'ocean', deliveryMode: 'readable', accent: '#00aaff' });
  expect(bad.body.settings.focus.quietStart).toBe('23:00');
  expect(bad.body.settings.translate.target).toBe('ar');
  // الجزئي يدمج ولا يمسح الباقي
  const s2 = await ali.http.post('/chat/settings').send({ patch: { translate: { target: 'fr' } } }).expect(200);
  expect(s2.body.settings.translate.target).toBe('fr');
  expect(s2.body.settings.theme).toBe('dark');
  expect((await ali.http.get('/chat/settings').expect(200)).body.settings.theme).toBe('dark');
  // phone_search متزامن مع users
  const meRow = (await pg.query("SELECT phone_search FROM users WHERE username = 'ali'")) as any;
  expect(meRow.rows[0].phone_search).toBe(true);
  // إعادة للوضع الافتراضي للاختبارات التالية
  await ali.http.post('/chat/settings').send({ theme: 'system', focus: { dnd: false, quietStart: '', quietEnd: '' }, privacy: { phoneSearch: false, online: true } }).expect(200);

  // ---------- 2) Chatly ID + دليل البحث ----------
  const idInfo = await ali.http.get('/chat/id').expect(200);
  expect(idInfo.body).toEqual({ username: 'ali', name: 'ali', link: '/id/ali', qr: '/id/ali/qr.svg' });
  const qrSvg = await request(app.getHttpServer()).get('/id/ali/qr.svg').expect(200);
  expect(qrSvg.headers['content-type']).toContain('image/svg+xml');
  expect(Buffer.from(qrSvg.body).toString('utf8')).toContain('<svg');
  await request(app.getHttpServer()).get('/id/nobody/qr.svg').expect(404);
  const deep = await request(app.getHttpServer()).get('/id/ali').expect(200);
  expect(deep.headers['content-type']).toContain('text/html');
  const dir = await sara.http.get('/chat/directory?q=al').expect(200);
  expect(dir.body.find((x: any) => x.username === 'ali')).toMatchObject({ name: 'ali', state: 'friend' });
  expect((await eve.http.get('/chat/directory?q=al').expect(200)).body.find((x: any) => x.username === 'ali')).toMatchObject({ state: 'none' });
  expect((await sara.http.get('/chat/directory?q=a').expect(200)).body).toEqual([]);
  // البحث باسم @ مع مطابقة تامة
  expect((await eve.http.get('/chat/directory?q=@mona').expect(200)).body[0]).toMatchObject({ username: 'mona', state: 'none' });

  // ---------- 3) Vault ----------
  const note = await ali.http.post('/chat/vault').send({ kind: 'note', title: 'ملاحظة', body: 'نص سري', folder: 'عمل' }).expect(200);
  expect(note.body).toMatchObject({ kind: 'note', title: 'ملاحظة', body: 'نص سري', folder: 'عمل', size: 0 });
  await ali.http.post('/chat/vault').send({ kind: 'link', body: 'javascript:alert(1)' }).expect(400);
  const link = await ali.http.post('/chat/vault').send({ kind: 'link', title: 'موقع', body: 'https://example.com', folder: '' }).expect(200);
  // رفع صورة إلى الخزنة
  const vup = await ali.http.post('/chat/vault/upload?kind=image&folder=صور&title=صورة').set('Content-Type', 'application/octet-stream').send(JPG).expect(200);
  expect(vup.body).toMatchObject({ kind: 'image', title: 'صورة', folder: 'صور', size: JPG.length });
  expect(vup.body.media).toBeTruthy();
  // رفع ملف نصي
  const vfile = await ali.http.post('/chat/vault/upload?kind=file&name=doc.txt').set('Content-Type', 'application/octet-stream').send(Buffer.from('hello vault')).expect(200);
  expect(vfile.body).toMatchObject({ kind: 'file', name: 'doc.txt', size: 11 });
  // ملكية الملفات
  await eve.http.post('/chat/vault').send({ kind: 'image', media: vup.body.media }).expect(400);
  await ali.http.get('/chat/vault').expect(200);
  const list = (await ali.http.get('/chat/vault').expect(200)).body;
  expect(list).toHaveLength(4);
  expect((await ali.http.get('/chat/vault?kind=note').expect(200)).body.map((x: any) => x.title)).toEqual(['ملاحظة']);
  expect((await ali.http.get('/chat/vault?folder=' + encodeURIComponent('صور')).expect(200)).body).toHaveLength(1);
  expect((await ali.http.get('/chat/vault?q=' + encodeURIComponent('سري')).expect(200)).body).toHaveLength(1);
  expect((await eve.http.get('/chat/vault').expect(200)).body).toEqual([]);
  // الوسائط خاصة بالمالك
  await ali.http.get('/media/vault/' + vup.body.id).expect(200);
  await eve.http.get('/media/vault/' + vup.body.id).expect(404);
  // تعديل + حذف
  const edited = await ali.http.post('/chat/vault').send({ id: note.body.id, kind: 'note', title: 'معدلة', body: 'نص جديد' }).expect(200);
  expect(edited.body.title).toBe('معدلة');
  await eve.http.post('/chat/vault/delete').send({ id: note.body.id }).expect(404);
  await ali.http.post('/chat/vault/delete').send({ id: vup.body.id }).expect(200);
  await ali.http.get('/media/vault/' + vup.body.id).expect(404);
  expect((await ali.http.get('/chat/vault').expect(200)).body).toHaveLength(3);
  expect(link.body.kind).toBe('link');

  // ---------- 4) مجلدات Smart Inbox ----------
  await ali.http.post('/chat/folders').send({ name: '' }).expect(400);
  const f1 = await ali.http.post('/chat/folders').send({ name: 'عمل', icon: 'star', rule: 'custom', convs: ['sara', 'g:123', 'sara'], position: 1 }).expect(200);
  expect(f1.body).toMatchObject({ name: 'عمل', icon: 'star', rule: 'custom', convs: ['sara', 'g:123'], position: 1 });
  const f2 = await ali.http.post('/chat/folders').send({ name: 'غير مقروء', rule: 'unread' }).expect(200);
  expect((await ali.http.get('/chat/folders').expect(200)).body.map((x: any) => x.name)).toEqual(['عمل', 'غير مقروء']);
  const f1u = await ali.http.post('/chat/folders').send({ id: f1.body.id, name: 'مهم', rule: 'important', convs: [] }).expect(200);
  expect(f1u.body).toMatchObject({ name: 'مهم', rule: 'important', convs: [] });
  await eve.http.post('/chat/folders/delete').send({ id: f1.body.id }).expect(404);
  await ali.http.post('/chat/folders/delete').send({ id: f1.body.id }).expect(200);
  expect((await ali.http.get('/chat/folders').expect(200)).body).toHaveLength(1);
  expect(f2.body.id).toBeTruthy();

  // ---------- 5) كتم/أهمية المحادثة (توافق + important) ----------
  const p0 = await ali.http.post('/chat/prefs').send({ conv: 'sara' }).expect(200);
  expect(p0.body).toEqual({ conv: 'sara', muted: false, pinned: false, archived: false, theme: '' });
  const p1 = await ali.http.post('/chat/prefs').send({ conv: 'sara', important: true }).expect(200);
  expect(p1.body).toMatchObject({ conv: 'sara', important: true });
  expect((await ali.http.get('/chat/prefs').expect(200)).body.find((x: any) => x.conv === 'sara')).toMatchObject({ important: true });
  await ali.http.post('/chat/prefs').send({ conv: 'sara', important: false }).expect(200);

  // ---------- 6) القنوات ----------
  await ali.http.post('/chat/channels').send({ title: 'قناة', members: ['eve'] }).expect(403);
  const ch = await ali.http.post('/chat/channels').send({ title: 'أخبار الجزائر', handle: 'News_DZ', description: 'أخبار', isPublic: true, members: ['sara'] }).expect(200);
  expect(ch.body.handle).toBe('news_dz');
  const chId = ch.body.id;
  await sara.http.post('/chat/channels').send({ title: 'أخرى', handle: 'news_dz' }).expect(409);
  const chs = (await eve.http.get('/chat/channels').expect(200)).body;
  expect(chs.find((c: any) => c.id === chId)).toMatchObject({ name: 'أخبار الجزائر', handle: 'news_dz', joined: false, followers: 2, posts: 0 });
  expect((await eve.http.get('/chat/channels?q=جزائر').expect(200)).body).toHaveLength(1);
  expect((await eve.http.get('/chat/channels?q=zzz').expect(200)).body).toHaveLength(0);
  // غير المشرف لا ينشر
  await sara.http.post('/chat/send').send({ group: chId, clientId: randomUUID(), body: 'ممنوع' }).expect(403);
  const post1 = await ali.http.post('/chat/send').send({ group: chId, clientId: randomUUID(), body: 'منشور أول' }).expect(200);
  expect(post1.body).toEqual({ status: 'SENT' });
  const post2 = await ali.http.post('/chat/send').send({ group: chId, clientId: randomUUID(), body: 'منشور ثان' }).expect(200);
  // انضمام عام
  const j1 = await eve.http.post('/chat/channel/join').send({ id: chId }).expect(200);
  expect(j1.body).toEqual({ joined: true, id: chId, title: 'أخبار الجزائر' });
  const j1b = await eve.http.post('/chat/channel/join').send({ id: chId }).expect(200);
  expect(j1b.body.joined).toBe(true);
  // eve عضو لكن ليس مشرفاً
  await eve.http.post('/chat/send').send({ group: chId, clientId: randomUUID(), body: 'لن يُنشر' }).expect(403);
  const msgs = (await eve.http.get('/chat/messages?group=' + chId).expect(200)).body;
  expect(msgs.map((m: any) => m.body)).toEqual(['منشور أول', 'منشور ثان']);
  expect(msgs[0].views).toBe(0);
  await eve.http.post('/chat/channel/view').send({ id: chId, seq: msgs[0].seq }).expect(200, { views: 1, seq: msgs[0].seq });
  await eve.http.post('/chat/channel/view').send({ id: chId, seq: msgs[0].seq }).expect(200, { views: 1, seq: msgs[0].seq });
  await sara.http.post('/chat/channel/view').send({ id: chId, seq: msgs[0].seq }).expect(200, { views: 2, seq: msgs[0].seq });
  const cinfo = await ali.http.get('/chat/channel?id=' + chId).expect(200);
  expect(cinfo.body).toMatchObject({ id: chId, title: 'أخبار الجزائر', handle: 'news_dz', isPublic: true, admin: true, followers: 3, posts: 2, views: 2 });
  expect(cinfo.body.invite).toBeTruthy();
  expect((await eve.http.get('/chat/channel?id=' + chId).expect(200)).body).toMatchObject({ admin: false, invite: null, joinRequests: [] });
  await eve.http.post('/chat/channel').send({ id: chId, action: 'update', title: 'x' }).expect(403);
  await ali.http.post('/chat/channel').send({ id: chId, action: 'update', title: 'أخبار', description: 'وصف جديد', isPublic: true }).expect(200);
  await sara.http.post('/chat/channels').send({ title: 'قناة سارة', handle: 'sara_ch' }).expect(200);
  await ali.http.post('/chat/channel').send({ id: chId, action: 'update', handle: 'sara_ch' }).expect(409);
  // قناة خاصة + طلب انضمام + موافقة
  const priv = await ali.http.post('/chat/channels').send({ title: 'خاصة', handle: 'private_ch', isPublic: false }).expect(200);
  await eve.http.post('/chat/channel/join').send({ id: priv.body.id }).expect(403);
  await eve.http.get('/chat/channels').then((r) => expect(r.body.some((c: any) => c.id === priv.body.id)).toBe(false));
  await ali.http.get('/chat/channel?id=' + priv.body.id).then((r) => expect(r.body.invite).toBeTruthy());
  // رابط دعوة قناة تتطلب موافقة
  const pinv = (await ali.http.get('/chat/channel?id=' + priv.body.id).expect(200)).body.invite;
  const reqJoin = await eve.http.post('/chat/join').send({ token: pinv }).expect(200);
  expect(reqJoin.body).toEqual({ pending: true, id: priv.body.id, title: 'خاصة' });
  const jr = await ali.http.get('/chat/join-requests?group=' + priv.body.id).expect(200);
  expect(jr.body.map((x: any) => x.username)).toEqual(['eve']);
  await eve.http.get('/chat/join-requests?group=' + priv.body.id).expect(404);
  await sara.http.post('/chat/join-requests').send({ group: priv.body.id, username: 'eve', approve: true }).expect(404);
  await ali.http.post('/chat/join-requests').send({ group: priv.body.id, username: 'eve', approve: true }).expect(200);
  expect((await eve.http.get('/chat/messages?group=' + priv.body.id).expect(200)).body).toEqual([]);
  // رفض طلب
  const priv2 = await ali.http.post('/chat/channels').send({ title: 'خاصة 2', handle: 'private_ch2', isPublic: false }).expect(200);
  const pinv2 = (await ali.http.get('/chat/channel?id=' + priv2.body.id).expect(200)).body.invite;
  await sara.http.post('/chat/join').send({ token: pinv2 }).expect(200);
  expect((await ali.http.get('/chat/join-requests?group=' + priv2.body.id).expect(200)).body).toHaveLength(1);
  await ali.http.post('/chat/join-requests').send({ group: priv2.body.id, username: 'sara', approve: false }).expect(200);
  expect((await ali.http.get('/chat/join-requests?group=' + priv2.body.id).expect(200)).body).toHaveLength(0);
  await sara.http.get('/chat/messages?group=' + priv2.body.id).expect(404);
  // طلب انضمام عبر /chat/channel/join لقناة تتطلب موافقة (تفعيل approval)
  await ali.http.post('/chat/channel').send({ id: chId, action: 'update', approval: true }).expect(200);
  const reqSara2 = await mona.http.post('/chat/channel/join').send({ id: chId }).expect(200);
  expect(reqSara2.body).toEqual({ pending: true, id: chId, title: 'أخبار' });
  expect((await mona.http.get('/chat/channel?id=' + chId).expect(404)).body).toBeTruthy();
  await ali.http.post('/chat/channel').send({ id: chId, action: 'approve', username: 'mona' }).expect(200);
  await mona.http.get('/chat/messages?group=' + chId).expect(200);
  await ali.http.post('/chat/channel').send({ id: chId, action: 'update', approval: false }).expect(200);

  // ---------- 7) مجموعات: مواضيع + استطلاعات ----------
  const gid = (await ali.http.post('/chat/groups').send({ title: 'فريق', members: ['sara'] }).expect(200)).body.id;
  await ali.http.post('/chat/send').send({ group: gid, clientId: randomUUID(), body: 'في الموضوع', topic: 'عام' }).expect(200);
  await ali.http.post('/chat/send').send({ group: gid, clientId: randomUUID(), body: 'بدون موضوع' }).expect(200);
  const topics = (await sara.http.get('/chat/topics?group=' + gid).expect(200)).body;
  expect(topics).toHaveLength(1);
  expect(topics[0]).toMatchObject({ name: 'عام', count: 1 });
  await eve.http.get('/chat/topics?group=' + gid).expect(404);
  // استطلاع في المجموعة
  await ali.http.post('/chat/polls').send({ group: gid, clientId: randomUUID(), question: '', options: ['أ', 'ب'] }).expect(400);
  await ali.http.post('/chat/polls').send({ group: gid, clientId: randomUUID(), question: 'س', options: ['أ'] }).expect(400);
  await ali.http.post('/chat/polls').send({ group: gid, clientId: 'bad', question: 'س', options: ['أ', 'ب'] }).expect(400);
  const pcid = randomUUID();
  const poll = await ali.http.post('/chat/polls').send({ group: gid, clientId: pcid, question: 'ما رأيكم؟', options: ['أ', 'ب', 'ج'], multi: false, durationMin: 60 }).expect(200);
  expect(poll.body.status).toBe('SENT');
  expect(poll.body.poll).toMatchObject({ question: 'ما رأيكم؟', options: ['أ', 'ب', 'ج'], multi: false, closed: false, total: 0, mine: [] });
  const pollId = poll.body.poll.id;
  // نفس clientId لا يكرر
  const dupPoll = await ali.http.post('/chat/polls').send({ group: gid, clientId: pcid, question: 'مكرر', options: ['أ', 'ب'] }).expect(200);
  expect(dupPoll.body.poll.id).toBe(pollId);
  // رسالة الاستطلاع في السجل مع poll
  const gmsgs = (await sara.http.get('/chat/messages?group=' + gid).expect(200)).body;
  const pm = gmsgs.find((m: any) => m.kind === 'poll2');
  expect(pm).toMatchObject({ seq: poll.body.seq, body: 'ما رأيكم؟', kind: 'poll2' });
  expect(pm.poll).toMatchObject({ id: pollId, total: 0, options: ['أ', 'ب', 'ج'] });
  // تصويت
  await sara.http.post('/chat/polls/vote').send({ id: pollId, options: [0, 1] }).expect(400);
  const v1 = await sara.http.post('/chat/polls/vote').send({ id: pollId, options: ['1'] }).expect(200);
  expect(v1.body).toMatchObject({ total: 1, mine: [1] });
  expect(v1.body.votes[1]).toMatchObject({ i: 1, count: 1, users: ['sara'] });
  const v2 = await ali.http.post('/chat/polls/vote').send({ id: pollId, options: [0] }).expect(200);
  expect(v2.body.total).toBe(2);
  expect((await sara.http.get('/chat/polls?id=' + pollId).expect(200)).body).toMatchObject({ total: 2, mine: [1] });
  // تغيير التصويت يستبدل القديم
  const v3 = await sara.http.post('/chat/polls/vote').send({ id: pollId, options: [2] }).expect(200);
  expect(v3.body.votes.map((v: any) => v.count)).toEqual([1, 0, 1]);
  expect(v3.body.mine).toEqual([2]);
  await eve.http.post('/chat/polls/vote').send({ id: pollId, options: [0] }).expect(404);
  await eve.http.get('/chat/polls?id=' + pollId).expect(404);
  await ali.http.post('/chat/polls/vote').send({ id: pollId, options: [99] }).expect(400);
  // إغلاق
  await sara.http.post('/chat/polls/close').send({ id: pollId }).expect(403);
  const closed = await ali.http.post('/chat/polls/close').send({ id: pollId }).expect(200);
  expect(closed.body.closed).toBe(true);
  await sara.http.post('/chat/polls/vote').send({ id: pollId, options: [0] }).expect(400);
  // استطلاع متعدد في محادثة فردية
  const mp = await ali.http.post('/chat/polls').send({ to: 'sara', clientId: randomUUID(), question: 'اختر عدة', options: ['1', '2', '3', '4'], multi: true, durationMin: 0 }).expect(200);
  expect(mp.body.poll.multi).toBe(true);
  const mv = await sara.http.post('/chat/polls/vote').send({ id: mp.body.poll.id, options: [0, 2, 2] }).expect(200);
  expect(mv.body.mine).toEqual([0, 2]);
  expect(mv.body.total).toBe(2);
  expect(mp.body.poll.creator).toBe('ali');
  const dmsgs = (await ali.http.get('/chat/messages?with=sara').expect(200)).body;
  const dpm = dmsgs.find((m: any) => m.kind === 'poll2');
  expect(dpm.poll.options).toEqual(['1', '2', '3', '4']);
  await ali.http.post('/chat/polls').send({ to: 'eve', clientId: randomUUID(), question: 'x', options: ['a', 'b'] }).expect(403);
  // القناة: المشرف فقط ينشئ استطلاعاً
  await eve.http.post('/chat/polls').send({ group: chId, clientId: randomUUID(), question: 'للمشتركين', options: ['نعم', 'لا'] }).expect(403);
  const cp = await ali.http.post('/chat/polls').send({ group: chId, clientId: randomUUID(), question: 'للمشتركين', options: ['نعم', 'لا'] }).expect(200);
  expect(cp.body.poll.options).toEqual(['نعم', 'لا']);
  const cv = await eve.http.post('/chat/polls/vote').send({ id: cp.body.poll.id, options: [0] }).expect(200);
  expect(cv.body.total).toBe(1);

  // ---------- 8) Moments: جمهور محدد، مدة، فيديو، رد ----------
  await ali.http.post('/chat/status').send({ text: 'للجميع' }).expect(200);
  await ali.http.post('/chat/status').send({ text: 'محدد', audience: 'selected' }).expect(400);
  await ali.http.post('/chat/status').send({ text: 'محدد', audience: 'selected', only: ['eve'] }).expect(400);
  const sel = await ali.http.post('/chat/status').send({ text: 'محدد', audience: 'selected', only: ['sara'] }).expect(200);
  expect(sel.body).toMatchObject({ kind: 'text', duration: 0 });
  const selId = sel.body.id;
  expect((await sara.http.get('/chat/statuses').expect(200)).body.friends[0].statuses.some((x: any) => x.id === selId)).toBe(true);
  expect((await mona.http.get('/chat/statuses').expect(200)).body.friends.flatMap((f: any) => f.statuses).some((x: any) => x.id === selId)).toBe(false);
  await mona.http.post('/chat/status/view').send({ id: selId }).expect(404);
  await mona.http.post('/chat/status/reply').send({ id: selId, text: 'hi' }).expect(404);
  const rep = await sara.http.post('/chat/status/reply').send({ id: selId, text: 'جميل!' }).expect(200);
  expect(rep.body).toMatchObject({ ok: true, to: 'ali' });
  const dmAfter = (await ali.http.get('/chat/messages?with=sara').expect(200)).body;
  expect(dmAfter.some((m: any) => m.body === 'جميل!' && m.sender === 'sara' && m.seq === rep.body.seq)).toBe(true);
  await ali.http.post('/chat/status/reply').send({ id: selId, text: 'لنفسي' }).expect(400);
  // فيديو
  await ali.http.post('/chat/status/upload?kind=video').set('Content-Type', 'application/octet-stream').send(JPG).expect(415);
  const vupSt = await ali.http.post('/chat/status/upload?kind=video').set('Content-Type', 'application/octet-stream').send(WEBM).expect(200);
  const vst = await ali.http.post('/chat/status').send({ media: vupSt.body.id, kind: 'video', audience: 'friends', duration: 15, text: 'فيديو' }).expect(200);
  expect(vst.body).toMatchObject({ kind: 'video', duration: 15 });
  const mediaV = await sara.http.get('/media/status/' + vst.body.id).expect(200);
  expect(mediaV.headers['content-type']).toContain('video/webm');
  await eve.http.get('/media/status/' + vst.body.id).expect(404);
  const saraSt = (await sara.http.get('/chat/statuses').expect(200)).body.friends.find((f: any) => f.username === 'ali');
  expect(saraSt.statuses.find((x: any) => x.id === vst.body.id)).toMatchObject({ kind: 'video', duration: 15 });
  // المدة تُقصّ إلى 3..30
  const imgUp = await ali.http.post('/chat/status/upload').set('Content-Type', 'application/octet-stream').send(JPG).expect(200);
  const ist = await ali.http.post('/chat/status').send({ media: imgUp.body.id, duration: 99 }).expect(200);
  expect(ist.body).toMatchObject({ kind: 'image', duration: 30 });
  const aliMine = (await ali.http.get('/chat/statuses').expect(200)).body.mine;
  expect(aliMine.every((x: any) => typeof x.kind === 'string' && typeof x.duration === 'number')).toBe(true);

  // ---------- 9) الخصوصية ----------
  // إيصالات القراءة
  const rc = randomUUID();
  await ali.http.post('/chat/send').send({ to: 'sara', clientId: rc, body: 'هل قرأتها؟' }).expect(200);
  await sara.http.post('/chat/settings').send({ privacy: { readReceipts: false } }).expect(200);
  await sara.http.post('/chat/read').send({ with: 'ali' }).expect(200);
  expect((await ali.http.get('/chat/messages?with=sara').expect(200)).body.find((m: any) => m.clientId === rc).read).toBe(false);
  await sara.http.post('/chat/settings').send({ privacy: { readReceipts: true } }).expect(200);
  await sara.http.post('/chat/read').send({ with: 'ali' }).expect(200);
  expect((await ali.http.get('/chat/messages?with=sara').expect(200)).body.find((m: any) => m.clientId === rc).read).toBe(true);
  // صورة الحساب حسب الخصوصية
  await ali.http.post('/media/avatar').set('Content-Type', 'image/jpeg').send(JPG).expect(200);
  await sara.http.get('/media/avatar/ali').expect(200);
  await ali.http.post('/chat/settings').send({ privacy: { profilePhoto: 'nobody' } }).expect(200);
  await sara.http.get('/media/avatar/ali').expect(404);
  await ali.http.get('/media/avatar/ali').expect(200);
  await ali.http.post('/chat/settings').send({ privacy: { profilePhoto: 'friends' } }).expect(200);
  await sara.http.get('/media/avatar/ali').expect(200);
  await eve.http.get('/media/avatar/ali').expect(404);
  await ali.http.post('/chat/settings').send({ privacy: { profilePhoto: 'everyone' } }).expect(200);
  await eve.http.get('/media/avatar/ali').expect(200);
  // إخفاء متصل
  const fr0 = (await sara.http.get('/chat/friends').expect(200)).body.find((x: any) => x.username === 'ali');
  expect(fr0).toHaveProperty('online', false);

  // ---------- 10) الإبلاغ ----------
  await sara.http.post('/chat/report').send({ username: 'eve', reason: 'spam', note: 'إزعاج' }).expect(200);
  await sara.http.post('/chat/report').send({ reason: 'spam' }).expect(400);
  await sara.http.post('/chat/report').send({ username: 'ghost', reason: 'abuse' }).expect(404);
  await sara.http.post('/chat/report').send({ group: gid, seq: pm.seq, reason: 'other' }).expect(200);
  const repRows = (await pg.query('SELECT count(*)::int AS n FROM reports')) as any;
  expect(repRows.rows[0].n).toBe(2);

  // ---------- 11) التحقق الثنائي (2FA) ----------
  expect((await ali.http.get('/auth/2fa').expect(200)).body).toEqual({ enabled: false });
  await ali.http.post('/auth/2fa/enable').send({ code: '123456' }).expect(400);
  const setup = await ali.http.post('/auth/2fa/setup').expect(200);
  expect(setup.body.secret).toMatch(/^[A-Z2-7]{32}$/);
  expect(setup.body.otpauth).toContain('otpauth://totp/Chatly:');
  expect(setup.body.qr).toMatch(/^data:image\/png;base64,/);
  const code = totpCode(setup.body.secret);
  await ali.http.post('/auth/2fa/enable').send({ code: '000000' }).expect(400);
  const enabled = await ali.http.post('/auth/2fa/enable').send({ code }).expect(200);
  expect(enabled.body.enabled).toBe(true);
  expect(enabled.body.recovery).toHaveLength(8);
  expect((await ali.http.get('/auth/2fa').expect(200)).body).toEqual({ enabled: true });
  // دخول بدون رمز → يطلب الخطوة الثانية
  const a1 = request.agent(app.getHttpServer());
  expect((await a1.post('/auth/login').send(ali.user).expect(200)).body).toEqual({ twofa: true });
  await a1.get('/auth/me').expect(401);
  await a1.post('/auth/login').send({ ...ali.user, code: '000000' }).expect(401);
  const a2 = request.agent(app.getHttpServer());
  expect((await a2.post('/auth/login').send({ ...ali.user, code: totpCode(setup.body.secret) }).expect(200)).body).toEqual({ email: ali.user.email });
  await a2.get('/auth/me').expect(200);
  // رمز استرداد يعمل مرة واحدة فقط
  const rc1 = enabled.body.recovery[0];
  const a3 = request.agent(app.getHttpServer());
  expect((await a3.post('/auth/login').send({ ...ali.user, code: rc1 }).expect(200)).body).toEqual({ email: ali.user.email });
  const a4 = request.agent(app.getHttpServer());
  await a4.post('/auth/login').send({ ...ali.user, code: rc1 }).expect(401);
  // إيقاف: كلمة المرور + رمز صالح
  await ali.http.post('/auth/2fa/disable').send({ password: 'wrong-pass-123', code: totpCode(setup.body.secret) }).expect(400);
  await ali.http.post('/auth/2fa/disable').send({ password: ali.user.password, code: '000000' }).expect(400);
  await ali.http.post('/auth/2fa/disable').send({ password: ali.user.password, code: enabled.body.recovery[1] }).expect(200);
  expect((await ali.http.get('/auth/2fa').expect(200)).body).toEqual({ enabled: false });
  const a5 = request.agent(app.getHttpServer());
  expect((await a5.post('/auth/login').send(ali.user).expect(200)).body).toEqual({ email: ali.user.email });

  // ---------- 12) الجلسات + سجل الدخول ----------
  const sessions = (await ali.http.get('/auth/sessions').expect(200)).body;
  expect(sessions.length).toBeGreaterThanOrEqual(2);
  expect(sessions[0]).toEqual(expect.objectContaining({ id: expect.stringMatching(/^[a-f0-9]{64}$/), current: expect.any(Boolean), at: expect.anything() }));
  expect(sessions.filter((s: any) => s.current)).toHaveLength(1);
  const other = sessions.find((s: any) => !s.current);
  const rev = await ali.http.post('/auth/sessions/revoke').send({ id: other.id }).expect(200);
  expect(rev.body).toEqual({ ok: true, revoked: true });
  const rev2 = await ali.http.post('/auth/sessions/revoke').send({ id: other.id }).expect(200);
  expect(rev2.body.revoked).toBe(false);
  await ali.http.post('/auth/sessions/revoke').send({ id: 'bad' }).expect(400);
  // لا يمكن إلغاء الجلسة الحالية عبر هذه النقطة
  const cur = sessions.find((s: any) => s.current);
  expect((await ali.http.post('/auth/sessions/revoke').send({ id: cur.id }).expect(200)).body.revoked).toBe(false);
  await ali.http.get('/auth/me').expect(200);
  const events = (await ali.http.get('/auth/login-events').expect(200)).body;
  expect(events.length).toBeGreaterThanOrEqual(4);
  expect(events[0]).toEqual(expect.objectContaining({ id: expect.any(Number), device: expect.any(String), ip: expect.any(String), at: expect.anything() }));

  log.mockRestore();
}, 120000);
