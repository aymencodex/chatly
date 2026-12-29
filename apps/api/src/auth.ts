import { Body, Controller, Get, HttpCode, HttpException, Inject, Post, Req, Res } from '@nestjs/common';
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomInt } from 'crypto';
import type { Request, Response } from 'express';
import { hashCode, verifyTotp } from './twofa';

export const DB = 'DB';
export interface Db {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>;
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const fail = (status: number, message: string): never => {
  throw new HttpException(message, status);
};
export const dateStr = (v: any): string | null => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);

function credentials(body: any) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'بريد غير صالح');
  if (password.length < 8 || password.length > 128) fail(400, 'كلمة المرور بين 8 و128 حرفاً');
  return { email, password };
}

const saved = (req: Request) => [token(req), ...(/(?:^|; )acc=([a-f0-9.]+)/.exec(req.headers.cookie ?? '')?.[1].split('.') ?? [])]
  .filter((x): x is string => !!x && x.length === 64);
const cookie = () => ({ httpOnly: true, sameSite: 'strict' as const, secure: process.env.NODE_ENV === 'production', maxAge: 30 * 86_400_000 });
// Brevo عبر HTTPS لأن الاستضافة المجانية تمنع SMTP. بدون مفتاح يظهر الرمز في التطوير فقط
async function mail(to: string, label: string, code: string) {
  const key = process.env.BREVO_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) {
    // بلا مزود بريد: في التطوير فقط يُطبع الرمز، وفي الإنتاج نرفض الطلب
    if (process.env.NODE_ENV !== 'production') return console.log(`${label} لـ ${to}: ${code}`);
    throw new HttpException('خدمة البريد غير مفعلة', 503);
  }
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      sender: { name: process.env.BREVO_SENDER_NAME || 'Chatly', email: from },
      to: [{ email: to }],
      subject: `Chatly: ${label}`,
      textContent: `${label}: ${code}\nصالح لمدة 10 دقائق. إذا لم تطلبه فتجاهل الرسالة.`,
      htmlContent: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:16px;line-height:1.7;color:#111">` +
        `<p>مرحباً،</p><p>${label}:</p>` +
        `<p style="font-size:32px;font-weight:700;letter-spacing:6px;padding:12px 18px;background:#eef2ff;border-radius:12px;display:inline-block">${code}</p>` +
        `<p>صالح لمدة 10 دقائق. إذا لم تطلب هذا الرمز فتجاهل هذه الرسالة.</p><p style="color:#667">Chatly</p></div>`,
    }),
  });
  if (!r.ok) {
    const detail = await r.text().catch(() => '');
    console.error('mail failed, status', r.status, detail.slice(0, 300));
    throw new HttpException('تعذر إرسال البريد، حاول لاحقاً', 503);
  }
}
const DUMMY = argon2.hash(randomBytes(16).toString('hex'), { type: argon2.argon2id });
const WEAK = /^(12345678\d*|password\d*|qwerty\w*|azerty\w*|11111111|00000000|iloveyou\d*)$/i;
const RESERVED = ['admin', 'administrator', 'chatly', 'support', 'system', 'root', 'help'];
const token = (req: Request) => /(?:^|; )sid=([a-f0-9]{64})/.exec(req.headers.cookie ?? '')?.[1];

@Controller('auth')
export class AuthController {
  private hits = new Map<string, { n: number; until: number }>();

  constructor(@Inject(DB) private db: Db) {}

  // في الذاكرة حالياً، وينتقل إلى Redis لاحقاً
  limit(key: string, max = 10) {
    const now = Date.now();
    if (this.hits.size > 20_000) for (const [k, v] of this.hits) if (v.until < now) this.hits.delete(k);
    let h = this.hits.get(key);
    if (!h || h.until < now) this.hits.set(key, (h = { n: 0, until: now + 15 * 60_000 }));
    if (++h.n > max) fail(429, 'محاولات كثيرة، انتظر 15 دقيقة');
  }

