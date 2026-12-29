import type { Db } from './auth';

// Synced user settings (appearance, delivery mode, notification focus, privacy).
export type Settings = typeof DEFAULT_SETTINGS;

const WALLPAPERS = ['aurora', 'midnight', 'ocean', 'sunset', 'forest', 'rose', 'mesh', 'plain'];
const MODES = ['system', 'dark', 'light'];
const DENSITY = ['comfortable', 'compact'];
const DELIVERY = ['readable', 'e2e'];
const VISIBLE = ['everyone', 'friends', 'nobody'];
const LANGS = ['ar', 'en', 'fr'];

export const DEFAULT_SETTINGS = {
  theme: 'system' as string,
  accent: '#4c7dff',
  accent2: '#7c5cff',
  blur: 28,
  glow: 0.6,
  density: 'comfortable',
  wallpaper: 'aurora',
  chatWallpaper: '',
  motion: true,
  adaptive: true,
  deliveryMode: 'readable',
  focus: {
    dnd: false,
    quietStart: '',
    quietEnd: '',
    tzOffset: 0,
    muteGroups: false,
    muteChannels: false,
    importantOnly: false,
  },
  privacy: {
    lastSeen: 'everyone',
    online: true,
    readReceipts: true,
    profilePhoto: 'everyone',
    phoneSearch: false,
  },
  translate: { target: 'ar' },
  notifications: { sound: true, preview: true },
};

const clamp = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const pickStr = (v: unknown, allowed: string[], fallback: string) => (typeof v === 'string' && allowed.includes(v) ? v : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const hhmm = (v: unknown, fallback: string) => {
  if (typeof v !== 'string') return fallback;
  const s = v.trim();
  if (!s) return '';
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : fallback;
};
const hexColor = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : fallback);

// Deep-sanitizes a patch against the defaults; unknown keys are dropped.
export function cleanSettings(patch: any, cur: Settings): Settings {
  const p = patch && typeof patch === 'object' ? patch : {};
  const c = cur && typeof cur === 'object' ? cur : DEFAULT_SETTINGS;
  const f = p.focus && typeof p.focus === 'object' ? p.focus : {};
  const cf = c.focus || DEFAULT_SETTINGS.focus;
  const pv = p.privacy && typeof p.privacy === 'object' ? p.privacy : {};
  const cp = c.privacy || DEFAULT_SETTINGS.privacy;
  const tr = p.translate && typeof p.translate === 'object' ? p.translate : {};
  const ct = c.translate || DEFAULT_SETTINGS.translate;
  const nt = p.notifications && typeof p.notifications === 'object' ? p.notifications : {};
  const cn = c.notifications || DEFAULT_SETTINGS.notifications;

  const chatWp = typeof p.chatWallpaper === 'string'
    ? (p.chatWallpaper && /^[a-z0-9_-]{1,24}$/i.test(p.chatWallpaper) ? p.chatWallpaper : '')
    : (typeof c.chatWallpaper === 'string' ? c.chatWallpaper : '');
  const tz = Math.round(clamp(f.tzOffset !== undefined ? f.tzOffset : cf.tzOffset, -840, 840, 0) / 15) * 15;

  return {
    theme: pickStr(p.theme, MODES, pickStr(c.theme, MODES, 'system')),
    accent: hexColor(p.accent !== undefined ? p.accent : c.accent, DEFAULT_SETTINGS.accent),
    accent2: hexColor(p.accent2 !== undefined ? p.accent2 : c.accent2, DEFAULT_SETTINGS.accent2),
    blur: Math.round(clamp(p.blur !== undefined ? p.blur : c.blur, 0, 48, DEFAULT_SETTINGS.blur)),
    glow: Math.round(clamp(p.glow !== undefined ? p.glow : c.glow, 0, 1, DEFAULT_SETTINGS.glow) * 100) / 100,
    density: pickStr(p.density, DENSITY, pickStr(c.density, DENSITY, 'comfortable')),
    wallpaper: pickStr(p.wallpaper, WALLPAPERS, pickStr(c.wallpaper, WALLPAPERS, 'aurora')),
    chatWallpaper: chatWp,
    motion: bool(p.motion, bool(c.motion, true)),
    adaptive: bool(p.adaptive, bool(c.adaptive, true)),
    deliveryMode: pickStr(p.deliveryMode, DELIVERY, pickStr(c.deliveryMode, DELIVERY, 'readable')),
    focus: {
      dnd: bool(f.dnd, cf.dnd),
      quietStart: hhmm(f.quietStart, cf.quietStart),
      quietEnd: hhmm(f.quietEnd, cf.quietEnd),
      tzOffset: tz,
      muteGroups: bool(f.muteGroups, cf.muteGroups),
      muteChannels: bool(f.muteChannels, cf.muteChannels),
      importantOnly: bool(f.importantOnly, cf.importantOnly),
    },
    privacy: {
      lastSeen: pickStr(pv.lastSeen, VISIBLE, cp.lastSeen),
      online: bool(pv.online, cp.online),
      readReceipts: bool(pv.readReceipts, cp.readReceipts),
      profilePhoto: pickStr(pv.profilePhoto, VISIBLE, cp.profilePhoto),
      phoneSearch: bool(pv.phoneSearch, cp.phoneSearch),
    },
    translate: { target: pickStr(tr.target, LANGS, pickStr(ct.target, LANGS, 'ar')) },
    notifications: {
      sound: bool(nt.sound, cn.sound),
      preview: bool(nt.preview, cn.preview),
    },
  };
}

