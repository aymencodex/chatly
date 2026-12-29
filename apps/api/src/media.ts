import { Controller, Get, HttpCode, HttpException, Inject, Param, Post, Req, Res } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Request, Response } from 'express';
import { AuthController, Db, DB } from './auth';

export const removeFile = async (db: Db, id?: string | null) => {
  if (id) await db.query('DELETE FROM files WHERE id = $1', [id]);
};

const bad = (msg: string, status = 415) => {
  throw new HttpException(msg, status);
};

// يفحص النوع في الخادم ولا يثق بما يقوله المتصفح
export async function saveMedia(db: Db, owner: string, req: Request, kind: string, name = '') {
  const parts: Buffer[] = [];
  let size = 0;
  const limit = kind === 'video' ? 25 * 1024 * 1024 : 10 * 1024 * 1024;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) bad(kind === 'video' ? 'الفيديو أكبر من 25MB' : 'الملف أكبر من 10MB', 413);
    parts.push(chunk);
  }
  const data = Buffer.concat(parts);
  const hex = data.subarray(0, 12).toString('hex');
  if (kind === 'file') {
    name = name.replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(-100);
    if (!/\.(pdf|docx|xlsx|pptx|txt|csv|zip)$/i.test(name)) bad('ملف غير مدعوم');
  } else if (kind === 'voice') {
    if (hex.startsWith('1a45dfa3')) name = 'voice.webm';
    else if (hex.startsWith('4f676753')) name = 'voice.ogg';
    else if (hex.slice(8, 16) === '66747970') name = 'voice.m4a';
    else bad('ملف غير مدعوم');
  } else if (kind === 'video') {
    if (hex.startsWith('1a45dfa3')) name = 'video.webm';
    else if (hex.slice(8, 16) === '66747970') name = 'video.mp4';
    else bad('ملف غير مدعوم');
  } else if ((kind === 'image' || kind === 'once') && hex.startsWith('ffd8ff')) name = 'chatly.jpg';
  else bad('ملف غير مدعوم');
  const id = randomUUID();
  const used = await db.query('SELECT COALESCE(SUM(length(data)), 0)::bigint AS n FROM files WHERE owner = $1', [owner]);
  if (Number(used.rows[0].n) + data.length > 200 * 1024 * 1024) bad('امتلأت مساحتك (200MB)', 413);
  await db.query('INSERT INTO files VALUES($1, $2, $3)', [id, owner, data]);
  return { id, name: name, size: data.length };
}

