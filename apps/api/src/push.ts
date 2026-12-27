import { Inject, Injectable } from '@nestjs/common';
import {
  createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign as cryptoSign,
} from 'crypto';
import { Db, DB } from './auth';

const b64u = (b: Buffer) => b.toString('base64url');
const unb64u = (s: string) => Buffer.from(s, 'base64url');
const hmac = (key: Buffer, data: Buffer | string) => createHmac('sha256', key).update(data).digest();
const hkdfExpand = (prk: Buffer, info: Buffer, len: number) => {
  let out = Buffer.alloc(0);
  let t = Buffer.alloc(0);
  let i = 1;
  while (out.length < len) {
    t = hmac(prk, Buffer.concat([t, info, Buffer.from([i++])]));
    out = Buffer.concat([out, t]);
  }
  return out.subarray(0, len);
};

// Web Push (RFC 8291 + VAPID RFC 8292) بدون أي مكتبات خارجية — يعمل على iPhone PWA وأندرويد وكروم
@Injectable()
export class PushService {
  private keys: { pub: string; priv: string } | null = null;

  constructor(@Inject(DB) private db: Db) {}

  async vapid(): Promise<{ pub: string; priv: string }> {
    if (this.keys) return this.keys;
    const envPub = process.env.VAPID_PUBLIC_KEY;
    const envPriv = process.env.VAPID_PRIVATE_KEY;
    if (envPub && envPriv) return (this.keys = { pub: envPub, priv: envPriv });
    const { rows } = await this.db.query("SELECT k, v FROM kv WHERE k IN ('vapid_pub','vapid_priv')");
    const map = Object.fromEntries(rows.map((r) => [r.k, r.v]));
    if (map.vapid_pub && map.vapid_priv) return (this.keys = { pub: map.vapid_pub, priv: map.vapid_priv });
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    const pub = b64u(ecdh.getPublicKey(null, 'uncompressed') as Buffer);
    const priv = b64u(ecdh.getPrivateKey());
    await this.db.query("INSERT INTO kv(k, v) VALUES('vapid_pub', $1) ON CONFLICT (k) DO NOTHING", [pub]);
    await this.db.query("INSERT INTO kv(k, v) VALUES('vapid_priv', $1) ON CONFLICT (k) DO NOTHING", [priv]);
    const again = await this.db.query("SELECT k, v FROM kv WHERE k IN ('vapid_pub','vapid_priv')");
    const m2 = Object.fromEntries(again.rows.map((r) => [r.k, r.v]));
    return (this.keys = { pub: m2.vapid_pub, priv: m2.vapid_priv });
  }

  async subscribe(userId: string, sub: any) {
    const endpoint = String(sub?.endpoint ?? '');
    const p256dh = String(sub?.keys?.p256dh ?? '');
    const auth = String(sub?.keys?.auth ?? '');
    if (!/^https:\/\/[^\s]{10,1000}$/.test(endpoint)) throw new Error('bad endpoint');
    if (!/^[A-Za-z0-9_-]{40,200}={0,2}$/.test(p256dh) || !/^[A-Za-z0-9_-]{10,100}={0,2}$/.test(auth)) throw new Error('bad keys');
    await this.db.query(
      `INSERT INTO push_subs(endpoint, user_id, p256dh, auth) VALUES($1, $2, $3, $4)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = $2, p256dh = $3, auth = $4`,
      [endpoint, userId, p256dh, auth],
    );
  }

  async unsubscribe(userId: string, endpoint: string) {
    await this.db.query('DELETE FROM push_subs WHERE user_id = $1 AND endpoint = $2', [userId, String(endpoint ?? '')]);
  }

  private async encrypt(p256dh: string, authSecret: string, payload: Buffer) {
    const ua = unb64u(p256dh);
    const auth = unb64u(authSecret);
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    const asPub = ecdh.getPublicKey(null, 'uncompressed') as Buffer;
    const shared = ecdh.computeSecret(ua);
    // RFC 8291: IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info\0" || ua_public || as_public, 32)
    const prkKey = hmac(auth, shared);
    const ikm = hkdfExpand(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub]), 32);
    const salt = randomBytes(16);
    const prk = hmac(salt, ikm);
    const cek = hkdfExpand(prk, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
    const nonce = hkdfExpand(prk, Buffer.from('Content-Encoding: nonce\0'), 12);
    const cipher = createCipheriv('aes-128-gcm', cek, nonce);
    const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
    const rs = Buffer.alloc(4);
    rs.writeUInt32BE(4096);
    return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, body]);
  }

  private async jwt(endpoint: string, keys: { pub: string; priv: string }) {
    const aud = new URL(endpoint).origin;
    const header = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const payload = b64u(Buffer.from(JSON.stringify({
      aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: process.env.VAPID_SUBJECT || 'mailto:admin@chatly.app',
    })));
    const input = `${header}.${payload}`;
    const pub = unb64u(keys.pub);
    const key = createPrivateKey({
      key: { kty: 'EC', crv: 'P-256', d: keys.priv, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
      format: 'jwk',
    });
    const sig = cryptoSign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' });
    return `vapid t=${input}.${b64u(sig)}, k=${keys.pub}`;
  }

  async send(userId: string, payload: unknown, urgency = 'high') {
    const { rows } = await this.db.query('SELECT endpoint, p256dh, auth FROM push_subs WHERE user_id = $1', [userId]);
    if (!rows.length) return 0;
    const keys = await this.vapid();
    const text = JSON.stringify(payload);
    let sent = 0;
    for (const s of rows) {
      try {
        const body = await this.encrypt(s.p256dh, s.auth, Buffer.from(text));
        const auth = await this.jwt(s.endpoint, keys);
        const r = await fetch(s.endpoint, {
          method: 'POST',
          headers: {
            TTL: '3600', Urgency: urgency, 'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream', Authorization: auth,
          },
          body,
          signal: AbortSignal.timeout(10_000),
        });
        if (r.status === 404 || r.status === 410) await this.db.query('DELETE FROM push_subs WHERE endpoint = $1', [s.endpoint]);
        else if (r.ok) sent++;
      } catch {
        // نتجاهل فشل جهاز واحد ولا نعطل بقية الأجهزة
      }
    }
    return sent;
  }
}
