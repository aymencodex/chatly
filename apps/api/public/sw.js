// Chatly Service Worker: PWA offline shell + Web Push (يعمل على آيفون PWA وأندرويد وكروم)
const CACHE = 'chatly-v1.6.0';
const SHELL = ['/app', '/e2e.js', '/v2.css', '/v2.js', '/logo.png', '/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // طلبات API لا تُخزَّن أبداً
  if (/^\/(auth|chat|media)\//.test(url.pathname) || url.pathname === '/health') return;

  // الصفحة الرئيسية: الشبكة أولاً ثم النسخة المخزنة عند انقطاع الإنترنت
  if (req.mode === 'navigate' || url.pathname === '/app' || url.pathname.startsWith('/join/') || url.pathname.startsWith('/id/')) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put('/app', res.clone())).catch(() => {});
        return res;
      }).catch(() => caches.match('/app').then((r) => r || new Response('<h1 dir="rtl">Chatly غير متصل</h1>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))),
    );
    return;
  }

  // ملفات ثابتة: cache-first مع تحديث في الخلفية
  if (/\.(js|css|png|ico|webmanifest)$/.test(url.pathname) || SHELL.includes(url.pathname)) {
    event.respondWith(
      caches.match(req).then((hit) => {
        const net = fetch(req).then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone())).catch(() => {});
          return res;
        }).catch(() => hit);
        return hit || net;
      }),
    );
  }
});

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data ? event.data.text() : '' }; }
  const isCall = d.type === 'call' || d.type === 'call-missed';
  const title = d.title || 'Chatly';
  const options = {
    body: d.body || 'لديك إشعار جديد',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: d.tag || d.type || 'chatly',
    renotify: true,
    requireInteraction: isCall,
    vibrate: isCall ? [400, 200, 400, 200, 400] : [120, 80, 120],
    data: { url: d.url || '/app', from: d.from || '', type: d.type || '' },
    actions: isCall ? [{ action: 'open', title: 'فتح' }, { action: 'close', title: 'إغلاق' }] : [],
  };
  event.waitUntil((async () => {
    // إذا كان التطبيق مفتوحاً في foreground نترك للصفحة إظهار التنبيه الداخلي
    try {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const visible = clients.some((c) => c.visibilityState === 'visible' && c.focused);
      if (visible && d.type === 'message') return;
    } catch {}
    await self.registration.showNotification(title, options);
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'close') return;
  const target = (event.notification.data && event.notification.data.url) || '/app';
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of clients) {
      try {
        await c.focus();
        if (target === '/app') c.postMessage({ type: 'open-chat', data: event.notification.data || {} });
        else c.navigate(target);
        return;
      } catch {}
    }
    await self.clients.openWindow(target);
  })());
});