export async function loadSettings(db: Db, userId: string): Promise<Settings> {
  const { rows } = await db.query('SELECT data FROM user_settings WHERE user_id = $1', [userId]);
  let stored: any = {};
  if (rows[0]?.data) {
    stored = typeof rows[0].data === 'string' ? (() => { try { return JSON.parse(rows[0].data); } catch { return {}; } })() : rows[0].data;
  }
  return cleanSettings(stored || {}, DEFAULT_SETTINGS);
}

// Whether `now` falls inside the configured quiet-hours window (handles overnight ranges).
export function inQuietHours(focus: { quietStart?: string; quietEnd?: string; tzOffset?: number } | null | undefined, now = new Date()): boolean {
  const s = focus?.quietStart || '';
  const e = focus?.quietEnd || '';
  if (!/^\d{2}:\d{2}$/.test(s) || !/^\d{2}:\d{2}$/.test(e) || s === e) return false;
  const tz = Number(focus?.tzOffset) || 0;
  const mins = (now.getUTCHours() * 60 + now.getUTCMinutes() + tz + 1440) % 1440;
  const a = Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const b = Number(e.slice(0, 2)) * 60 + Number(e.slice(3, 5));
  return a < b ? mins >= a && mins < b : mins >= a || mins < b;
}

// Decides whether an offline push is allowed for a recipient and whether it may show a preview.
// ctx.conv uses the same keys as chat_prefs (peer username for direct chats, 'g:<id>' for groups/channels).
export async function notifyPolicy(db: Db, userId: string, ctx: { kind: 'direct' | 'group' | 'channel'; conv?: string }): Promise<{ allowed: boolean; preview: boolean }> {
  const s = await loadSettings(db, userId);
  const f = s.focus;
  let allowed = true;
  if (f.dnd || inQuietHours(f, new Date())) allowed = false;
  let important = false;
  let muted = false;
  if (ctx.conv) {
    const { rows } = await db.query('SELECT muted, important FROM chat_prefs WHERE user_id = $1 AND conv = $2', [userId, ctx.conv]);
    important = !!rows[0]?.important;
    muted = !!rows[0]?.muted;
  }
  if (ctx.kind === 'group' && f.muteGroups && !important) allowed = false;
  if (ctx.kind === 'channel' && f.muteChannels && !important) allowed = false;
  if (f.importantOnly && ctx.conv && !important) allowed = false;
  if (muted && !important) allowed = false;
  return { allowed, preview: s.notifications.preview !== false };
}