  @Post('register')
  async register(@Body() body: unknown) {
    const { email, password } = credentials(body);
    if (WEAK.test(password)) fail(400, 'كلمة المرور شائعة وسهلة التخمين');
    this.limit('reg:' + email);
    const hash = await argon2.hash(password, { type: argon2.argon2id });
    const { rows } = await this.db.query(
      `INSERT INTO users(email, password_hash) VALUES($1, $2)
       ON CONFLICT (email) DO UPDATE SET password_hash = $2 WHERE users.verified_at IS NULL
       RETURNING id`,
      [email, hash],
    );
    if (rows[0]) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      await this.db.query(
        `INSERT INTO verification_codes(user_id, code_hash, expires_at)
         VALUES($1, $2, now() + interval '10 minutes')
         ON CONFLICT (user_id) DO UPDATE SET code_hash = $2, attempts = 0, expires_at = excluded.expires_at`,
        [rows[0].id, sha(code)],
      );
      // للتطوير فقط: يحل محل إرسال البريد
      await mail(email, 'رمز التحقق', code);
    }
    // نفس الرد سواء كان البريد مسجلاً أم لا
    return { message: 'إذا كان البريد جديداً فقد أرسلنا رمز التحقق' };
  }

  @Post('verify')
  @HttpCode(200)
  async verify(@Body() body: any) {
    const { email, password } = credentials(body);
    this.limit('ver:' + email);
    const { rows } = await this.db.query(
      `UPDATE verification_codes c SET attempts = attempts + 1 FROM users u
       WHERE c.user_id = u.id AND u.email = $1 AND c.expires_at > now() AND c.attempts < 5
       RETURNING u.id, u.password_hash, c.code_hash`,
      [email],
    );
    const r = rows[0];
    if (!r || r.code_hash !== sha(String(body.code)) || !(await argon2.verify(r.password_hash, password)))
      fail(400, 'الرمز أو كلمة المرور غير صحيحة، أو انتهت صلاحية الرمز');
    await this.db.query('UPDATE users SET verified_at = now() WHERE id = $1', [r.id]);
    await this.db.query('DELETE FROM verification_codes WHERE user_id = $1', [r.id]);
    return { message: 'تم تفعيل الحساب' };
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    // الدخول باسم المستخدم أيضاً
    const id = String((body as any)?.email ?? '').trim().toLowerCase();
    if (id && !id.includes('@')) {
      const found = await this.db.query('SELECT email FROM users WHERE username = $1', [id]);
      body = { ...(body as any), email: found.rows[0]?.email ?? 'unknown@invalid.local' };
    }
    const { email, password } = credentials(body);
    this.limit('log:' + email);
    const { rows } = await this.db.query('SELECT * FROM users WHERE email = $1', [email]);
    const u = rows[0];
    const match = await argon2.verify(u?.password_hash ?? (await DUMMY), password);
    if (!u || !match || !u.verified_at) console.warn('failed login from', req.ip);
    if (!u || !match || !u.verified_at)
      fail(401, 'بيانات الدخول غير صحيحة أو الحساب غير مفعل');
    // التحقق بخطوتين (TOTP) عند تفعيله: بدون رمز نطلب الرمز أولاً
    if (u.totp_enabled) {
      const code = String((body as any)?.code ?? '').trim();
      if (!code) return { twofa: true };
      this.limit('2fa:' + u.id, 10);
      let ok = verifyTotp(u.totp_secret, code);
      if (!ok) {
        let list: string[] = [];
        try { list = JSON.parse(u.totp_recovery || '[]'); } catch { list = []; }
        const h = hashCode(code);
        if (Array.isArray(list) && list.includes(h)) {
          ok = true;
          await this.db.query('UPDATE users SET totp_recovery = $1 WHERE id = $2', [JSON.stringify(list.filter((x) => x !== h)), u.id]);
        }
      }
      if (!ok) fail(401, 'رمز التحقق الثنائي غير صحيح');
    }
    const sid = randomBytes(32).toString('hex');
    await this.db.query(
      `INSERT INTO sessions(token_hash, user_id, expires_at, device) VALUES($1, $2, now() + interval '30 days', $3)`,
      [sha(sid), u.id, String(req.headers['user-agent'] ?? '').slice(0, 200)],
    );
    await this.db.query('INSERT INTO login_events(user_id, device, ip) VALUES($1, $2, $3)',
      [u.id, String(req.headers['user-agent'] ?? '').slice(0, 200), String(req.ip ?? '').slice(0, 64)]);
    // الحسابات المحفوظة على هذا الجهاز تبقى، بحد أقصى 5
    const others = (await this.list(req)).filter((x) => x.id !== u.id).slice(0, 4);
    res.cookie('sid', sid, cookie());
    res.cookie('acc', others.map((x) => x.sid).join('.'), cookie());
    return { email: u.email };
  }

  async user(req: Request) {
    const sid = token(req);
    const { rows } = sid
      ? await this.db.query(
          `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1 AND s.expires_at > now()`,
          [sha(sid)],
        )
      : { rows: [] };
    if (!rows[0]) fail(401, 'غير مسجل الدخول');
    return { ...rows[0], sid: sha(sid!) };
  }

  private async list(req: Request) {
    const out: { sid: string; id: string; username: string; name: string; email: string; current: boolean }[] = [];
    for (const sid of saved(req)) {
      const { rows } = await this.db.query(
        `SELECT u.id, u.username, u.display_name AS name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha(sid)]);
      if (rows[0] && !out.some((x) => x.id === rows[0].id)) out.push({ ...rows[0], sid, current: sid === token(req) });
    }
    return out;
  }

  @Get('accounts')
  async accounts(@Req() req: Request) {
    return (await this.list(req)).map(({ sid: _, id: __, ...a }) => a);
  }

  @Post('switch')
  @HttpCode(200)
  async switch(@Req() req: Request, @Body() b: any, @Res({ passthrough: true }) res: Response) {
    const all = await this.list(req);
    const next = all.find((x) => x.email === b?.email);
    if (!next) fail(401, 'غير مسجل الدخول');
    res.cookie('sid', next!.sid, cookie());
    res.cookie('acc', all.filter((x) => x !== next).map((x) => x.sid).join('.'), cookie());
    return {};
  }

  @Get('me')
  async me(@Req() req: Request) {
    const u = await this.user(req);
    return { email: u.email, username: u.username, name: u.display_name, birthday: dateStr(u.birthday) };
  }

  // تاريخ الميلاد (اختياري) لتذكيرات المناسبات بين الأصدقاء
  @Post('birthday')
  @HttpCode(200)
  async birthday(@Req() req: Request, @Body() body: any) {
    const u = await this.user(req);
    this.limit('bday:' + u.id, 30);
    const raw = typeof body?.date === 'string' ? body.date.trim() : '';
    if (!raw) {
      await this.db.query('UPDATE users SET birthday = NULL WHERE id = $1', [u.id]);
      return { birthday: null };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) fail(400, 'تاريخ غير صالح');
    const [y, m, d] = raw.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || y < 1900 || dt.getTime() > Date.now())
      fail(400, 'تاريخ غير صالح');
    await this.db.query('UPDATE users SET birthday = $1 WHERE id = $2', [raw, u.id]);
    return { birthday: raw };
  }

  @Get('username')
  async available(@Req() req: Request) {
    this.limit('name:' + req.ip, 300);
    const name = String(req.query.u ?? '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(name) || RESERVED.includes(name)) return { available: false };
    const me = await this.user(req).catch(() => null);
    const { rows } = await this.db.query('SELECT id FROM users WHERE username = $1', [name]);
    return { available: !rows[0] || rows[0].id === me?.id };
  }

  @Post('profile')
  @HttpCode(200)
  async profile(@Req() req: Request, @Body() body: any) {
    const u = await this.user(req);
    const username = String(body?.username ?? '').trim().toLowerCase();
    const name = String(body?.name ?? '').trim();
    if (!/^[a-z0-9_]{3,20}$/.test(username)) fail(400, 'اسم المستخدم: 3 إلى 20 من a-z و0-9 و _');
    if (RESERVED.includes(username)) fail(409, 'اسم المستخدم محجوز');
    if (!name || name.length > 50) fail(400, 'الاسم بين 1 و50 حرفاً');
    try {
      await this.db.query('UPDATE users SET username = $1, display_name = $2 WHERE id = $3', [username, name, u.id]);
    } catch (e: any) {
      if (e.code === '23505') fail(409, 'اسم المستخدم محجوز');
      throw e;
    }
    return { message: 'تم حفظ الملف الشخصي' };
  }

  @Post('password/change')
  @HttpCode(200)
  async change(@Req() req: Request, @Body() body: any) {
    const u = await this.user(req);
    this.limit('chg:' + u.id);
    const { password } = credentials({ email: u.email, password: body?.newPassword });
    if (!(await argon2.verify(u.password_hash, String(body?.password ?? '')))) fail(400, 'كلمة المرور الحالية خاطئة');
    await this.db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await argon2.hash(password), u.id]);
    await this.db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [u.id, u.sid]);
    await this.db.query('DELETE FROM reset_codes WHERE user_id = $1', [u.id]);
    // الصندوق القديم مغلّف بكلمة المرور السابقة؛ العميل يعيد تغليفه بالجديدة بعد هذا الطلب
    await this.db.query('DELETE FROM key_boxes WHERE user_id = $1', [u.id]);
    return { message: 'تم تغيير كلمة المرور' };
  }

  // تأكيد كلمة المرور الحالية قبل تغليف صندوق مفاتيح الحساب (لا يُنشئ جلسة جديدة)
  @Post('password/verify')
  @HttpCode(200)
  async verifyPassword(@Req() req: Request, @Body() body: any) {
    const u = await this.user(req);
    this.limit('pvf:' + u.id, 30);
    const ok = await argon2.verify(u.password_hash, String(body?.password ?? ''));
    if (!ok) fail(400, 'كلمة المرور غير صحيحة');
    return { ok: true };
  }

  @Post('password/forgot')
  @HttpCode(200)
  async forgot(@Body() body: any) {
    const email = String(body?.email ?? '').trim().toLowerCase();
    this.limit('fgt:' + email);
    const { rows } = await this.db.query('SELECT id FROM users WHERE email = $1 AND verified_at IS NOT NULL', [email]);
    if (rows[0]) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      await this.db.query(
        `INSERT INTO reset_codes(user_id, code_hash, expires_at) VALUES($1, $2, now() + interval '10 minutes')
         ON CONFLICT (user_id) DO UPDATE SET code_hash = $2, attempts = 0, expires_at = excluded.expires_at`,
        [rows[0].id, sha(code)],
      );
      await mail(email, 'رمز الاستعادة', code);
    }
    return { message: 'إذا كان الحساب موجوداً فقد أرسلنا رمز الاستعادة' };
  }

  @Post('password/reset')
  @HttpCode(200)
  async reset(@Body() body: any) {
    const { email, password } = credentials(body);
    if (WEAK.test(password)) fail(400, 'كلمة المرور شائعة وسهلة التخمين');
    this.limit('rst:' + email);
    const { rows } = await this.db.query(
      `UPDATE reset_codes c SET attempts = attempts + 1 FROM users u
       WHERE c.user_id = u.id AND u.email = $1 AND c.expires_at > now() AND c.attempts < 5
       RETURNING u.id, c.code_hash`,
      [email],
    );
    const r = rows[0];
    if (!r || r.code_hash !== sha(String(body.code))) fail(400, 'الرمز غير صحيح أو انتهت صلاحيته');
    await this.db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await argon2.hash(password), r.id]);
    await this.db.query('DELETE FROM sessions WHERE user_id = $1', [r.id]);
    await this.db.query('DELETE FROM reset_codes WHERE user_id = $1', [r.id]);
    // كلمة المرور القديمة كانت تفتح صندوق المفاتيح؛ بعد الاستعادة يُنشأ صندوق جديد
    await this.db.query('DELETE FROM key_boxes WHERE user_id = $1', [r.id]);
    return { message: 'تم تعيين كلمة مرور جديدة، سجل الدخول' };
  }

  @Get('sessions')
  async sessions(@Req() req: Request) {
    const u = await this.user(req);
    const { rows } = await this.db.query(
      'SELECT token_hash AS id, device, created_at AS at, token_hash = $2 AS current FROM sessions WHERE user_id = $1 AND expires_at > now() ORDER BY created_at DESC',
      [u.id, u.sid],
    );
    return rows;
  }

  @Post('sessions/revoke-others')
  @HttpCode(200)
  async revoke(@Req() req: Request) {
    const u = await this.user(req);
    await this.db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [u.id, u.sid]);
    return { message: 'تم تسجيل الخروج من الأجهزة الأخرى' };
  }

  @Post('phone/send')
  @HttpCode(200)
  async phoneSend(@Req() req: Request, @Body() body: any) {
    const u = await this.user(req);
    this.limit('phs:' + u.id);
    // لا توجد خدمة SMS مجانية
    if (process.env.NODE_ENV === 'production') fail(503, 'توثيق الهاتف غير متاح حالياً');
    const phone = String(body?.phone ?? '').replace(/\s/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) fail(400, 'اكتب الرقم بالصيغة الدولية مثل +213...');
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.db.query(
      `INSERT INTO phone_codes(user_id, code_hash, expires_at, phone) VALUES($1, $2, now() + interval '10 minutes', $3)
       ON CONFLICT (user_id) DO UPDATE SET code_hash = $2, phone = $3, attempts = 0, expires_at = excluded.expires_at`,
      [u.id, sha(code), phone],
    );
    // محاكاة SMS للتطوير فقط
    if (process.env.NODE_ENV !== 'production') console.log(`رمز الهاتف ${phone}: ${code}`);
    return { message: 'أرسلنا رمز الهاتف' };
  }

  @Post('phone/verify')
  @HttpCode(200)
  async phoneVerify(@Req() req: Request, @Body() body: any) {
    const u = await this.user(req);
    const { rows } = await this.db.query(
      `UPDATE phone_codes SET attempts = attempts + 1 WHERE user_id = $1 AND expires_at > now() AND attempts < 5
       RETURNING code_hash, phone`,
      [u.id],
    );
    if (!rows[0] || rows[0].code_hash !== sha(String(body?.code))) fail(400, 'الرمز غير صحيح أو انتهت صلاحيته');
    try {
      await this.db.query('UPDATE users SET phone = $1 WHERE id = $2', [rows[0].phone, u.id]);
    } catch (e: any) {
      if (e.code === '23505') fail(409, 'هذا الرقم مستعمل');
      throw e;
    }
    await this.db.query('DELETE FROM phone_codes WHERE user_id = $1', [u.id]);
    return { message: 'تم توثيق الهاتف' };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const sid = token(req);
    if (sid) await this.db.query('DELETE FROM sessions WHERE token_hash = $1', [sha(sid)]);
    res.clearCookie('sid');
  }
}
