// فحص الروابط المشبوهة محلياً (بدون خدمة خارجية) — نفس القواعد مطبقة في الواجهة للتنبيه الفوري
export type LinkLevel = 'safe' | 'suspicious' | 'dangerous';
export interface LinkScan { level: LinkLevel; reasons: string[]; host: string | null }

const SHORTENERS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'cutt.ly', 'rebrand.ly', 'shorturl.at',
  'rb.gy', 'tiny.cc', 'lnkd.in', 'buff.ly', 's.id', 'v.gd', 'shrtco.de', 'bl.ink', 't.ly', 'clck.ru',
]);
const SUSPICIOUS_TLDS = new Set([
  'zip', 'mov', 'top', 'xyz', 'tk', 'ml', 'ga', 'cf', 'gq', 'work', 'click', 'link', 'country', 'kim',
  'men', 'loan', 'download', 'racing', 'win', 'bid', 'stream', 'party', 'review', 'date', 'icu', 'buzz',
  'rest', 'cam', 'surf', 'quest', 'monster', 'cyou', 'sbs', 'lol', 'autos', 'boats', 'homes',
]);
const BRANDS: Record<string, string[]> = {
  chatly: ['chatly-xlun.onrender.com', 'chatly.app', 'chatly.dz', 'chatly.com'],
  whatsapp: ['whatsapp.com', 'wa.me'],
  facebook: ['facebook.com', 'fb.com', 'fb.me', 'messenger.com'],
  instagram: ['instagram.com'],
  google: ['google.com', 'google.dz', 'gmail.com', 'youtube.com', 'youtu.be'],
  gmail: ['gmail.com', 'google.com'],
  paypal: ['paypal.com', 'paypal.me'],
  binance: ['binance.com'],
  steam: ['steampowered.com', 'steamcommunity.com'],
  netflix: ['netflix.com'],
  microsoft: ['microsoft.com', 'live.com', 'office.com', 'outlook.com'],
  outlook: ['outlook.com', 'live.com', 'microsoft.com'],
  apple: ['apple.com', 'icloud.com'],
  icloud: ['icloud.com', 'apple.com'],
  telegram: ['telegram.org', 't.me'],
  tiktok: ['tiktok.com'],
  github: ['github.com'],
  amazon: ['amazon.com', 'amazon.fr', 'amazon.dz'],
  baridimob: ['baridimob.com', 'baridimob.dz'],
  algeriepost: ['algeriepost.dz', 'poste.dz'],
  edahabia: ['edahabia.com', 'edahabia.dz'],
};
const BAIT = /(login|signin|sign-in|verify|verification|account|update|wallet|seed|recover|unlock|confirm|secure|password|bonus|gift|prize|winner|claim|airdrop|kyc|free)/i;

export function normalizeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > 2000) return null;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!u.hostname || u.username || u.password) return null;
  u.hash = '';
  return u.href;
}

export function scanLink(raw: unknown): LinkScan {
  const out: LinkScan = { level: 'safe', reasons: [], host: null };
  const add = (code: string) => { if (!out.reasons.includes(code)) out.reasons.push(code); };
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s || s.length > 4000) { add('invalid'); out.level = 'suspicious'; return out; }
  let u: URL;
  try { u = new URL(s); } catch { add('invalid'); out.level = 'suspicious'; return out; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    add('scheme'); out.level = 'dangerous'; return out;
  }
  const host = u.hostname.toLowerCase().replace(/\.+$/, '');
  out.host = host;
  const danger: string[] = [];
  const soft: string[] = [];
  const authority = s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0];
  if (u.username || u.password || authority.includes('@')) danger.push('creds');
  if (u.protocol === 'http:') soft.push('http');
  const isV4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  const isV6 = host.includes(':') || host.startsWith('[');
  if (isV4 || isV6) danger.push('ip');
  if (host.split('.').some((x) => x.startsWith('xn--'))) danger.push('punycode');
  if (/[^\x00-\x7f]/.test(host)) danger.push('mixed');
  if (u.port && !['80', '443'].includes(u.port)) soft.push('port');
  if (s.length > 180 || host.length > 50) soft.push('long');
  const labels = host.split('.').filter(Boolean);
  if (host.length > 0 && !isV4 && (!host.includes('.') || labels.length > 4)) soft.push('host');
  if ((host.match(/-/g) || []).length >= 4) soft.push('hyphens');
  const bare = host.replace(/^www\./, '');
  if (SHORTENERS.has(bare)) soft.push('shortener');
  const tld = labels[labels.length - 1] || '';
  if (SUSPICIOUS_TLDS.has(tld)) soft.push('tld');
  for (const [brand, official] of Object.entries(BRANDS)) {
    if (!host.includes(brand)) continue;
    const ok = official.some((o) => host === o || host.endsWith('.' + o));
    if (!ok) danger.push('brand');
  }
  if (BAIT.test(u.pathname + u.search)) soft.push('bait');
  if (/(?:^|[?&])(url|redirect|redirect_uri|next|goto|continue|return|link|target)=/i.test(u.search) && /https?%3a|https?:\/\//i.test(u.search)) soft.push('redirect');
  out.reasons.push(...danger, ...soft);
  out.level = danger.length ? 'dangerous' : soft.length ? 'suspicious' : 'safe';
  return out;
}
