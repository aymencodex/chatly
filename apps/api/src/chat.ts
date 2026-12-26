import { Body, Controller, Get, HttpCode, HttpException, Inject, Injectable, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { Server } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import * as argon2 from 'argon2';
import { AuthController, Db, DB } from './auth';
import { removeFile, saveMedia } from './media';

@Injectable()
export class Hub {
  private sockets = new Map<WebSocket, Request>();
  constructor(@Inject(AuthController) private auth: AuthController) {}

  attach(server: Server) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
    server.on('upgrade', async (req: any, socket, head) => {
      try {
        // يمنع موقعاً آخر من فتح الاتصال بحساب المستخدم
        if (req.url !== '/ws' || new URL(req.headers.origin).host !== req.headers.host) throw 0;
        await this.auth.user(req);
        if (this.sockets.size > 5000) throw 0;
        wss.handleUpgrade(req, socket, head, (ws) => {
          ws.on('error', () => ws.terminate());
          this.sockets.set(ws, req);
          ws.on('close', () => this.sockets.delete(ws));
        });
      } catch {
        socket.destroy();
      }
    });
  }

  async online(id: string) {
    for (const req of this.sockets.values()) if ((await this.auth.user(req).catch(() => null))?.id === id) return true;
    return false;
  }

  async push(userIds: string[], data: unknown) {
    for (const [ws, req] of this.sockets) {
      try {
        // يُعاد فحص الجلسة حتى لا يستقبل جهاز أُخرج
        if (userIds.includes((await this.auth.user(req)).id)) ws.send(JSON.stringify(data));
      } catch {
        ws.close();
      }
    }
  }
}

const fail = (status: number, message: string): never => {
  throw new HttpException(message, status);
};

