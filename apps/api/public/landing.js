// تحسينات بسيطة للصفحة التعريفية (بدون مكتبات)
(() => {
  const year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());

  const header = document.querySelector('.site-header');
  if (header) {
    const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  const items = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) {
    items.forEach((el) => el.classList.add('in'));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          io.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.08 },
  );
  items.forEach((el) => io.observe(el));

  // بصمات SHA-256 وأحجام الملفات من /version (تتحدث تلقائياً مع كل إصدار)
  fetch('/version', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((v) => {
      const f = v && v.files;
      if (!f) return;
      const text = (id, value) => {
        const el = document.getElementById(id);
        if (el && value) el.textContent = value;
      };
      if (f.windows) {
        text('sha-win', f.windows.sha256);
        text('win-ver', 'الإصدار ' + f.windows.version);
        if (f.windows.size) text('win-size', (f.windows.size / (1024 * 1024)).toFixed(1) + ' MB');
      }
      if (f.android) {
        text('sha-apk', f.android.sha256);
        text('apk-ver', 'الإصدار ' + f.android.version);
        if (f.android.size) text('apk-size', Math.round(f.android.size / 1024) + ' KB');
      }
    })
    .catch(() => {});
})();