async function send(db: Db, req: Request, res: Response, id?: string, type = 'image/jpeg') {
  const row = id ? (await db.query('SELECT data FROM files WHERE id = $1', [id])).rows[0] : null;
  if (!row) throw new HttpException('غير موجود', 404);
  const data = Buffer.from(row.data);
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Content-Type': type, 'Accept-Ranges': 'bytes' });
  if (!res.get('Cache-Control')) res.set('Cache-Control', 'private, no-cache');
  // Safari يحتاج أجزاء الملف لتشغيل الصوت
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  const from = range ? Number(range[1]) : 0;
  const to = range?.[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
  if (range && from <= to) res.status(206).set('Content-Range', `bytes ${from}-${to}/${data.length}`);
  res.end(range && from <= to ? data.subarray(from, to + 1) : data);
}

@Controller('media')
export class MediaController {
  constructor(@Inject(DB) private db: Db, @Inject(AuthController) private auth: AuthController) {}

  @Post('avatar')
  @HttpCode(200)
  async set(@Req() req: Request) {
    const me = await this.auth.user(req);
    this.auth.limit('avatar:' + me.id, 20);
    const { id } = await saveMedia(this.db, me.id, req, 'image');
    await this.db.query('UPDATE users SET avatar = $1 WHERE id = $2', [id, me.id]);
    await removeFile(this.db, me.avatar);
    return {};
  }

  @Post('avatar/delete')
  @HttpCode(200)
  async unset(@Req() req: Request) {
    const me = await this.auth.user(req);
    await this.db.query('UPDATE users SET avatar = NULL WHERE id = $1', [me.id]);
    await removeFile(this.db, me.avatar);
    return {};
  }

  @Get('avatar/:username')
  async avatar(@Req() req: Request, @Param('username') name: string, @Res() res: Response) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT u.id, u.avatar, COALESCE(s.data->'privacy'->>'profilePhoto', 'everyone') AS photo
       FROM users u LEFT JOIN user_settings s ON s.user_id = u.id WHERE u.username = $1 AND NOT EXISTS
       (SELECT 1 FROM blocks k WHERE (k.a = u.id AND k.b = $2) OR (k.b = u.id AND k.a = $2))`, [name, me.id]);
    const r = rows[0];
    let allowed = true;
    if (r && r.id !== me.id) {
      if (r.photo === 'nobody') allowed = false;
      else if (r.photo === 'friends') {
        const f = await this.db.query(
          'SELECT 1 FROM friendships WHERE accepted AND ((a = $1 AND b = $2) OR (a = $2 AND b = $1))', [me.id, r.id]);
        allowed = !!f.rows[0];
      }
    }
    await send(this.db, req, res, allowed ? r?.avatar : null);
  }

  // صورة المجموعة: المشرف فقط يغيّرها، والأعضاء فقط يرونها
  @Post('group/:id/avatar')
  @HttpCode(200)
  async setGroup(@Req() req: Request, @Param('id') id: string) {
    const me = await this.auth.user(req);
    this.auth.limit('gavatar:' + me.id, 30);
    const { rows } = await this.db.query(
      `SELECT c.avatar FROM conversations c JOIN conversation_members m ON m.conversation_id = c.id
       WHERE c.id::text = $1 AND m.user_id = $2 AND m.admin AND c.title IS NOT NULL`, [id, me.id]);
    if (!rows[0]) throw new HttpException('للمشرف فقط', 403);
    const { id: fileId } = await saveMedia(this.db, me.id, req, 'image');
    await this.db.query('UPDATE conversations SET avatar = $1 WHERE id::text = $2', [fileId, id]);
    await removeFile(this.db, rows[0].avatar);
    return {};
  }

  @Get('group/:id/avatar')
  async groupAvatar(@Req() req: Request, @Param('id') id: string, @Res() res: Response) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT c.avatar FROM conversations c JOIN conversation_members m ON m.conversation_id = c.id
       WHERE c.id::text = $1 AND m.user_id = $2 AND c.title IS NOT NULL`, [id, me.id]);
    if (!rows[0]?.avatar) throw new HttpException('غير موجود', 404);
    res.set('Cache-Control', 'private, max-age=300');
    await send(this.db, req, res, rows[0].avatar);
  }

  // صورة الحالة: لصاحبها أو لأصدقائه المسموح لهم فقط وخلال 24 ساعة
  @Get('status/:id')
  async statusMedia(@Req() req: Request, @Param('id') id: string, @Res() res: Response) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT s.media, s.kind FROM statuses s WHERE s.id::text = $1 AND s.expires_at > now() AND (
         s.user_id = $2 OR (
           EXISTS (SELECT 1 FROM friendships f WHERE f.accepted AND ((f.a = s.user_id AND f.b = $2) OR (f.b = s.user_id AND f.a = $2)))
           AND (s.audience = 'friends'
                OR (s.audience = 'close' AND EXISTS (SELECT 1 FROM close_friends cf WHERE cf.user_id = s.user_id AND cf.friend_id = $2))
                OR (s.audience = 'selected' AND EXISTS (SELECT 1 FROM status_audience sa WHERE sa.status_id = s.id AND sa.user_id = $2)))
           AND NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.a = $2 AND k.b = s.user_id) OR (k.b = $2 AND k.a = s.user_id))
         )
       )`, [id, me.id]);
    const r = rows[0];
    if (!r) return send(this.db, req, res);
    let type = 'image/jpeg';
    if (r.kind === 'video') {
      const h = await this.db.query('SELECT substring(f.data from 1 for 12) AS head FROM files f WHERE f.id = $1', [r.media]);
      const hex = h.rows[0]?.head ? Buffer.from(h.rows[0].head).toString('hex') : '';
      type = hex.startsWith('1a45dfa3') ? 'video/webm' : 'video/mp4';
    }
    await send(this.db, req, res, r.media, type);
  }

  // Vault media: private to its owner only
  @Get('vault/:id')
  async vaultMedia(@Req() req: Request, @Param('id') id: string, @Res() res: Response) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT v.kind, v.name, v.media FROM vault_items v JOIN files f ON f.id::text = v.media
       WHERE v.user_id = $1 AND v.id::text = $2`, [me.id, id]);
    const r = rows[0];
    if (!r) throw new HttpException('غير موجود', 404);
    const nm = String(r.name || '').toLowerCase();
    let type = 'application/octet-stream';
    if (r.kind === 'image') type = nm.endsWith('.png') ? 'image/png' : 'image/jpeg';
    else if (r.kind === 'voice') type = nm.endsWith('.mp4') ? 'audio/mp4' : nm.endsWith('.ogg') ? 'audio/ogg' : 'audio/webm';
    else if (nm.endsWith('.pdf')) type = 'application/pdf';
    else if (nm.endsWith('.txt') || nm.endsWith('.csv')) type = 'text/plain; charset=utf-8';
    else if (nm.endsWith('.mp4')) type = 'video/mp4';
    else if (nm.endsWith('.webm')) type = 'video/webm';
    res.set('Cache-Control', 'private, max-age=300');
    await send(this.db, req, res, r.media ?? undefined, type);
  }

  // المرفق لا يراه إلا عضو في المحادثة
  @Get('file/:id')
  async get(@Req() req: Request, @Param('id') id: string, @Res() res: Response) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT m.media, m.kind, m.name, m.sender_id, f.data IS NOT NULL AS has_file FROM messages m
       JOIN conversation_members c ON c.conversation_id = m.conversation_id
       LEFT JOIN files f ON f.id::text = m.media
       WHERE m.media = $1 AND c.user_id = $2`, [id, me.id]);
    const r = rows[0];
    if (!r) return send(this.db, req, res);
    if (r.kind === 'once') {
      if (r.sender_id === me.id) bad('للمستلم فقط', 403);
      const first = await this.db.query(
        'UPDATE messages SET opened_at = now() WHERE media = $1 AND opened_at IS NULL RETURNING 1', [id]);
      if (!first.rows[0]) bad('تمت مشاهدتها', 410);
      res.set('Cache-Control', 'no-store');
      delete req.headers.range;
      await send(this.db, req, res, id);
      return removeFile(this.db, id);
    }
    if (r.kind === 'file') res.attachment(r.name);
    const voice = r.name?.endsWith('m4a') ? 'audio/mp4' : r.name?.endsWith('ogg') ? 'audio/ogg' : 'audio/webm';
    const video = r.name?.endsWith('webm') ? 'video/webm' : 'video/mp4';
    await send(this.db, req, res, r.media, r.kind === 'file' ? 'application/octet-stream' : r.kind === 'voice' ? voice
      : r.kind === 'video' ? video : r.kind === 'image' ? 'image/jpeg' : 'image/jpeg');
  }
}
