import { Body, Controller, Get, HttpCode, HttpException, Inject, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomBytes, randomUUID } from 'crypto';
import { join } from 'path';
import * as argon2 from 'argon2';
import QRCode from 'qrcode';
import { AuthController, Db, DB } from './auth';
import { Hub } from './chat';
import { PushService } from './push';
import { removeFile, saveMedia } from './media';
import { cleanSettings, loadSettings, notifyPolicy } from './settings';
import { attachPolls, pollState } from './polls';
import { hashCode, newRecoveryCodes, newTotpSecret, otpauthUrl, verifyTotp } from './twofa';

const fail = (status: number, message: string): never => {
  throw new HttpException(message, status);
};
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const VAULT_KINDS = ['note', 'image', 'file', 'link', 'voice'];
const FOLDER_RULES = ['custom', 'unread', 'personal', 'groups', 'channels', 'important', 'archived'];
const STATUS_KINDS = ['text', 'image', 'video'];
const AUDIENCES = ['friends', 'close', 'selected'];
const REPORT_REASONS = ['spam', 'abuse', 'fake', 'scam', 'other'];

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const escLike = (s: string) => s.replace(/[%_\\]/g, '\\$&');

@Controller('chat')
export class ExtrasController {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(AuthController) private auth: AuthController,
    @Inject(Hub) private hub: Hub,
    @Inject(PushService) private pushSvc: PushService,
  ) {}

  // ---------- helpers ----------
  private async areFriends(a: string, b: string) {
    const { rows } = await this.db.query(
      'SELECT 1 FROM friendships WHERE accepted AND ((a = $1 AND b = $2) OR (a = $2 AND b = $1))', [a, b]);
    return rows.length > 0;
  }

  private async note(user: string, actor: string, type: string) {
    await this.db.query('INSERT INTO notifications(user_id, actor, type) VALUES($1, $2, $3)', [user, actor, type]);
  }

  private async convMember(conv: string, userId: string) {
    const { rows } = await this.db.query(
      `SELECT c.id, c.title, c.kind, c.is_public AS "isPublic", c.handle, c.description,
              c.join_approval AS "approval", c.invite_token AS invite, c.avatar, c.created_at AS "createdAt",
              m.admin
       FROM conversations c JOIN conversation_members m ON m.conversation_id = c.id AND m.user_id = $2
       WHERE c.id::text = $1 AND c.title IS NOT NULL`, [String(conv ?? ''), userId]);
    if (!rows[0]) fail(404, 'المجموعة غير موجودة');
    return rows[0];
  }

  private async memberIds(conv: string): Promise<string[]> {
    return (await this.db.query('SELECT user_id FROM conversation_members WHERE conversation_id = $1', [conv])).rows.map((r) => r.user_id as string);
  }

  // ---------- synced settings ----------
  @Get('settings')
  async getSettings(@Req() req: Request) {
    const me = await this.auth.user(req);
    return { settings: await loadSettings(this.db, me.id) };
  }

  @Post('settings')
  @HttpCode(200)
  async setSettings(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const cur = await loadSettings(this.db, me.id);
    const patch = b?.settings && typeof b.settings === 'object' ? b.settings
      : b?.patch && typeof b.patch === 'object' ? b.patch : (b ?? {});
    const next = cleanSettings(patch, cur);
    await this.db.query(
      `INSERT INTO user_settings(user_id, data, updated_at) VALUES($1, $2::jsonb, now())
       ON CONFLICT (user_id) DO UPDATE SET data = $2::jsonb, updated_at = now()`, [me.id, JSON.stringify(next)]);
    await this.db.query('UPDATE users SET phone_search = $1 WHERE id = $2', [next.privacy.phoneSearch, me.id]);
    await this.hub.push([me.id], { type: 'settings' });
    return { settings: next };
  }

  // ---------- Chatly ID + directory ----------
  @Get('id')
  async chatlyId(@Req() req: Request) {
    const me = await this.auth.user(req);
    const u = me.username as string;
    return { username: u, name: me.display_name || u, link: '/id/' + u, qr: '/id/' + u + '/qr.svg' };
  }

  @Get('directory')
  async directory(@Req() req: Request, @Query('q') q: string) {
    const me = await this.auth.user(req);
    this.auth.limit('dir:' + me.id, 120);
    const raw = String(q ?? '').trim();
    const term = raw.toLowerCase().replace(/^@/, '');
    if (term.length < 2) return [];
    let phone = '';
    if (/^[+\d][\d\s()-]{5,}$/.test(raw)) {
      phone = raw.replace(/[\s()-]/g, '').replace(/^00/, '+').replace(/^0(?=[567]\d{8}$)/, '+213');
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) phone = '';
    }
    const like = '%' + escLike(raw.replace(/^@/, '')) + '%';
    const { rows } = await this.db.query(
      `SELECT u.username, u.display_name AS name, (u.avatar IS NOT NULL) AS avatar,
         CASE WHEN f.accepted THEN 'friend' WHEN f.a = $1 THEN 'sent' WHEN f.b = $1 THEN 'incoming' ELSE 'none' END AS state
       FROM users u LEFT JOIN friendships f ON (f.a = $1 AND f.b = u.id) OR (f.b = $1 AND f.a = u.id)
       WHERE u.id <> $1 AND u.verified_at IS NOT NULL AND u.username IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.a = $1 AND k.b = u.id) OR (k.b = $1 AND k.a = u.id))
         AND (u.username = $2 OR starts_with(u.username, $2) OR u.display_name ILIKE $3
              OR ($4::text <> '' AND u.phone_search AND u.phone = $4))
       ORDER BY (u.username = $2) DESC, starts_with(u.username, $2) DESC, u.username LIMIT 20`,
      [me.id, term, like, phone]);
    return rows;
  }

  // ---------- Vault (private, per-user storage) ----------
  private async vaultRow(id: string, userId: string) {
    const { rows } = await this.db.query(
      `SELECT v.id::text, v.kind, v.title, v.body, v.media, v.name, v.folder, v.source,
              v.created_at AS at, v.updated_at AS "updatedAt",
              COALESCE((SELECT length(f.data) FROM files f WHERE f.id::text = v.media), 0)::int AS size
       FROM vault_items v WHERE v.id::text = $1 AND v.user_id = $2`, [String(id), userId]);
    return rows[0] ?? null;
  }

  @Get('vault')
  async vaultList(@Req() req: Request, @Query('q') q?: string, @Query('folder') folder?: string, @Query('kind') kind?: string) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT v.id::text, v.kind, v.title, v.body, v.media, v.name, v.folder, v.source,
              v.created_at AS at, v.updated_at AS "updatedAt",
              COALESCE((SELECT length(f.data) FROM files f WHERE f.id::text = v.media), 0)::int AS size
       FROM vault_items v WHERE v.user_id = $1 ORDER BY v.updated_at DESC LIMIT 500`, [me.id]);
    const term = String(q ?? '').trim().toLowerCase();
    const f = typeof folder === 'string' && folder ? folder : '';
    const k = typeof kind === 'string' && kind ? kind : '';
    return rows.filter((r) => {
      if (f && (r.folder || '') !== f) return false;
      if (k && r.kind !== k) return false;
      if (term) {
        const hay = [r.title, r.body, r.name, r.folder].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }

  @Post('vault')
  @HttpCode(200)
  async vaultSave(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('vault:' + me.id, 300);
    const kind = VAULT_KINDS.includes(b?.kind) ? String(b.kind) : 'note';
    const title = str(b?.title, 200);
    const body = typeof b?.body === 'string' ? b.body.slice(0, 20000) : '';
    const folder = str(b?.folder, 60);
    let media: string | null = typeof b?.media === 'string' && b.media ? b.media : null;
    let name: string | null = str(b?.name, 200) || null;
    let source: string | null = null;
    if (b?.source && typeof b.source === 'object') {
      const s = JSON.stringify(b.source);
      if (s.length <= 4000) source = s;
    }
    if (media) {
      const own = await this.db.query('SELECT f.id FROM files f WHERE f.id::text = $1 AND f.owner = $2', [media, me.id]);
      if (!own.rows[0]) fail(400, 'طلب غير صالح');
    } else if (kind === 'image' || kind === 'file' || kind === 'voice') {
      fail(400, 'طلب غير صالح');
    }
    if (kind === 'note' && !title && !body.trim()) fail(400, 'طلب غير صالح');
    if (kind === 'link' && !/^https?:\/\//i.test(body.trim())) fail(400, 'رابط غير صالح');
    const id = typeof b?.id === 'string' && UUID_RE.test(b.id) ? b.id : null;
    let rowId: string;
    if (id) {
      const cur = await this.db.query('SELECT media FROM vault_items WHERE id::text = $1 AND user_id = $2', [id, me.id]);
      if (!cur.rows[0]) fail(404, 'غير موجود');
      if (media === null && VAULT_KINDS.includes(kind) && (kind === 'note' || kind === 'link') && cur.rows[0].media) {
        await removeFile(this.db, cur.rows[0].media);
      }
      await this.db.query(
        `UPDATE vault_items SET kind = $3, title = $4, body = $5, media = $6, name = $7, folder = $8, source = $9::jsonb, updated_at = now()
         WHERE id::text = $1 AND user_id = $2`,
        [id, me.id, kind, title, body, media, name, folder, source]);
      rowId = id;
    } else {
      const r = await this.db.query(
        `INSERT INTO vault_items(user_id, kind, title, body, media, name, folder, source)
         VALUES($1, $2, $3, $4, $5, $6, $7, $8::jsonb) RETURNING id::text`,
        [me.id, kind, title, body, media, name, folder, source]);
      rowId = r.rows[0].id;
    }
    await this.hub.push([me.id], { type: 'vault' });
    return this.vaultRow(rowId, me.id);
  }

  @Post('vault/delete')
  @HttpCode(200)
  async vaultDelete(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query('DELETE FROM vault_items WHERE id::text = $1 AND user_id = $2 RETURNING media', [String(b?.id ?? ''), me.id]);
    if (!rows[0]) fail(404, 'غير موجود');
    await removeFile(this.db, rows[0].media);
    await this.hub.push([me.id], { type: 'vault' });
    return { ok: true };
  }

  @Post('vault/upload')
  @HttpCode(200)
  async vaultUpload(@Req() req: Request, @Query() q: any) {
    const me = await this.auth.user(req);
    this.auth.limit('vupload:' + me.id, 100);
    const kind = q?.kind === 'image' || q?.kind === 'voice' ? q.kind : 'file';
    const folder = str(q?.folder, 60);
    const up = await saveMedia(this.db, me.id, req, kind, String(q?.name ?? ''));
    const title = str(q?.title, 200) || up.name || '';
    const r = await this.db.query(
      `INSERT INTO vault_items(user_id, kind, title, body, media, name, folder, source)
       VALUES($1, $2, $3, '', $4, $5, $6, $7::jsonb) RETURNING id::text`,
      [me.id, kind, title, up.id, up.name, folder, JSON.stringify({ size: up.size })]);
    await this.hub.push([me.id], { type: 'vault' });
    return this.vaultRow(r.rows[0].id, me.id);
  }

  // ---------- Smart Inbox folders ----------
  private folderRow(r: any) {
    return { id: r.id, name: r.name, icon: r.icon, rule: r.rule, convs: Array.isArray(r.convs) ? r.convs : [], position: r.position, createdAt: r.createdAt };
  }

  @Get('folders')
  async folders(@Req() req: Request) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      `SELECT id::text, name, icon, rule, convs, position, created_at AS "createdAt"
       FROM chat_folders WHERE user_id = $1 ORDER BY position, created_at`, [me.id]);
    return rows.map((r) => this.folderRow(r));
  }

  @Post('folders')
  @HttpCode(200)
  async saveFolder(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const name = str(b?.name, 30);
    if (!name) fail(400, 'اكتب اسماً للمجلد');
    const icon = /^[a-z0-9_-]{1,24}$/i.test(String(b?.icon ?? '')) ? String(b.icon) : 'folder';
    const rule = FOLDER_RULES.includes(b?.rule) ? String(b.rule) : 'custom';
    const convs = Array.isArray(b?.convs) ? [...new Set(b.convs.map((x: any) => String(x).slice(0, 120)).filter(Boolean))].slice(0, 200) : [];
    const hasPos = Number.isInteger(b?.position);
    const id = typeof b?.id === 'string' && UUID_RE.test(b.id) ? b.id : null;
    if (id) {
      const cur = await this.db.query('SELECT position FROM chat_folders WHERE id::text = $1 AND user_id = $2', [id, me.id]);
      if (!cur.rows[0]) fail(404, 'غير موجود');
      const position = hasPos ? Math.max(0, Math.min(999, b.position)) : (cur.rows[0].position ?? 0);
      const r = await this.db.query(
        `UPDATE chat_folders SET name = $3, icon = $4, rule = $5, convs = $6::jsonb, position = $7
         WHERE id::text = $1 AND user_id = $2
         RETURNING id::text, name, icon, rule, convs, position, created_at AS "createdAt"`,
        [id, me.id, name, icon, rule, JSON.stringify(convs), position]);
      await this.hub.push([me.id], { type: 'folders' });
      return this.folderRow(r.rows[0]);
    }
    const n = await this.db.query('SELECT count(*)::int AS n, COALESCE(MAX(position), -1)::int AS max FROM chat_folders WHERE user_id = $1', [me.id]);
    if (n.rows[0].n >= 20) fail(400, 'الحد الأقصى 20 مجلداً');
    // المجلد الجديد يُضاف في آخر القائمة ما لم يُحدَّد ترتيبه صراحةً
    const position = hasPos ? Math.max(0, Math.min(999, b.position)) : n.rows[0].max + 1;
    const r = await this.db.query(
      `INSERT INTO chat_folders(user_id, name, icon, rule, convs, position) VALUES($1, $2, $3, $4, $5::jsonb, $6)
       RETURNING id::text, name, icon, rule, convs, position, created_at AS "createdAt"`,
      [me.id, name, icon, rule, JSON.stringify(convs), position]);
    await this.hub.push([me.id], { type: 'folders' });
    return this.folderRow(r.rows[0]);
  }

  @Post('folders/delete')
  @HttpCode(200)
  async deleteFolder(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query('DELETE FROM chat_folders WHERE id::text = $1 AND user_id = $2 RETURNING id::text', [String(b?.id ?? ''), me.id]);
    if (!rows[0]) fail(404, 'غير موجود');
    await this.hub.push([me.id], { type: 'folders' });
    return { ok: true };
  }

  // ---------- Channels ----------
  @Get('channels')
  async channels(@Req() req: Request, @Query('q') q?: string) {
    const me = await this.auth.user(req);
    const term = String(q ?? '').trim();
    const like = '%' + escLike(term.replace(/^@/, '')) + '%';
    const { rows } = await this.db.query(
      `SELECT c.id::text, c.title AS name, c.handle, c.description, c.is_public AS "isPublic",
              c.join_approval AS approval, (c.avatar IS NOT NULL) AS avatar, c.created_at AS at,
              (SELECT count(*)::int FROM conversation_members x WHERE x.conversation_id = c.id) AS followers,
              (SELECT count(*)::int FROM messages m WHERE m.conversation_id = c.id AND (m.expires_at IS NULL OR m.expires_at > now())) AS posts,
              EXISTS(SELECT 1 FROM conversation_members x WHERE x.conversation_id = c.id AND x.user_id = $1) AS joined,
              COALESCE((SELECT x.admin FROM conversation_members x WHERE x.conversation_id = c.id AND x.user_id = $1), false) AS admin,
              EXISTS(SELECT 1 FROM join_requests j WHERE j.conversation_id = c.id AND j.user_id = $1) AS requested
       FROM conversations c
       WHERE c.kind = 'channel' AND c.title IS NOT NULL
         AND (c.is_public OR EXISTS(SELECT 1 FROM conversation_members x WHERE x.conversation_id = c.id AND x.user_id = $1))
         AND ($2::text = '' OR c.title ILIKE $3 OR COALESCE(c.handle, '') ILIKE $3)
       ORDER BY joined DESC, followers DESC, c.created_at DESC LIMIT 60`, [me.id, term, like]);
    return rows;
  }

  @Post('channels')
  @HttpCode(200)
  async createChannel(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('chcreate:' + me.id, 30);
    const title = str(b?.title, 60);
    if (!title) fail(400, 'اكتب اسماً للقناة');
    const description = str(b?.description, 300);
    const isPublic = b?.isPublic !== false;
    let handle = str(b?.handle, 24).toLowerCase().replace(/^@/, '');
    if (handle && !/^[a-z0-9_]{3,24}$/.test(handle)) fail(400, 'المعرّف: 3 إلى 24 من a-z و0-9 و _');
    if (!handle) handle = 'ch_' + randomBytes(4).toString('hex');
    const names: unknown[] = Array.isArray(b?.members) ? b.members.slice(0, 50) : [];
    const memberIds: string[] = [];
    for (const n of names) {
      const u = (await this.db.query('SELECT id FROM users WHERE username = $1 AND verified_at IS NOT NULL', [String(n)])).rows[0];
      if (!u || !(await this.areFriends(me.id, u.id))) fail(403, 'يمكنك إضافة أصدقائك فقط');
      memberIds.push(u.id);
    }
    const token = randomBytes(18).toString('base64url');
    let id: string;
    try {
      const r = await this.db.query(
        `INSERT INTO conversations(pair, title, kind, is_public, handle, description, join_approval, invite_token)
         VALUES('c:' || gen_random_uuid(), $1, 'channel', $2, $3, $4, $5, $6) RETURNING id::text`,
        [title, isPublic, handle, description, !isPublic, token]);
      id = r.rows[0].id;
    } catch (e: any) {
      if (e?.code === '23505') fail(409, 'المعرّف مستعمل');
      throw e;
    }
    await this.db.query('INSERT INTO conversation_members(conversation_id, user_id, admin) VALUES($1, $2, true)', [id, me.id]);
    for (const uid of new Set(memberIds)) {
      await this.db.query('INSERT INTO conversation_members(conversation_id, user_id) VALUES($1, $2) ON CONFLICT DO NOTHING', [id, uid]);
      await this.note(uid, me.id, 'group');
    }
    await this.hub.push([me.id, ...memberIds], { type: 'friends' });
    return { id, handle, title };
  }

  private async channelStats(conv: string) {
    const r = await this.db.query(
      `SELECT (SELECT count(*)::int FROM conversation_members x WHERE x.conversation_id = $1) AS followers,
              (SELECT count(*)::int FROM messages m WHERE m.conversation_id = $1 AND (m.expires_at IS NULL OR m.expires_at > now())) AS posts,
              (SELECT count(*)::int FROM message_views v JOIN messages m ON m.seq = v.message_seq WHERE m.conversation_id = $1) AS views`, [conv]);
    return r.rows[0] as { followers: number; posts: number; views: number };
  }

  @Get('channel')
  async channel(@Req() req: Request, @Query('id') id: string) {
    const me = await this.auth.user(req);
    const c: any = await this.convMember(id, me.id);
    if (c.kind !== 'channel') fail(404, 'المجموعة غير موجودة');
    const stats = await this.channelStats(c.id);
    let joinRequests: any[] = [];
    if (c.admin) {
      joinRequests = (await this.db.query(
        `SELECT u.username, u.display_name AS name, j.created_at AS at FROM join_requests j JOIN users u ON u.id = j.user_id
         WHERE j.conversation_id = $1 ORDER BY j.created_at DESC LIMIT 100`, [c.id])).rows;
    }
    return {
      id: c.id, title: c.title, handle: c.handle, description: c.description, isPublic: c.isPublic,
      approval: c.approval, admin: c.admin, invite: c.admin ? c.invite : null, createdAt: c.createdAt,
      avatar: !!c.avatar, ...stats, joinRequests,
    };
  }

  @Post('channel')
  @HttpCode(200)
  async manageChannel(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const c: any = await this.convMember(b?.id, me.id);
    if (c.kind !== 'channel') fail(404, 'المجموعة غير موجودة');
    if (!c.admin) fail(403, 'للمشرف فقط');
    const action = String(b?.action ?? '');
    if (action === 'update') {
      const title = b?.title !== undefined ? str(b.title, 60) : c.title;
      if (!title) fail(400, 'اكتب اسماً للقناة');
      const description = b?.description !== undefined ? str(b.description, 300) : c.description;
      const isPublic = typeof b?.isPublic === 'boolean' ? b.isPublic : c.isPublic;
      const approval = typeof b?.approval === 'boolean' ? b.approval : (typeof b?.joinApproval === 'boolean' ? b.joinApproval : c.approval);
      let handle = c.handle;
      if (b?.handle !== undefined) {
        handle = str(b.handle, 24).toLowerCase().replace(/^@/, '');
        if (!/^[a-z0-9_]{3,24}$/.test(handle)) fail(400, 'المعرّف: 3 إلى 24 من a-z و0-9 و _');
      }
      try {
        await this.db.query(
          'UPDATE conversations SET title = $2, description = $3, is_public = $4, join_approval = $5, handle = $6 WHERE id = $1',
          [c.id, title, description, isPublic, approval, handle]);
      } catch (e: any) {
        if (e?.code === '23505') fail(409, 'المعرّف مستعمل');
        throw e;
      }
    } else if (action === 'approve' || action === 'deny') {
      const u = (await this.db.query('SELECT id, username FROM users WHERE username = $1 AND verified_at IS NOT NULL', [str(b?.username, 30).toLowerCase()])).rows[0];
      if (!u) fail(404, 'المستخدم غير موجود');
      const reqRow = (await this.db.query('SELECT 1 FROM join_requests WHERE conversation_id = $1 AND user_id = $2', [c.id, u.id])).rows[0];
      if (action === 'approve') {
        if (!reqRow) fail(404, 'غير موجود');
        await this.db.query('DELETE FROM join_requests WHERE conversation_id = $1 AND user_id = $2', [c.id, u.id]);
        await this.db.query('INSERT INTO conversation_members(conversation_id, user_id) VALUES($1, $2) ON CONFLICT DO NOTHING', [c.id, u.id]);
        await this.note(u.id, me.id, 'group');
        await this.hub.push([u.id, me.id], { type: 'friends' });
        await this.hub.push([u.id], { type: 'join', id: c.id, title: c.title, joined: true });
      } else {
        await this.db.query('DELETE FROM join_requests WHERE conversation_id = $1 AND user_id = $2', [c.id, u.id]);
        await this.hub.push([me.id], { type: 'join', id: c.id, denied: true });
      }
    } else fail(400, 'طلب غير صالح');
    return { ok: true };
  }

  @Post('channel/join')
  @HttpCode(200)
  async joinChannel(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('chjoin:' + me.id, 120);
    const c = (await this.db.query(
      "SELECT id, title, is_public, join_approval FROM conversations WHERE id::text = $1 AND kind = 'channel' AND title IS NOT NULL",
      [String(b?.id ?? '')])).rows[0];
    if (!c) fail(404, 'القناة غير موجودة');
    const mem = await this.db.query('SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [c.id, me.id]);
    if (mem.rows[0]) return { joined: true, id: c.id, title: c.title };
    if (!c.is_public) fail(403, 'القناة خاصة');
    if (!c.join_approval) {
      await this.db.query('INSERT INTO conversation_members(conversation_id, user_id) VALUES($1, $2) ON CONFLICT DO NOTHING', [c.id, me.id]);
      await this.hub.push([me.id], { type: 'friends' });
      return { joined: true, id: c.id, title: c.title };
    }
    const ins = await this.db.query(
      'INSERT INTO join_requests(conversation_id, user_id) VALUES($1, $2) ON CONFLICT DO NOTHING RETURNING 1', [c.id, me.id]);
    if (ins.rows[0]) {
      const admins = (await this.db.query('SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND admin', [c.id])).rows;
      for (const a of admins) {
        await this.note(a.user_id, me.id, 'request');
        await this.hub.push([a.user_id], { type: 'join', id: c.id, title: c.title, username: me.username, requested: true });
      }
    }
    return { pending: true, id: c.id, title: c.title };
  }

  @Post('channel/view')
  @HttpCode(200)
  async channelView(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const c = await this.convMember(b?.id, me.id);
    const seq = Number(b?.seq);
    if (!Number.isInteger(seq)) fail(400, 'طلب غير صالح');
    const m = (await this.db.query('SELECT seq FROM messages WHERE seq = $1 AND conversation_id = $2', [seq, c.id])).rows[0];
    if (!m) fail(404, 'الرسالة غير موجودة');
    await this.db.query('INSERT INTO message_views(message_seq, user_id) VALUES($1, $2) ON CONFLICT DO NOTHING', [seq, me.id]);
    const n = await this.db.query('SELECT count(*)::int AS n FROM message_views WHERE message_seq = $1', [seq]);
    return { views: n.rows[0].n, seq };
  }

  // ---------- Group topics + join requests ----------
  @Get('topics')
  async topics(@Req() req: Request, @Query('group') gid: string) {
    const me = await this.auth.user(req);
    const g = await this.convMember(gid, me.id);
    const { rows } = await this.db.query(
      `SELECT m.topic AS name, count(*)::int AS count, max(m.created_at) AS at
       FROM messages m WHERE m.conversation_id = $1 AND m.topic IS NOT NULL AND m.topic <> ''
         AND (m.expires_at IS NULL OR m.expires_at > now())
       GROUP BY m.topic ORDER BY at DESC LIMIT 50`, [g.id]);
    return rows;
  }

  @Get('join-requests')
  async joinRequests(@Req() req: Request, @Query('group') gid: string) {
    const me = await this.auth.user(req);
    const g: any = await this.convMember(gid, me.id);
    if (!g.admin) fail(403, 'للمشرف فقط');
    const { rows } = await this.db.query(
      `SELECT u.username, u.display_name AS name, j.created_at AS at FROM join_requests j JOIN users u ON u.id = j.user_id
       WHERE j.conversation_id = $1 ORDER BY j.created_at DESC LIMIT 100`, [g.id]);
    return rows;
  }

  @Post('join-requests')
  @HttpCode(200)
  async decideJoinRequest(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const g: any = await this.convMember(b?.group, me.id);
    if (!g.admin) fail(403, 'للمشرف فقط');
    const u = (await this.db.query('SELECT id FROM users WHERE username = $1 AND verified_at IS NOT NULL', [str(b?.username, 30).toLowerCase()])).rows[0];
    if (!u) fail(404, 'المستخدم غير موجود');
    if (b?.approve === false) {
      await this.db.query('DELETE FROM join_requests WHERE conversation_id = $1 AND user_id = $2', [g.id, u.id]);
    } else {
      const r = await this.db.query('SELECT 1 FROM join_requests WHERE conversation_id = $1 AND user_id = $2', [g.id, u.id]);
      if (!r.rows[0]) fail(404, 'غير موجود');
      await this.db.query('DELETE FROM join_requests WHERE conversation_id = $1 AND user_id = $2', [g.id, u.id]);
      await this.db.query('INSERT INTO conversation_members(conversation_id, user_id) VALUES($1, $2) ON CONFLICT DO NOTHING', [g.id, u.id]);
      await this.note(u.id, me.id, 'group');
      await this.hub.push([u.id, me.id], { type: 'friends' });
      await this.hub.push([u.id], { type: 'join', id: g.id, title: g.title, joined: true });
    }
    return { ok: true };
  }

  // ---------- Polls (chatly polls: single/multi choice, live results, close/duration) ----------
  private async ensureDirect(meId: string, otherId: string) {
    const key = [meId, otherId].sort().join(':');
    const conv = (await this.db.query(
      'INSERT INTO conversations(pair) VALUES($1) ON CONFLICT (pair) DO UPDATE SET pair = $1 RETURNING id::text, ttl_seconds', [key])).rows[0];
    await this.db.query('INSERT INTO conversation_members(conversation_id, user_id) VALUES($1, $2), ($1, $3) ON CONFLICT DO NOTHING', [conv.id, meId, otherId]);
    return conv;
  }

  @Post('polls')
  @HttpCode(200)
  async createPoll(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('poll:' + me.id, 120);
    if (!UUID_RE.test(String(b?.clientId ?? ''))) fail(400, 'clientId غير صالح');
    const question = str(b?.question, 300);
    if (!question) fail(400, 'اكتب سؤال الاستطلاع');
    const options: string[] = Array.isArray(b?.options) ? b.options.map((x: any) => str(x, 120)) : [];
    while (options.length && !options[options.length - 1]) options.pop();
    if (options.length < 2 || options.length > 10 || options.some((o) => !o)) fail(400, 'الخيارات بين 2 و10');
    const multi = b?.multi === true;
    const durationMin = Number.isFinite(Number(b?.durationMin)) ? Math.round(Number(b.durationMin)) : 0;
    if (durationMin < 0 || durationMin > 10080) fail(400, 'طلب غير صالح');
    const silent = b?.silent === true;

    let conv: string;
    let g: any = null;
    let other: any = null;
    let ids: string[];
    if (b?.group) {
      g = await this.convMember(b.group, me.id);
      if (g.kind === 'channel' && !g.admin) fail(403, 'للمشرف فقط');
      conv = g.id;
      ids = await this.memberIds(conv);
    } else {
      const u = (await this.db.query('SELECT id, username FROM users WHERE username = $1 AND verified_at IS NOT NULL', [str(b?.to, 30).toLowerCase()])).rows[0];
      if (!u) fail(404, 'المستخدم غير موجود');
      other = u;
      if (other.id === me.id) fail(400, 'لا يمكنك مراسلة نفسك');
      if (!(await this.areFriends(me.id, other.id))) fail(403, 'أضفه صديقاً أولاً');
      conv = (await this.ensureDirect(me.id, other.id)).id;
      ids = [me.id, other.id];
    }
    const dup = (await this.db.query('SELECT seq::int, kind FROM messages WHERE sender_id = $1 AND client_id = $2', [me.id, b.clientId])).rows[0];
    if (dup) {
      const p = (await this.db.query('SELECT id::text FROM polls WHERE message_seq = $1', [dup.seq])).rows[0];
      return { status: 'SENT', seq: dup.seq, poll: p ? await pollState(this.db, p.id, me.id) : null };
    }
    const added = await this.db.query(
      `INSERT INTO messages(conversation_id, sender_id, client_id, body, kind) VALUES($1, $2, $3, $4, 'poll2')
       ON CONFLICT (sender_id, client_id) DO NOTHING RETURNING seq::int`, [conv, me.id, b.clientId, question]);
    if (!added.rows[0]) fail(409, 'أُرسل هذا الاستطلاع بالفعل');
    const seq = added.rows[0].seq as number;
    const closes = durationMin > 0 ? new Date(Date.now() + durationMin * 60_000) : null;
    const pr = await this.db.query(
      `INSERT INTO polls(conversation_id, message_seq, creator, question, options, multi, closes_at)
       VALUES($1, $2, $3, $4, $5::jsonb, $6, $7) RETURNING id::text`, [conv, seq, me.id, question, JSON.stringify(options), multi, closes]);
    const poll = await pollState(this.db, pr.rows[0].id, me.id);
    const msg: any = {
      seq, clientId: b.clientId, sender: me.username, to: g ? undefined : other?.username, group: g ? g.id : undefined,
      body: question, kind: 'poll2', at: new Date(), reply: null, replyTo: null, reactions: [], poll,
    };
    await this.hub.push(ids, msg);
    if (!silent) {
      const sender = me.display_name || me.username;
      const kindCtx = g ? (g.kind === 'channel' ? 'channel' : 'group') : 'direct';
      for (const uid of ids) {
        if (uid === me.id) continue;
        if (await this.hub.online(uid)) continue;
        const convKey = g ? 'g:' + g.id : me.username;
        const policy = await notifyPolicy(this.db, uid, { kind: kindCtx, conv: convKey }).catch(() => ({ allowed: true, preview: true }));
        if (!policy.allowed) continue;
        await this.pushSvc.send(uid, {
          type: 'message', title: g ? sender + ' · ' + (g.title || 'Chatly') : sender,
          body: policy.preview ? '📊 استطلاع رأي: ' + question.slice(0, 100) : 'رسالة جديدة',
          tag: g ? 'g:' + g.id : me.username, url: '/app', from: me.username, group: g?.id,
        }).catch(() => {});
      }
    }
    return { status: 'SENT', seq, poll };
  }

  private async pollRow(id: string) {
    const { rows } = await this.db.query(
      `SELECT p.id::text, p.conversation_id, p.message_seq::int AS seq, p.creator, p.options, p.multi, p.closes_at, c.kind
       FROM polls p JOIN conversations c ON c.id = p.conversation_id WHERE p.id::text = $1`, [String(id ?? '')]);
    if (!rows[0]) fail(404, 'غير موجود');
    return rows[0];
  }

  @Get('polls')
  async getPoll(@Req() req: Request, @Query('id') id: string) {
    const me = await this.auth.user(req);
    const p = await this.pollRow(id);
    const mem = await this.db.query('SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [p.conversation_id, me.id]);
    if (!mem.rows[0]) fail(404, 'غير موجود');
    return pollState(this.db, p.id, me.id);
  }

  @Post('polls/vote')
  @HttpCode(200)
  async votePoll(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const p = await this.pollRow(b?.id);
    const mem = await this.db.query('SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [p.conversation_id, me.id]);
    if (!mem.rows[0]) fail(404, 'غير موجود');
    if (p.closes_at && new Date(p.closes_at).getTime() <= Date.now()) fail(400, 'انتهى التصويت');
    const count = Array.isArray(p.options) ? p.options.length : 0;
    const raw: number[] = Array.isArray(b?.options) ? b.options.map((x: any) => Number(x)) : [];
    const picks = [...new Set(raw)];
    if (picks.length > 1 && !p.multi) fail(400, 'استطلاع بإجابة واحدة');
    if (picks.length > 10 || picks.some((i) => !Number.isInteger(i) || i < 0 || i >= count)) fail(400, 'طلب غير صالح');
    await this.db.query('DELETE FROM poll_votes WHERE poll_id = $1 AND user_id = $2', [p.id, me.id]);
    for (const i of picks) {
      await this.db.query('INSERT INTO poll_votes(poll_id, user_id, option_idx) VALUES($1, $2, $3) ON CONFLICT DO NOTHING', [p.id, me.id, i]);
    }
    const state = await pollState(this.db, p.id, me.id);
    await this.hub.push(await this.memberIds(p.conversation_id), { type: 'poll', seq: p.seq, poll: state });
    return state;
  }

  @Post('polls/close')
  @HttpCode(200)
  async closePoll(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const p = await this.pollRow(b?.id);
    let allowed = p.creator === me.id;
    if (!allowed) {
      const mem = await this.db.query('SELECT admin FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [p.conversation_id, me.id]);
      allowed = !!mem.rows[0]?.admin;
    }
    if (!allowed) fail(403, 'للمشرف فقط');
    await this.db.query('UPDATE polls SET closes_at = now() WHERE id = $1', [p.id]);
    const state = await pollState(this.db, p.id, me.id);
    await this.hub.push(await this.memberIds(p.conversation_id), { type: 'poll', seq: p.seq, poll: state });
    return state;
  }

  // ---------- Reports + status replies ----------
  @Post('report')
  @HttpCode(200)
  async report(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('ureport:' + me.id, 60);
    const reason = REPORT_REASONS.includes(b?.reason) ? String(b.reason) : 'other';
    const note = str(b?.note, 500);
    let targetUser: string | null = null;
    let targetConv: string | null = null;
    let seq: number | null = null;
    if (b?.username !== undefined && b?.username !== null && b?.username !== '') {
      const u = (await this.db.query('SELECT id FROM users WHERE username = $1', [str(b.username, 30).toLowerCase()])).rows[0];
      if (!u) fail(404, 'المستخدم غير موجود');
      if (u.id === me.id) fail(400, 'طلب غير صالح');
      targetUser = u.id;
    }
    if (b?.group) {
      const c = (await this.db.query('SELECT id FROM conversations WHERE id::text = $1 AND title IS NOT NULL', [String(b.group)])).rows[0];
      if (!c) fail(404, 'المجموعة غير موجودة');
      targetConv = c.id;
    }
    if (b?.seq !== undefined && b?.seq !== null && b?.seq !== '') {
      const n = Number(b.seq);
      if (!Number.isInteger(n)) fail(400, 'طلب غير صالح');
      seq = n;
    }
    if (!targetUser && !targetConv) fail(400, 'طلب غير صالح');
    await this.db.query(
      'INSERT INTO reports(reporter, target_user, target_conv, message_seq, reason, note) VALUES($1, $2, $3, $4, $5, $6)',
      [me.id, targetUser, targetConv, seq, reason, note]);
    return { ok: true };
  }

  @Post('status/reply')
  @HttpCode(200)
  async statusReply(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('streply:' + me.id, 120);
    const text = str(b?.text, 1000);
    if (!text) fail(400, 'الرسالة فارغة أو طويلة جداً');
    const { rows } = await this.db.query(
      `SELECT s.id, s.user_id, u.username, u.display_name FROM statuses s JOIN users u ON u.id = s.user_id
       WHERE s.id::text = $1 AND s.expires_at > now() AND (
         s.user_id = $2 OR (
           EXISTS (SELECT 1 FROM friendships f WHERE f.accepted AND ((f.a = s.user_id AND f.b = $2) OR (f.b = s.user_id AND f.a = $2)))
           AND (s.audience = 'friends'
                OR (s.audience = 'close' AND EXISTS (SELECT 1 FROM close_friends cf WHERE cf.user_id = s.user_id AND cf.friend_id = $2))
                OR (s.audience = 'selected' AND EXISTS (SELECT 1 FROM status_audience sa WHERE sa.status_id = s.id AND sa.user_id = $2)))
           AND NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.a = $2 AND k.b = s.user_id) OR (k.b = $2 AND k.a = s.user_id))
         )
       )`, [String(b?.id ?? ''), me.id]);
    const s = rows[0];
    if (!s) fail(404, 'غير موجود');
    if (s.user_id === me.id) fail(400, 'طلب غير صالح');
    const conv = await this.ensureDirect(me.id, s.user_id);
    const clientId = randomUUID();
    const added = await this.db.query(
      `INSERT INTO messages(conversation_id, sender_id, client_id, body) VALUES($1, $2, $3, $4)
       ON CONFLICT (sender_id, client_id) DO NOTHING RETURNING seq::int`, [conv.id, me.id, clientId, text]);
    const seq = added.rows[0].seq as number;
    const at = new Date();
    const base = { seq, clientId, sender: me.username, body: text, kind: null, at, reply: null, replyTo: null, reactions: [] };
    await this.hub.push([s.user_id], { ...base, to: me.username });
    await this.hub.push([me.id], { ...base, to: s.username });
    return { ok: true, seq, clientId, to: s.username };
  }
}

@Controller('auth')
export class AuthExtrasController {
  constructor(@Inject(DB) private db: Db, @Inject(AuthController) private auth: AuthController) {}

  @Get('2fa')
  async status(@Req() req: Request) {
    const me = await this.auth.user(req);
    return { enabled: !!me.totp_enabled };
  }

  @Post('2fa/setup')
  @HttpCode(200)
  async setup(@Req() req: Request) {
    const me = await this.auth.user(req);
    this.auth.limit('2fa:' + me.id, 20);
    const secret = newTotpSecret();
    await this.db.query('UPDATE users SET totp_secret = $1, totp_enabled = false, totp_recovery = NULL WHERE id = $2', [secret, me.id]);
    const otpauth = otpauthUrl(me.email || me.username || 'chatly', secret);
    const qr = await QRCode.toDataURL(otpauth, { margin: 1, width: 240 });
    return { secret, otpauth, qr };
  }

  @Post('2fa/enable')
  @HttpCode(200)
  async enable(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('2fa:' + me.id, 20);
    if (!me.totp_secret) fail(400, 'ابدأ الإعداد أولاً');
    if (!verifyTotp(me.totp_secret, String(b?.code ?? '').trim())) fail(400, 'رمز التحقق غير صحيح');
    const recovery = newRecoveryCodes(8);
    await this.db.query('UPDATE users SET totp_enabled = true, totp_recovery = $1 WHERE id = $2', [JSON.stringify(recovery.map(hashCode)), me.id]);
    return { enabled: true, recovery };
  }

  @Post('2fa/disable')
  @HttpCode(200)
  async disable(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    this.auth.limit('2fa:' + me.id, 20);
    if (!(await argon2.verify(me.password_hash, String(b?.password ?? '')))) fail(400, 'كلمة المرور الحالية خاطئة');
    const code = String(b?.code ?? '').trim();
    let ok = verifyTotp(me.totp_secret, code);
    if (!ok && code) {
      let list: string[] = [];
      try { list = JSON.parse(me.totp_recovery || '[]'); } catch { list = []; }
      ok = Array.isArray(list) && list.includes(hashCode(code));
    }
    if (!ok) fail(400, 'رمز التحقق غير صحيح');
    await this.db.query('UPDATE users SET totp_enabled = false, totp_secret = NULL, totp_recovery = NULL WHERE id = $1', [me.id]);
    return { enabled: false };
  }

  @Post('sessions/revoke')
  @HttpCode(200)
  async revokeSession(@Req() req: Request, @Body() b: any) {
    const me = await this.auth.user(req);
    const id = String(b?.id ?? '');
    if (!/^[a-f0-9]{64}$/.test(id)) fail(400, 'طلب غير صالح');
    const r = await this.db.query(
      'DELETE FROM sessions WHERE token_hash = $1 AND user_id = $2 AND token_hash <> $3 RETURNING token_hash', [id, me.id, me.sid]);
    return { ok: true, revoked: !!r.rows[0] };
  }

  @Get('login-events')
  async loginEvents(@Req() req: Request) {
    const me = await this.auth.user(req);
    const { rows } = await this.db.query(
      'SELECT id::int, device, ip, created_at AS at FROM login_events WHERE user_id = $1 ORDER BY id DESC LIMIT 30', [me.id]);
    return rows;
  }
}

@Controller('id')
export class IdController {
  constructor(@Inject(DB) private db: Db) {}

  @Get(':username/qr.svg')
  async qr(@Req() req: Request, @Param('username') name: string, @Res() res: Response) {
    const u = String(name ?? '').toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(u)) fail(404, 'غير موجود');
    const { rows } = await this.db.query('SELECT 1 FROM users WHERE username = $1 AND verified_at IS NOT NULL', [u]);
    if (!rows[0]) fail(404, 'غير موجود');
    const xf = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim();
    const proto = xf === 'https' || xf === 'http' ? xf : (req.protocol || 'https');
    const host = String(req.headers.host ?? 'localhost');
    const url = `${proto}://${host}/id/${u}`;
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 320, errorCorrectionLevel: 'M' });
    res.set({ 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    res.send(svg);
  }

  @Get(':username')
  deepLink(@Param('username') _name: string, @Res() res: Response) {
    res.sendFile(join(process.cwd(), 'public', 'index.html'));
  }
}
