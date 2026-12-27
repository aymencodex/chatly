import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import type { NextFunction, Request, Response } from 'express';

const SENSITIVE = /^\/auth\/(login|register|verify|password\/(forgot|reset))\/?$/i;

export function harden(app: { use: (...a: any[]) => any; getHttpAdapter: () => any }) {
  const server = app.getHttpAdapter().getInstance();
  server.disable('x-powered-by');
  // خلف Reverse Proxy فقط، وإلا يمكن تزوير عنوان IP
  if (process.env.TRUST_PROXY) server.set('trust proxy', 1);

  // يسمح فقط بالسكربت الموجود في الصفحة، فلا يعمل أي سكربت محقون
  const html = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
  const inline = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'sha256-${createHash('sha256').update(inline).digest('base64')}'`,
    "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:", "media-src 'self' blob:",
    "connect-src 'self' ws: wss:", "worker-src 'self'", "manifest-src 'self'",
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; ');

  const hits = new Map<string, { n: number; until: number }>();
  const over = (key: string, max: number, ms: number) => {
    const now = Date.now();
    if (hits.size > 20_000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
    let h = hits.get(key);
    if (!h || h.until < now) hits.set(key, (h = { n: 0, until: now + ms }));
    return ++h.n > max;
  };

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.set({
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'X-Permitted-Cross-Domain-Policies': 'none',
      'X-DNS-Prefetch-Control': 'off',
      'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
    });
    if (req.path.startsWith('/auth') || req.path.startsWith('/chat')) res.set('Cache-Control', 'no-store');
    if (process.env.NODE_ENV === 'production') res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

    // طلبات التغيير من موقع آخر مرفوضة
    const origin = req.headers.origin;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin) {
      let host = '';
      try { host = new URL(origin).host; } catch {}
      if (host !== req.headers.host) return res.status(403).json({ message: 'مصدر غير مسموح' });
    }
    if (over('all:' + req.ip, 1500, 60_000) || (req.method === 'POST' && SENSITIVE.test(req.path) && over('auth:' + req.ip, 60, 900_000)))
      return res.status(429).json({ message: 'محاولات كثيرة، انتظر 15 دقيقة' });
    next();
  });
}
