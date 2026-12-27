import { Body, Controller, Get, HttpCode, HttpException, Inject, Injectable, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { Server } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { AuthController, Db, DB } from './auth';
import { removeFile, saveMedia } from './media';
import { PushService } from './push';

@Injectable()
export class Hub {
  private sockets = new Map<WebSocket, Request>();
  private pendingCalls = new Map<string, { msg: any; until: number }>();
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
          // إعادة تشغيل مكالمة واردة معلّقة بعد إعادة فتح التطبيق/الاتصال
          this.auth.user(req).then((u) => {
            const p = this.pendingCalls.get(u.id);
            if (p && p.until > Date.now() && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(p.msg));
          }).catch(() => {});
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

  rememberCall(userId: string, msg: any) {
    this.pendingCalls.set(userId, { msg, until: Date.now() + 45_000 });
    setTimeout(() => {
      const p = this.pendingCalls.get(userId);
      if (p && p.until <= Date.now()) this.pendingCalls.delete(userId);
    }, 46_000).unref?.();
  }

  clearCall(userId: string) {
    this.pendingCalls.delete(userId);
  }
}

const fail = (status: number, message: string): never => {
  throw new HttpException(message, status);
};
const DEVICE = /^[A-Za-z0-9_-]{8,64}$/;
const KEY = /^B[A-Za-z0-9+/]{86}=$/;

@Controller('chat')
export class ChatController {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(AuthController) private auth: AuthController,
    @Inject(Hub) private hub: Hub,
    @Inject(PushService) private pushSvc: PushService,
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

  private maxBody = (body: string) => (body.startsWith('e2e2:') ? 64000 : body.startsWith('e2e1:') ? 24000 : 4000);

  private async cleanupExpired() {
    await this.db.query('DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at <= now()').catch(() => {});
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
    this.auth.limit('signal:' + me.id, 2000);
    if (JSON.stringify(b.data ?? null).length > 30_000) fail(413, 'طلب غير صالح');
    if (!(await this.friends(me.id, other.id))) fail(403, 'أضفه صديقاً أولاً');
    const data: any = b?.data && typeof b.data === 'object' ? { ...b.data } : {};
    const kind = String(data.kind ?? '');
    if (!kind) fail(400, 'طلب غير صالح');
    let callId: number | null = Number.isInteger(data.callId) ? data.callId : null;

    if (kind === 'offer') {
      const online = await this.hub.online(other.id);
      const r = await this.db.query(
        `INSERT INTO calls(caller, callee, video, status) VALUES($1, $2, $3, $4) RETURNING id::int`,
        [me.id, other.id, !!data.video, online ? 'ringing' : 'missed']);
      callId = r.rows[0].id;
      data.callId = callId;
      const msg = { type: 'call', from: me.username, name: me.display_name, data };
      this.hub.rememberCall(other.id, msg);
      await this.hub.push([other.id], msg);
      if (!online) {
        await this.note(other.id, me.id, 'missed');
        await this.hub.push([other.id], { type: 'call-missed', from: me.username, name: me.display_name, video: !!data.video, callId });
        void this.pushTo([other.id], {
          type: 'call', title: 'Chatly', body: 'مكالمة فائتة من ' + (me.display_name || me.username),
          tag: 'call', from: me.username, name: me.display_name, video: !!data.video, callId,
        });
      }
      return { online, callId };
    }

    if (!callId) {
      const r = await this.db.query(
        `SELECT id::int FROM calls WHERE ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1))
           AND created_at > now() - interval '2 minutes' ORDER BY id DESC LIMIT 1`, [me.id, other.id]);
      callId = r.rows[0]?.id ?? null;
    }
    if (callId) data.callId = callId;

    if (kind === 'answer') {
      if (callId) await this.db.query(`UPDATE calls SET status = 'accepted', answered_at = now() WHERE id = $1 AND answered_at IS NULL`, [callId]);
      this.hub.clearCall(other.id);
      await this.hub.push([other.id], { type: 'call', from: me.username, name: me.display_name, data });
      return { online: true, callId };
    }

    if (kind === 'end') {
      this.hub.clearCall(other.id);
      this.hub.clearCall(me.id);
      await this.hub.push([other.id], { type: 'call', from: me.username, name: me.display_name, data });
      const missed = !!data.missed;
      let firstMiss = false;
      if (callId) {
        const r = await this.db.query(
          `UPDATE calls SET status = CASE WHEN answered_at IS NOT NULL THEN 'accepted' ELSE 'missed' END,
             ended_at = now(), duration = GREATEST(0, EXTRACT(EPOCH FROM (now() - COALESCE(answered_at, created_at)))::int)
           WHERE id = $1 AND answered_at IS NULL AND status <> 'missed' RETURNING 1`, [callId]);
        firstMiss = !!r.rows[0];
        await this.db.query(`UPDATE calls SET ended_at = now(), duration = GREATEST(0, EXTRACT(EPOCH FROM (now() - COALESCE(answered_at, created_at)))::int) WHERE id = $1`, [callId]);
      }
      if (missed && firstMiss) {
        await this.note(other.id, me.id, 'missed');
        await this.hub.push([other.id], { type: 'call-missed', from: me.username, name: me.display_name, video: !!data.video, callId });
        void this.pushTo([other.id], {
          type: 'call-missed', title: 'Chatly', body: 'مكالمة فائتة من ' + (me.display_name || me.username),
          tag: 'call', from: me.username, name: me.display_name, callId,
        });
      }
      return { online: await this.hub.online(other.id), callId };
    }

    await this.hub.push([other.id], { type: 'call', from: me.username, name: me.display_name, data });
    return { online: await this.hub.online(other.id), callId };
  }

  @Get('calls')
  async callLog(@Req() req: Request) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT c.id::int, c.video, c.status, c.created_at AS at, c.duration, (c.caller = $1) AS outgoing,
              u.username, u.display_name AS name
       FROM calls c JOIN users u ON u.id = CASE WHEN c.caller = $1 THEN c.callee ELSE c.caller END
       WHERE c.caller = $1 OR c.callee = $1 ORDER BY c.id DESC LIMIT 50`, [me.id]);
    return rows;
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

  // ---------- المساعد والذكاء الاصطناعي ----------
  private async ai(messages: { role: string; content: string }[], system: string, maxTokens = 800) {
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
          max_tokens: maxTokens,
          messages: [{ role: 'system', content: system }, ...messages],
        }),
      });
      status = r.status;
      const reply = ((await r.json()) as any)?.choices?.[0]?.message?.content;
      if (!r.ok || !reply) throw 0;
      return String(reply).trim();
    } catch {
      if (status === 429) return fail(429, 'انتهت الحصة المجانية مؤقتاً');
      console.error('AI request failed, status', status);
      return fail(503, 'المساعد غير متاح. تحقق من المفتاح');
    }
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
    const reply = await this.ai(messages, 'You are the Chatly assistant. Be helpful and brief. Reply in the language of the user. Say when you are unsure.');
    return { reply };
  }

  @Post('translate')
  @HttpCode(200)
  async translate(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('ai:' + me.id, 120);
    const text = String(b?.text ?? '').trim().slice(0, 4000);
    if (!text) fail(400, 'طلب غير صالح');
    const to = String(b?.to ?? 'ar').slice(0, 20);
    const out = await this.ai([{ role: 'user', content: text }],
      `Translate the user's message to ${to}. Return only the translation, keeping tone and formatting.`, 1200);
    return { text: out };
  }

  @Post('smart')
  @HttpCode(200)
  async smart(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('ai:' + me.id, 120);
    const text = String(b?.last ?? '').trim().slice(0, 1500);
    if (!text) fail(400, 'طلب غير صالح');
    const out = await this.ai([{ role: 'user', content: text }],
      'Suggest 3 short, natural replies to the last message. Reply in the same language as the message. Output only a JSON array of 3 strings, nothing else.', 250);
    let list: string[] = [];
    try {
      const parsed = JSON.parse(out.replace(/^```(?:json)?|```$/g, '').trim());
      if (Array.isArray(parsed)) list = parsed.map(String);
    } catch { list = out.split('\n').map((x) => x.replace(/^\s*[-*\d.)]+\s*/, '').trim()); }
    list = list.filter(Boolean).slice(0, 3);
    if (!list.length) fail(503, 'المساعد غير متاح. تحقق من المفتاح');
    return { replies: list };
  }

  @Post('summary')
  @HttpCode(200)
  async summary(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('ai:' + me.id, 120);
    const lines = (Array.isArray(b?.lines) ? b.lines : []).slice(-300)
      .map((x: any) => String(x ?? '').slice(0, 300)).filter(Boolean);
    if (!lines.length) fail(400, 'طلب غير صالح');
    const out = await this.ai([{ role: 'user', content: lines.join('\n') }],
      'Summarize this group conversation in the language most used. Give 5-8 concise bullet points covering decisions, questions and action items. Do not invent facts.', 700);
    return { summary: out };
  }

  @Post('transcribe')
  @HttpCode(200)
  async transcribe(@Req() req: Request) {
    const me = await this.auth.user(req);
    this.auth.limit('tr:' + me.id, 40);
    const parts: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 10 * 1024 * 1024) fail(413, 'الملف أكبر من 10MB');
      parts.push(chunk);
    }
    const data = Buffer.concat(parts);
    const hex = data.subarray(0, 12).toString('hex');
    const mime = hex.startsWith('1a45dfa3') ? 'audio/webm' : hex.startsWith('4f676753') ? 'audio/ogg' : hex.slice(8, 16) === '66747970' ? 'audio/mp4' : '';
    if (!mime) fail(415, 'ملف غير مدعوم');
    const key = process.env.GEMINI_API_KEY;
    if (!key) fail(503, 'المساعد غير متاح. تحقق من المفتاح');
    let status = 503;
    try {
      const model = process.env.TRANSCRIBE_MODEL ?? 'gemini-2.5-flash';
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(String(key))}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({
          contents: [{ parts: [
            { inline_data: { mime_type: mime, data: data.toString('base64') } },
            { text: 'Transcribe this audio message verbatim. Return only the transcript in its original language, with no extra commentary.' },
          ] }],
        }),
      });
      status = r.status;
      const j: any = await r.json();
      const text = (j?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('').trim();
      if (!r.ok || !text) throw 0;
      return { text };
    } catch {
      if (status === 429) return fail(429, 'انتهت الحصة المجانية مؤقتاً');
      return fail(503, 'تعذر تفريغ الصوت الآن');
    }
  }

  // ---------- مفاتيح التشفير متعدد الأجهزة ----------
  // المفاتيح العامة فقط؛ المفتاح الخاص لا يغادر جهاز صاحبه
  @Post('key')
  @HttpCode(200)
  async setKey(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    if (typeof b?.key === 'string') {
      if (!KEY.test(b.key)) fail(400, 'طلب غير صالح');
      if (typeof b?.deviceId === 'string' && DEVICE.test(b.deviceId)) {
        await this.db.query(
          `INSERT INTO device_keys(user_id, device_id, key) VALUES($1, $2, $3)
           ON CONFLICT (user_id, device_id) DO UPDATE SET key = $3, updated_at = now()`,
          [me.id, b.deviceId, b.key]);
      }
      await this.db.query('INSERT INTO public_keys VALUES($1, $2) ON CONFLICT (user_id) DO UPDATE SET key = $2', [me.id, b.key]);
      return { key: b.key };
    }
    const { rows } = await this.db.query('SELECT key FROM public_keys WHERE user_id = $1', [me.id]);
    return { key: rows[0]?.key ?? null };
  }

  @Get('key')
  async getKey(@Req() req: Request, @Query('with') username: string) {
    const { other } = await this.pair(req, username);
    const { rows } = await this.db.query('SELECT key FROM public_keys WHERE user_id = $1', [other.id]);
    return { key: rows[0]?.key ?? null };
  }

  private async deviceList(ids: string[]) {
    if (!ids.length) return [];
    const ph = ids.map((_, i) => '$' + (i + 1)).join(',');
    const { rows } = await this.db.query(
      `SELECT d.device_id AS id, d.key, d.user_id, u.username AS "user"
       FROM device_keys d JOIN users u ON u.id = d.user_id WHERE d.user_id IN (${ph})
       ORDER BY d.updated_at DESC`, ids);
    return rows.map((r) => ({ id: String(r.id), key: String(r.key), user: String(r.user) }));
  }

  // أجهزة الطرف الآخر + أجهزتي (للمحادثات الفردية)، أو أجهزة كل أعضاء المجموعة
  @Get('keys')
  async keys(@Req() req: Request, @Query('with') username?: string, @Query('group') gid?: string) {
    const me = await this.auth.user(req);
    if (gid) {
      const g = await this.group(req, gid);
      const ms = await this.members(g.id);
      return { devices: await this.deviceList(ms.map((m) => m.id)) };
    }
    const { other } = await this.pair(req, username);
    const own = await this.deviceList([me.id]);
    const theirs = await this.deviceList([other.id]);
    const legacy = (await this.db.query('SELECT key FROM public_keys WHERE user_id = $1', [other.id])).rows[0]?.key ?? null;
    return { devices: [...own, ...theirs], legacy: theirs.length ? null : legacy };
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

  // تعديل رسالة (للمرسل فقط)
  @Post('edit')
  @HttpCode(200)
  async edit(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const body = typeof b?.body === 'string' ? b.body.trim() : '';
    if (!body || body.length > this.maxBody(body)) fail(400, 'الرسالة فارغة أو طويلة جداً');
    const { rows } = await this.db.query(
      `UPDATE messages SET body = $3, edited_at = now() WHERE sender_id = $1 AND client_id::text = $2 RETURNING seq::int, conversation_id, client_id AS "clientId"`,
      [me.id, String(b?.clientId ?? ''), body]);
    const r = rows[0];
    if (!r) fail(404, 'الرسالة غير موجودة');
    const ms = await this.db.query('SELECT user_id FROM conversation_members WHERE conversation_id = $1', [r.conversation_id]);
    await this.hub.push(ms.rows.map((x) => x.user_id), { type: 'edit', seq: r.seq, clientId: r.clientId, body, editedAt: new Date(), sender: me.username });
    return { seq: r.seq, editedAt: new Date() };
  }

  private async memberIds(conv: string) {
    return (await this.db.query('SELECT user_id FROM conversation_members WHERE conversation_id = $1', [conv])).rows.map((r) => r.user_id as string);
  }

  private async reactionList(seq: number) {
    const { rows } = await this.db.query(
      `SELECT r.emoji, u.username FROM reactions r JOIN users u ON u.id = r.user_id WHERE r.message_seq = $1 ORDER BY r.created_at`, [seq]);
    const out: { emoji: string; users: string[] }[] = [];
    for (const r of rows) {
      let e = out.find((x) => x.emoji === r.emoji);
      if (!e) out.push((e = { emoji: r.emoji, users: [] }));
      e.users.push(r.username);
    }
    return out;
  }

  // تفاعلات الرسائل (إضافة/إزالة)
  @Post('react')
  @HttpCode(200)
  async react(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const emoji = String(b?.emoji ?? '');
    if (!emoji || emoji.length > 16 || /[\u0000-\u001f]/.test(emoji)) fail(400, 'طلب غير صالح');
    const seq = Number(b?.seq);
    if (!Number.isInteger(seq)) fail(400, 'طلب غير صالح');
    const { rows } = await this.db.query(
      `SELECT m.seq, m.conversation_id FROM messages m JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1
       WHERE m.seq = $2 AND (m.expires_at IS NULL OR m.expires_at > now())`, [me.id, seq]);
    const r = rows[0];
    if (!r) fail(404, 'الرسالة غير موجودة');
    const had = await this.db.query('SELECT 1 FROM reactions WHERE message_seq = $1 AND user_id = $2 AND emoji = $3', [seq, me.id, emoji]);
    if (had.rows[0]) await this.db.query('DELETE FROM reactions WHERE message_seq = $1 AND user_id = $2 AND emoji = $3', [seq, me.id, emoji]);
    else await this.db.query('INSERT INTO reactions(message_seq, user_id, emoji) VALUES($1, $2, $3) ON CONFLICT DO NOTHING', [seq, me.id, emoji]);
    const reactions = await this.reactionList(seq);
    await this.hub.push(await this.memberIds(r.conversation_id), { type: 'reaction', seq, reactions });
    return { reactions };
  }

  // تثبيت رسالة في المحادثة
  @Post('pin')
  @HttpCode(200)
  async pin(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const seq = Number(b?.seq);
    if (!Number.isInteger(seq)) fail(400, 'طلب غير صالح');
    const { rows } = await this.db.query(
      `SELECT m.seq, m.conversation_id, m.pinned_at FROM messages m JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1
       WHERE m.seq = $2 AND (m.expires_at IS NULL OR m.expires_at > now())`, [me.id, seq]);
    const r = rows[0];
    if (!r) fail(404, 'الرسالة غير موجودة');
    const pinned = b?.pinned !== false;
    if (pinned && !r.pinned_at) {
      const n = await this.db.query('SELECT count(*)::int AS n FROM messages WHERE conversation_id = $1 AND pinned_at IS NOT NULL', [r.conversation_id]);
      if (n.rows[0].n >= 20) fail(400, 'الحد الأقصى 20 رسالة مثبتة');
      await this.db.query('UPDATE messages SET pinned_at = now(), pinned_by = $2 WHERE seq = $1', [seq, me.id]);
    } else if (!pinned && r.pinned_at) {
      await this.db.query('UPDATE messages SET pinned_at = NULL, pinned_by = NULL WHERE seq = $1', [seq]);
    }
    await this.hub.push(await this.memberIds(r.conversation_id), { type: 'pin', seq, pinned });
    return { pinned };
  }

  @Get('list')
  async list(@Req() req: Request) {
    await this.cleanupExpired();
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT u.username, u.display_name AS name, m.body, m.kind, m.created_at AS at,
         (SELECT count(*)::int FROM messages x WHERE x.conversation_id = a.conversation_id AND x.sender_id <> $1 AND x.read_at IS NULL
            AND (x.expires_at IS NULL OR x.expires_at > now())) AS unread
       FROM conversation_members a
       JOIN conversation_members b ON b.conversation_id = a.conversation_id AND b.user_id <> a.user_id
       JOIN users u ON u.id = b.user_id
       JOIN messages m ON m.seq = (SELECT max(seq) FROM messages WHERE conversation_id = a.conversation_id AND (expires_at IS NULL OR expires_at > now()))
       WHERE a.user_id = $1 AND a.conversation_id IN (SELECT id FROM conversations WHERE title IS NULL) ORDER BY m.seq DESC`,
      [me.id],
    );
    return rows;
  }

  private async group(req: Request, id: unknown) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT c.id, c.invite_token AS invite, c.avatar, c.ttl_seconds AS ttl, m.admin FROM conversations c JOIN conversation_members m ON m.conversation_id = c.id
       WHERE c.id::text = $1 AND m.user_id = $2 AND c.title IS NOT NULL`, [String(id), me.id]);
    if (!rows[0]) fail(404, 'المجموعة غير موجودة');
    const r = rows[0];
    return { me, id: r.id as string, admin: r.admin as boolean, invite: r.invite as string | null, avatar: r.avatar as string | null, ttl: Number(r.ttl) || 0 };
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
    await this.cleanupExpired();
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT c.id, c.title AS name, c.avatar IS NOT NULL AS avatar, x.body, x.kind, x.created_at AS at,
        (SELECT count(*)::int FROM messages n WHERE n.conversation_id = c.id AND n.seq > a.read_seq AND n.sender_id <> $1
           AND (n.expires_at IS NULL OR n.expires_at > now())) AS unread
       FROM conversation_members a JOIN conversations c ON c.id = a.conversation_id AND c.title IS NOT NULL
       LEFT JOIN messages x ON x.seq = (SELECT max(seq) FROM messages WHERE conversation_id = c.id AND (expires_at IS NULL OR expires_at > now()))
       WHERE a.user_id = $1`, [me.id]);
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
    const token = randomBytes(18).toString('base64url');
    const id = (await this.db.query(`INSERT INTO conversations(pair, title, invite_token) VALUES('g:' || gen_random_uuid(), $1, $2) RETURNING id`, [title, token])).rows[0].id;
    await this.db.query('INSERT INTO conversation_members(conversation_id, user_id, admin) VALUES($1, $2, true)', [id, me.id]);
    for (const n of names) await this.addMember(me.id, id, n);
    await this.changed((await this.members(id)).map((m) => m.id));
    return { id };
  }

  @Get('group')
  async info(@Req() req: Request, @Query('id') gid: string) {
    const g = await this.group(req, gid);
    return {
      admin: g.admin, ttl: g.ttl, avatar: !!g.avatar, invite: g.admin ? g.invite : null,
      members: (await this.members(g.id)).map(({ id: _, ...m }) => m),
    };
  }

  @Post('group')
  @HttpCode(200)
  async manage(@Req() req: Request, @Body() b: any) {
    const g = await this.group(req, b?.group);
    const { me, id, admin } = g;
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

  // ---------- روابط دعوة المجموعات ----------
  @Post('group/invite')
  @HttpCode(200)
  async invite(@Req() req: Request, @Body() b: any) {
    const g = await this.group(req, b?.group);
    if (!g.admin) fail(403, 'للمشرف فقط');
    let token = g.invite;
    if (!token || b?.rotate) {
      token = randomBytes(18).toString('base64url');
      await this.db.query('UPDATE conversations SET invite_token = $1 WHERE id = $2', [token, g.id]);
    }
    return { token, url: '/join/' + token };
  }

  @Get('invite')
  async inviteInfo(@Req() req: Request, @Query('token') token: string) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT c.id, c.title AS name, c.avatar IS NOT NULL AS avatar,
         (SELECT count(*)::int FROM conversation_members x WHERE x.conversation_id = c.id) AS members,
         EXISTS(SELECT 1 FROM conversation_members x WHERE x.conversation_id = c.id AND x.user_id = $2) AS joined
       FROM conversations c WHERE c.invite_token = $1 AND c.title IS NOT NULL`, [String(token ?? ''), me.id]);
    if (!rows[0]) fail(404, 'رابط الدعوة غير صالح');
    return rows[0];
  }

  @Post('join')
  @HttpCode(200)
  async join(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query("SELECT id, title FROM conversations WHERE invite_token = $1 AND title IS NOT NULL", [String(b?.token ?? '')]);
    const g = rows[0];
    if (!g) fail(404, 'رابط الدعوة غير صالح');
    const added = await this.db.query(
      'INSERT INTO conversation_members(conversation_id, user_id) VALUES($1, $2) ON CONFLICT DO NOTHING RETURNING 1', [g.id, me.id]);
    const admins = await this.db.query('SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND admin AND user_id <> $2', [g.id, me.id]);
    if (added.rows[0]) for (const a of admins.rows) await this.note(a.user_id, me.id, 'group');
    await this.changed((await this.members(g.id)).map((m) => m.id));
    return { id: g.id, title: g.title };
  }

  // ---------- إعدادات المحادثة: كتم/تثبيت/أرشفة ----------
  @Get('prefs')
  async getPrefs(@Req() req: Request) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query('SELECT conv, muted, pinned, archived FROM chat_prefs WHERE user_id = $1', [me.id]);
    return rows;
  }

  @Post('prefs')
  @HttpCode(200)
  async setPrefs(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const conv = String(b?.conv ?? '').slice(0, 80);
    if (!conv) fail(400, 'طلب غير صالح');
    const cur = (await this.db.query('SELECT * FROM chat_prefs WHERE user_id = $1 AND conv = $2', [me.id, conv])).rows[0] || { muted: false, pinned: false, archived: false };
    const pick = (k: string) => (typeof b?.[k] === 'boolean' ? b[k] : cur[k]);
    const row = { muted: pick('muted'), pinned: pick('pinned'), archived: pick('archived') };
    await this.db.query(
      `INSERT INTO chat_prefs(user_id, conv, muted, pinned, archived) VALUES($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, conv) DO UPDATE SET muted = $3, pinned = $4, archived = $5, updated_at = now()`,
      [me.id, conv, row.muted, row.pinned, row.archived]);
    await this.hub.push([me.id], { type: 'prefs' });
    return { conv, ...row };
  }

  // ---------- الرسائل المختفية ----------
  private async ensureDirect(me: any, other: any, key: string) {
    const conv = (await this.db.query(
      'INSERT INTO conversations(pair) VALUES($1) ON CONFLICT (pair) DO UPDATE SET pair = $1 RETURNING id, ttl_seconds', [key])).rows[0];
    await this.db.query(
      'INSERT INTO conversation_members(conversation_id, user_id) VALUES($1, $2), ($1, $3) ON CONFLICT DO NOTHING', [conv.id, me.id, other.id]);
    return conv;
  }

  @Get('ttl')
  async getTtl(@Req() req: Request, @Query('with') w?: string, @Query('group') gid?: string) {
    if (gid) return { seconds: (await this.group(req, gid)).ttl };
    const { key } = await this.pair(req, w);
    const r = await this.db.query('SELECT ttl_seconds FROM conversations WHERE pair = $1', [key]);
    return { seconds: r.rows[0]?.ttl_seconds ?? 0 };
  }

  @Post('ttl')
  @HttpCode(200)
  async setTtl(@Req() req: Request, @Body() b: any) {
    const sec = Number(b?.seconds);
    if (![0, 300, 3600, 86400, 604800].includes(sec)) fail(400, 'طلب غير صالح');
    if (b?.group) {
      const g = await this.group(req, b.group);
      if (!g.admin) fail(403, 'للمشرف فقط');
      await this.db.query('UPDATE conversations SET ttl_seconds = $1 WHERE id = $2', [sec, g.id]);
      await this.hub.push((await this.members(g.id)).map((m) => m.id), { type: 'ttl', group: g.id, seconds: sec });
    } else {
      const { me, other, key } = await this.pair(req, b?.with);
      const conv = await this.ensureDirect(me, other, key);
      await this.db.query('UPDATE conversations SET ttl_seconds = $1 WHERE id = $2', [sec, conv.id]);
      await this.hub.push([me.id, other.id], { type: 'ttl', with: me.username, seconds: sec });
    }
    return { seconds: sec };
  }

  private async decorate(rows: any[]) {
    if (!rows.length) return rows;
    const seqs = rows.map((r) => r.seq);
    const ph = seqs.map((_, i) => '$' + (i + 1)).join(',');
    const rx = await this.db.query(
      `SELECT r.message_seq AS seq, r.emoji, u.username FROM reactions r JOIN users u ON u.id = r.user_id
       WHERE r.message_seq IN (${ph}) ORDER BY r.created_at`, seqs);
    for (const row of rows) row.reactions = [];
    const bySeq = new Map(rows.map((r) => [r.seq, r]));
    for (const x of rx.rows) {
      const row = bySeq.get(x.seq);
      if (!row) continue;
      let e = row.reactions.find((z: any) => z.emoji === x.emoji);
      if (!e) row.reactions.push((e = { emoji: x.emoji, users: [] }));
      e.users.push(x.username);
    }
    const replySeqs = [...new Set(rows.map((r) => r.replyTo).filter((x) => Number.isInteger(x)))] as number[];
    const replies = new Map<number, any>();
    if (replySeqs.length) {
      const ph2 = replySeqs.map((_, i) => '$' + (i + 1)).join(',');
      const rr = await this.db.query(
        `SELECT m.seq::int, m.client_id AS "clientId", m.body, m.kind, u.username AS sender
         FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.seq IN (${ph2})`, replySeqs);
      for (const x of rr.rows) replies.set(x.seq, x);
    }
    for (const row of rows) row.reply = row.replyTo ? replies.get(row.replyTo) || null : null;
    return rows;
  }

  @Get('messages')
  async messages(@Req() req: Request, @Query('with') username: string, @Query('group') gid?: string) {
    await this.cleanupExpired();
    const key = gid
      ? (await this.db.query('SELECT pair FROM conversations WHERE id = $1', [(await this.group(req, gid)).id])).rows[0].pair
      : (await this.pair(req, username)).key;
    const { rows } = await this.db.query(
      `SELECT m.seq::int, m.client_id AS "clientId", u.username AS sender, m.body, m.media, m.kind, m.name,
         m.opened_at IS NOT NULL AS opened, m.created_at AS at, m.read_at IS NOT NULL AS read,
         m.reply_to::int AS "replyTo", m.edited_at AS "editedAt", m.pinned_at IS NOT NULL AS pinned
       FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN users u ON u.id = m.sender_id
       WHERE c.pair = $1 AND (m.expires_at IS NULL OR m.expires_at > now()) ORDER BY m.seq DESC LIMIT 50`,
      [key],
    );
    return (await this.decorate(rows)).reverse();
  }

  @Post('send')
  @HttpCode(200)
  async send(@Req() req: Request, @Body() b: any) {
    const body = typeof b?.body === 'string' ? b.body.trim() : '';
    if (!body || body.length > this.maxBody(body)) fail(400, 'الرسالة فارغة أو طويلة جداً');
    return this.store(req, b, body, undefined, undefined, b?.sticker === true);
  }

  @Post('upload')
  @HttpCode(200)
  async upload(@Req() req: Request, @Query() q: any) {
    return this.store(req, q, '', String(q.kind ?? 'image'), String(q.name ?? ''));
  }

  private async store(req: Request, b: any, body: string, kind?: string, name?: string, sticker = false) {
    const g = b?.group ? await this.group(req, b.group) : null;
    const p = g ? null : await this.pair(req, b?.to);
    const me = g ? g.me : p!.me;
    this.auth.limit((kind ? 'upload:' : 'msg:') + me.id, kind ? 100 : 600);
    if (g && kind === 'once') fail(400, 'طلب غير صالح');
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(b.clientId)) fail(400, 'clientId غير صالح');

    let conv = g?.id;
    let ttl = g?.ttl ?? 0;
    if (p) {
      const { other, key } = p;
      if (!(await this.friends(me.id, other.id))) fail(403, 'أضفه صديقاً أولاً');
      const c = await this.ensureDirect(me, other, key);
      conv = c.id;
      ttl = Number(c.ttl_seconds) || 0;
    }
    const ids = g ? (await this.members(g.id)).map((m) => m.id) : [me.id, p!.other.id];
    let replySeq: number | null = null;
    if (Number.isInteger(b?.replyTo)) {
      const target = await this.db.query('SELECT seq FROM messages WHERE seq = $1 AND conversation_id = $2', [b.replyTo, conv]);
      if (!target.rows[0]) fail(400, 'الرسالة المرجعية غير موجودة');
      replySeq = b.replyTo;
    }
    const up = kind ? await saveMedia(this.db, me.id, req, kind, name) : null;
    const media = up?.id ?? null;
    const expires = ttl > 0 ? new Date(Date.now() + ttl * 1000) : null;
    const storedKind = sticker ? 'sticker' : kind ?? null;
    // نفس clientId لا يُنشئ رسالة ثانية عند إعادة الإرسال
    const added = await this.db.query(
      `INSERT INTO messages(conversation_id, sender_id, client_id, body, media, kind, name, reply_to, expires_at)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (sender_id, client_id) DO NOTHING RETURNING seq::int`,
      [conv, me.id, b.clientId, body, media, storedKind, up?.name ?? null, replySeq, expires]);
    if (!added.rows[0]) await removeFile(this.db, media);
    if (added.rows[0]) {
      let reply: any = null;
      if (replySeq) {
        const rr = await this.db.query(
          `SELECT m.seq::int, m.client_id AS "clientId", m.body, m.kind, u.username AS sender
           FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.seq = $1`, [replySeq]);
        reply = rr.rows[0] ?? null;
      }
      const msg = {
        seq: added.rows[0].seq, clientId: b.clientId, sender: me.username, to: p?.other.username, group: g?.id,
        body, media, kind: storedKind, name: up?.name, at: new Date(), reply, replyTo: replySeq, reactions: [],
      };
      await this.hub.push(ids, msg);
      void this.notifyMessage(ids.filter((id) => id !== me.id), msg, me, g, up?.name);
    }
    return { status: 'SENT' };
  }

  private async notifyMessage(userIds: string[], msg: any, me: any, g: any, name?: string) {
    if (!userIds.length) return;
    const preview = msg.kind === 'image' ? '📷 صورة' : msg.kind === 'voice' ? '🎤 رسالة صوتية'
      : msg.kind === 'file' ? '📎 ' + (name || 'ملف') : msg.kind === 'once' ? '👁️ صورة لمرة واحدة'
        : (msg.body || '').startsWith('e2e') ? '🔒 رسالة جديدة' : String(msg.body || '').slice(0, 120);
    const sender = me.display_name || me.username;
    for (const uid of userIds) {
      if (await this.hub.online(uid)) continue;
      await this.pushSvc.send(uid, {
        type: 'message', title: g ? sender + ' · ' + (g.title || 'Chatly') : sender, body: preview,
        tag: g ? 'g:' + g.id : me.username, url: '/app', from: me.username, group: g?.id,
      }).catch(() => {});
    }
  }

  private async pushTo(userIds: string[], payload: any) {
    for (const uid of userIds) await this.pushSvc.send(uid, payload).catch(() => {});
  }

  // ---------- Web Push ----------
  @Get('push/key')
  async pushKey() {
    return { key: (await this.pushSvc.vapid()).pub };
  }

  @Post('push/subscribe')
  @HttpCode(200)
  async pushSubscribe(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    try { await this.pushSvc.subscribe(me.id, b?.subscription ?? b); } catch { fail(400, 'طلب غير صالح'); }
    return { ok: true };
  }

  @Post('push/unsubscribe')
  @HttpCode(200)
  async pushUnsubscribe(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    await this.pushSvc.unsubscribe(me.id, String(b?.endpoint ?? ''));
    return { ok: true };
  }

  @Post('push/test')
  @HttpCode(200)
  async pushTest(@Req() req: Request) {
    const me = await this.auth.user(req);
    const sent = await this.pushSvc.send(me.id, { type: 'test', title: 'Chatly', body: 'إشعار تجريبي — الإشعارات تعمل ✓', url: '/app' });
    return { sent };
  }
}