@Controller('chat')
export class ChatController {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(AuthController) private auth: AuthController,
    @Inject(Hub) private hub: Hub,
  ) {}

  private async pair(req: Request, username: unknown) {
    const me = await this.auth.user(req);
    if (!me.username) fail(400, 'احفظ اسم المستخدم أولاً');
    const { rows } = await this.db.query(
      'SELECT id, username FROM users WHERE username = $1 AND verified_at IS NOT NULL',
      [String(username ?? '').trim().toLowerCase()],
    );
    const other = rows[0];
    if (!other) fail(404, 'المستخدم غير موجود');
    if (other.id === me.id) fail(400, 'لا يمكنك مراسلة نفسك');
    return { me, other, key: [me.id, other.id].sort().join(':') };
  }

  private async friends(x: string, y: string) {
    const { rows } = await this.db.query(
      'SELECT 1 FROM friendships WHERE accepted AND ((a = $1 AND b = $2) OR (a = $2 AND b = $1))', [x, y]);
    return rows.length > 0;
  }

  @Get('friends')
  async relations(@Req() req: Request) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT u.id, u.username, u.display_name AS name, f.created_at AS at,
         CASE WHEN f.accepted THEN 'friend' WHEN f.a = $1 THEN 'sent' ELSE 'incoming' END AS state
       FROM friendships f JOIN users u ON u.id = CASE WHEN f.a = $1 THEN f.b ELSE f.a END WHERE f.a = $1 OR f.b = $1
       UNION ALL SELECT u.id, u.username, u.display_name, NULL, 'blocked' FROM blocks k JOIN users u ON u.id = k.b WHERE k.a = $1`,
      [me.id]);
    return Promise.all(rows.map(async ({ id, ...r }) => ({ ...r, online: r.state === 'friend' && (await this.hub.online(id)) })));
  }

  // إشارات المكالمة فقط؛ الصوت والصورة ينتقلان مباشرة بين الجهازين
  @Post('signal')
  @HttpCode(200)
  async signal(@Req() req: Request, @Body() b: any) {
    const { me, other } = await this.pair(req, b?.to);
    this.auth.limit('signal:' + me.id, 1000);
    if (JSON.stringify(b.data ?? null).length > 30_000) fail(413, 'طلب غير صالح');
    if (!(await this.friends(me.id, other.id))) fail(403, 'أضفه صديقاً أولاً');
    await this.hub.push([other.id], { type: 'call', from: me.username, name: me.display_name, data: b.data });
    const online = await this.hub.online(other.id);
    if (b.data?.missed || (b.data?.kind === 'offer' && !online)) {
      await this.note(other.id, me.id, 'missed');
      await this.hub.push([other.id], { type: 'friends' });
    }
    return { online };
  }

  @Post('discoverable')
  @HttpCode(200)
  async discoverable(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    if (typeof b?.on === 'boolean') await this.db.query('UPDATE users SET phone_search = $1 WHERE id = $2', [b.on, me.id]);
    return { on: typeof b?.on === 'boolean' ? b.on : me.phone_search, phone: !!me.phone };
  }

  // لا يُعاد الرقم أبداً، ولا يظهر إلا من سمح بذلك
  @Get('phone')
  async byPhone(@Req() req: Request, @Query('q') q: string) {
    const me = await this.auth.user(req);
    this.auth.limit('find:' + me.id, 20);
    const phone = String(q ?? '').replace(/[\s()-]/g, '').replace(/^00/, '+').replace(/^0(?=[567]\d{8}$)/, '+213');
    const { rows } = await this.db.query(
      `SELECT u.username, u.display_name AS name,
         CASE WHEN f.accepted THEN 'friend' WHEN f.a = $1 THEN 'sent' WHEN f.b = $1 THEN 'incoming' ELSE 'none' END AS state
       FROM users u LEFT JOIN friendships f ON (f.a = $1 AND f.b = u.id) OR (f.b = $1 AND f.a = u.id)
       WHERE u.phone = $2 AND u.phone_search AND u.username IS NOT NULL AND u.id <> $1
         AND NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.a = $1 AND k.b = u.id) OR (k.b = $1 AND k.a = u.id))`, [me.id, phone]);
    return rows;
  }

  @Post('delete-account')
  @HttpCode(200)
  async deleteAccount(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('del:' + me.id);
    if (!(await argon2.verify(me.password_hash, String(b?.password ?? '')))) fail(400, 'كلمة المرور الحالية خاطئة');
    const files = await this.db.query('SELECT media FROM messages WHERE sender_id = $1 AND media IS NOT NULL', [me.id]);
    await this.db.query('DELETE FROM users WHERE id = $1', [me.id]);
    for (const f of files.rows) await removeFile(this.db, f.media);
    await removeFile(this.db, me.avatar);
    // كل مجموعة بقيت بلا مشرف تحصل على واحد
    await this.db.query(
      `UPDATE conversation_members m SET admin = true WHERE m.user_id =
         (SELECT x.user_id FROM conversation_members x WHERE x.conversation_id = m.conversation_id ORDER BY x.user_id LIMIT 1)
       AND NOT EXISTS (SELECT 1 FROM conversation_members y WHERE y.conversation_id = m.conversation_id AND y.admin)
       AND m.conversation_id IN (SELECT id FROM conversations WHERE title IS NOT NULL)`);
    return {};
  }

  private async note(user: string, actor: string, type: string) {
    await this.db.query('INSERT INTO notifications(user_id, actor, type) VALUES($1, $2, $3)', [user, actor, type]);
  }

  @Get('notifications')
  async notifications(@Req() req: Request) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT n.id::int, n.type, n.read, n.created_at AS at, u.display_name AS name, u.username
       FROM notifications n JOIN users u ON u.id = n.actor WHERE n.user_id = $1 ORDER BY n.id DESC LIMIT 50`, [me.id]);
    return rows;
  }

  @Post('notifications')
  @HttpCode(200)
  async mark(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const args = [me.id, Number.isInteger(b?.id) ? b.id : null];
    const where = 'user_id = $1 AND ($2::bigint IS NULL OR id = $2)';
    await this.db.query(b?.action === 'delete' ? `DELETE FROM notifications WHERE ${where}` : `UPDATE notifications SET read = true WHERE ${where}`, args);
    return {};
  }

  // المساعد يعمل على الحاسوب عبر Ollama ولا تُحفظ محادثته
  @Post('bot')
  @HttpCode(200)
  async bot(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('bot:' + me.id, 100);
    const messages = (Array.isArray(b?.messages) ? b.messages : []).slice(-10)
      .filter((m: any) => ['user', 'assistant'].includes(m?.role) && typeof m.content === 'string')
      .map((m: any) => ({ role: m.role, content: m.content.slice(0, 2000) }));
    if (!messages.length) fail(400, 'طلب غير صالح');
    // المفتاح يبقى في الخادم ولا يصل إلى المتصفح أبداً
    const key = process.env.GEMINI_API_KEY;
    if (!key) fail(503, 'المساعد غير متاح. تحقق من المفتاح');
    let status = 503;
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({
          model: process.env.AI_MODEL ?? 'gemini-3.5-flash-lite',
          messages: [{ role: 'system', content: 'You are the Chatly assistant. Be helpful and brief. Reply in the language of the user. Say when you are unsure.' }, ...messages],
        }),
      });
      status = r.status;
      const reply = ((await r.json()) as any)?.choices?.[0]?.message?.content;
      if (!r.ok || !reply) throw 0;
      return { reply: String(reply) };
    } catch {
      if (status === 429) return fail(429, 'انتهت الحصة المجانية مؤقتاً');
      console.error('AI request failed, status', status);
      return fail(503, 'المساعد غير متاح. تحقق من المفتاح');
    }
  }

  // المفاتيح العامة فقط؛ المفتاح الخاص لا يغادر جهاز صاحبه
  @Post('key')
  @HttpCode(200)
  async setKey(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query('SELECT key FROM public_keys WHERE user_id = $1', [me.id]);
    if (typeof b?.key === 'string') {
      if (!/^B[A-Za-z0-9+/]{86}=$/.test(b.key)) fail(400, 'طلب غير صالح');
      await this.db.query('INSERT INTO public_keys VALUES($1, $2) ON CONFLICT (user_id) DO UPDATE SET key = $2', [me.id, b.key]);
    }
    return { key: b?.key ?? rows[0]?.key ?? null };
  }

  @Get('key')
  async getKey(@Req() req: Request, @Query('with') username: string) {
    const { other } = await this.pair(req, username);
    const { rows } = await this.db.query('SELECT key FROM public_keys WHERE user_id = $1', [other.id]);
    return { key: rows[0]?.key ?? null };
  }

  @Get('search')
  async search(@Req() req: Request, @Query('q') q: string) {
    const me = await this.auth.user(req);
    const term = String(q ?? '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (term.length < 2) return [];
    const { rows } = await this.db.query(
      `SELECT u.username, u.display_name AS name,
         CASE WHEN f.accepted THEN 'friend' WHEN f.a = $1 THEN 'sent' WHEN f.b = $1 THEN 'incoming' ELSE 'none' END AS state
       FROM users u LEFT JOIN friendships f ON (f.a = $1 AND f.b = u.id) OR (f.b = $1 AND f.a = u.id)
       WHERE u.id <> $1 AND u.verified_at IS NOT NULL AND starts_with(u.username, $2)
         AND NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.a = $1 AND k.b = u.id) OR (k.b = $1 AND k.a = u.id))
       ORDER BY u.username LIMIT 10`, [me.id, term]);
    return rows;
  }

  @Post('friends')
  @HttpCode(200)
  async relate(@Req() req: Request, @Body() body: any) {
    const { me, other } = await this.pair(req, body?.username);
    const ids = [me.id, other.id];
    const both = '(a = $1 AND b = $2) OR (a = $2 AND b = $1)';
    if (body.action === 'block') {
      await this.db.query(`DELETE FROM friendships WHERE ${both}`, ids);
      await this.db.query('INSERT INTO blocks VALUES($1, $2) ON CONFLICT DO NOTHING', ids);
    } else if (body.action === 'unblock') {
      await this.db.query('DELETE FROM blocks WHERE a = $1 AND b = $2', ids);
    } else if (body.action === 'remove') {
      await this.db.query(`DELETE FROM friendships WHERE ${both}`, ids);
    } else {
      // الحظر في أي اتجاه يظهر كأن المستخدم غير موجود
      if ((await this.db.query(`SELECT 1 FROM blocks WHERE ${both}`, ids)).rows[0]) fail(404, 'المستخدم غير موجود');
      const got = await this.db.query('UPDATE friendships SET accepted = true WHERE a = $2 AND b = $1 RETURNING 1', ids);
      if (got.rows[0]) await this.note(other.id, me.id, 'accepted');
      else if (!(await this.friends(me.id, other.id)))
        await this.db.query(`INSERT INTO friendships(a, b) SELECT $1::uuid, $2::uuid
          WHERE NOT EXISTS (SELECT 1 FROM friendships WHERE ${both}) ON CONFLICT DO NOTHING RETURNING 1`, ids).then((r) => (r.rows[0] ? this.note(other.id, me.id, 'request') : undefined));
    }
    await this.hub.push(ids, { type: 'friends' });
    return { message: 'تم' };
  }

  @Post('read')
  @HttpCode(200)
  async read(@Req() req: Request, @Body() body: any) {
    if (body?.group) {
      const g = await this.group(req, body.group);
      await this.db.query(
        `UPDATE conversation_members SET read_seq = COALESCE((SELECT max(seq) FROM messages WHERE conversation_id = $1), 0)
         WHERE conversation_id = $1 AND user_id = $2`, [g.id, g.me.id]);
      return {};
    }
    const { me, other, key } = await this.pair(req, body?.with);
    const { rows } = await this.db.query(
      `UPDATE messages SET read_at = now() WHERE read_at IS NULL AND sender_id = $2
       AND conversation_id = (SELECT id FROM conversations WHERE pair = $1) RETURNING 1`, [key, other.id]);
    if (rows[0]) await this.hub.push([other.id], { type: 'read', by: me.username });
    return {};
  }

  @Post('typing')
  @HttpCode(200)
  async typing(@Req() req: Request, @Body() body: any) {
    const { me, other } = await this.pair(req, body?.to);
    if (await this.friends(me.id, other.id)) await this.hub.push([other.id], { type: 'typing', from: me.username });
    return {};
  }

  @Post('delete')
  @HttpCode(200)
  async remove(@Req() req: Request, @Body() body: any) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      'DELETE FROM messages WHERE sender_id = $1 AND client_id::text = $2 RETURNING conversation_id, media', [me.id, String(body?.clientId)]);
    if (rows[0]) {
      await removeFile(this.db, rows[0].media);
      const m = await this.db.query('SELECT user_id FROM conversation_members WHERE conversation_id = $1', [rows[0].conversation_id]);
      await this.hub.push(m.rows.map((r) => r.user_id), { type: 'delete', clientId: body.clientId });
    }
    return {};
  }

  @Get('list')
  async list(@Req() req: Request) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT u.username, u.display_name AS name, m.body, m.kind, m.created_at AS at,
         (SELECT count(*)::int FROM messages x WHERE x.conversation_id = a.conversation_id AND x.sender_id <> $1 AND x.read_at IS NULL) AS unread
       FROM conversation_members a
       JOIN conversation_members b ON b.conversation_id = a.conversation_id AND b.user_id <> a.user_id
       JOIN users u ON u.id = b.user_id
       JOIN messages m ON m.seq = (SELECT max(seq) FROM messages WHERE conversation_id = a.conversation_id)
       WHERE a.user_id = $1 AND a.conversation_id IN (SELECT id FROM conversations WHERE title IS NULL) ORDER BY m.seq DESC`,
      [me.id],
    );
    return rows;
  }

  private async group(req: Request, id: unknown) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT c.id, m.admin FROM conversations c JOIN conversation_members m ON m.conversation_id = c.id
       WHERE c.id::text = $1 AND m.user_id = $2 AND c.title IS NOT NULL`, [String(id), me.id]);
    if (!rows[0]) fail(404, 'المجموعة غير موجودة');
    return { me, id: rows[0].id as string, admin: rows[0].admin as boolean };
  }

  private async members(id: string) {
    const { rows } = await this.db.query(
      `SELECT u.id, u.username, u.display_name AS name, m.admin FROM conversation_members m
       JOIN users u ON u.id = m.user_id WHERE m.conversation_id = $1 ORDER BY m.admin DESC, u.username`, [id]);
    return rows;
  }

  private async changed(ids: string[]) {
    await this.hub.push(ids, { type: 'friends' });
  }

  private async addMember(meId: string, conv: string, username: unknown) {
    const { rows } = await this.db.query('SELECT id FROM users WHERE username = $1', [String(username)]);
    if (!rows[0] || !(await this.friends(meId, rows[0].id))) fail(403, 'يمكنك إضافة أصدقائك فقط');
    await this.db.query('INSERT INTO conversation_members(conversation_id, user_id) VALUES($1, $2) ON CONFLICT DO NOTHING', [conv, rows[0].id]);
    await this.note(rows[0].id, meId, 'group');
  }

  @Get('groups')
  async groups(@Req() req: Request) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT c.id, c.title AS name, x.body, x.kind, x.created_at AS at,
        (SELECT count(*)::int FROM messages n WHERE n.conversation_id = c.id AND n.seq > a.read_seq AND n.sender_id <> $1) AS unread
       FROM conversation_members a JOIN conversations c ON c.id = a.conversation_id AND c.title IS NOT NULL
       LEFT JOIN messages x ON x.seq = (SELECT max(seq) FROM messages WHERE conversation_id = c.id) WHERE a.user_id = $1`, [me.id]);
    return rows;
  }

  @Post('groups')
  @HttpCode(200)
  async create(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const title = String(b?.title ?? '').trim();
    const names: unknown[] = Array.isArray(b?.members) ? b.members.slice(0, 50) : [];
    if (!title || title.length > 50 || !names.length) fail(400, 'اكتب اسماً واختر عضواً');
    // يُفحص الجميع قبل الإنشاء حتى لا تبقى مجموعة ناقصة
    for (const n of names) {
      const u = (await this.db.query('SELECT id FROM users WHERE username = $1', [String(n)])).rows[0];
      if (!u || !(await this.friends(me.id, u.id))) fail(403, 'يمكنك إضافة أصدقائك فقط');
    }
    const id = (await this.db.query(`INSERT INTO conversations(pair, title) VALUES('g:' || gen_random_uuid(), $1) RETURNING id`, [title])).rows[0].id;
    await this.db.query('INSERT INTO conversation_members(conversation_id, user_id, admin) VALUES($1, $2, true)', [id, me.id]);
    for (const n of names) await this.addMember(me.id, id, n);
    await this.changed((await this.members(id)).map((m) => m.id));
    return { id };
  }

  @Get('group')
  async info(@Req() req: Request, @Query('id') gid: string) {
    const { id, admin } = await this.group(req, gid);
    return { admin, members: (await this.members(id)).map(({ id: _, ...m }) => m) };
  }

  @Post('group')
  @HttpCode(200)
  async manage(@Req() req: Request, @Body() b: any) {
    const { me, id, admin } = await this.group(req, b?.group);
    const before = await this.members(id);
    const target = before.find((m) => m.username === b.username);
    if (b.action !== 'leave' && !admin) fail(403, 'للمشرف فقط');
    if (b.action === 'add') await this.addMember(me.id, id, b.username);
    else if (b.action === 'rename') {
      const title = String(b.title ?? '').trim();
      if (!title || title.length > 50) fail(400, 'اكتب اسماً واختر عضواً');
      await this.db.query('UPDATE conversations SET title = $1 WHERE id = $2', [title, id]);
    } else if (b.action === 'admin' && target) {
      await this.db.query('UPDATE conversation_members SET admin = true WHERE conversation_id = $1 AND user_id = $2', [id, target.id]);
    } else if (b.action === 'leave' || (b.action === 'remove' && target && target.id !== me.id)) {
      await this.db.query('DELETE FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
        [id, b.action === 'leave' ? me.id : target.id]);
      // لا تبقى مجموعة بلا مشرف
      await this.db.query(
        `UPDATE conversation_members SET admin = true WHERE conversation_id = $1
         AND NOT EXISTS (SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND admin)
         AND user_id = (SELECT user_id FROM conversation_members WHERE conversation_id = $1 LIMIT 1)`, [id]);
    } else fail(400, 'طلب غير صالح');
    await this.changed([...before, ...(await this.members(id))].map((m) => m.id));
    return {};
  }

  @Get('messages')
  async messages(@Req() req: Request, @Query('with') username: string, @Query('group') gid?: string) {
    const key = gid
      ? (await this.db.query('SELECT pair FROM conversations WHERE id = $1', [(await this.group(req, gid)).id])).rows[0].pair
      : (await this.pair(req, username)).key;
    const { rows } = await this.db.query(
      `SELECT m.seq::int, m.client_id AS "clientId", u.username AS sender, m.body, m.media, m.kind, m.name, m.opened_at IS NOT NULL AS opened, m.created_at AS at, m.read_at IS NOT NULL AS read
       FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN users u ON u.id = m.sender_id
       WHERE c.pair = $1 ORDER BY m.seq DESC LIMIT 50`,
      [key],
    );
    return rows.reverse();
  }

  @Post('send')
  @HttpCode(200)
  async send(@Req() req: Request, @Body() b: any) {
    const body = typeof b?.body === 'string' ? b.body.trim() : '';
    if (!body || body.length > (body.startsWith('e2e1:') ? 24000 : 4000)) fail(400, 'الرسالة فارغة أو طويلة جداً');
    return this.store(req, b, body);
  }

  @Post('upload')
  @HttpCode(200)
  async upload(@Req() req: Request, @Query() q: any) {
    return this.store(req, q, '', String(q.kind ?? 'image'), String(q.name ?? ''));
  }

  private async store(req: Request, b: any, body: string, kind?: string, name?: string) {
    const g = b?.group ? await this.group(req, b.group) : null;
    const p = g ? null : await this.pair(req, b?.to);
    const me = g ? g.me : p!.me;
    this.auth.limit((kind ? 'upload:' : 'msg:') + me.id, kind ? 100 : 600);
    if (g && kind === 'once') fail(400, 'طلب غير صالح');
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(b.clientId)) fail(400, 'clientId غير صالح');

    let conv = g?.id;
    if (p) {
      const { other, key } = p;
      if (!(await this.friends(me.id, other.id))) fail(403, 'أضفه صديقاً أولاً');
      conv = (await this.db.query(
        'INSERT INTO conversations(pair) VALUES($1) ON CONFLICT (pair) DO UPDATE SET pair = $1 RETURNING id', [key])).rows[0].id;
      await this.db.query(
        'INSERT INTO conversation_members(conversation_id, user_id) VALUES($1, $2), ($1, $3) ON CONFLICT DO NOTHING', [conv, me.id, other.id]);
    }
    const ids = g ? (await this.members(g.id)).map((m) => m.id) : [me.id, p!.other.id];
    const up = kind ? await saveMedia(this.db, me.id, req, kind, name) : null;
    const media = up?.id ?? null;
    // نفس clientId لا يُنشئ رسالة ثانية عند إعادة الإرسال
    const added = await this.db.query(
      `INSERT INTO messages(conversation_id, sender_id, client_id, body, media, kind, name) VALUES($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (sender_id, client_id) DO NOTHING RETURNING seq::int`,
      [conv, me.id, b.clientId, body, media, kind ?? null, up?.name ?? null]);
    if (!added.rows[0]) await removeFile(this.db, media);
    if (added.rows[0]) {
      await this.hub.push(ids, {
        seq: added.rows[0].seq, clientId: b.clientId, sender: me.username, to: p?.other.username, group: g?.id, body, media, kind, name: up?.name, at: new Date(),
      });
    }
    return { status: 'SENT' };
  }
}
