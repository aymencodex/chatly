// غلاف سطح المكتب لـ Chatly (Electron)
// يحمّل الموقع المنشور في نافذة مستقلة. لتغيير العنوان:
//  - ضع ملف chatly.json بجانب الملف التنفيذي: { "url": "https://example.com/app" }
//  - أو متغير البيئة CHATLY_URL
const { app, BrowserWindow, shell, session, Menu, Tray, nativeImage, ipcMain, Notification, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { pipeline } = require('stream');

const DEFAULT_URL = process.env.CHATLY_URL || 'https://chatly-xlun.onrender.com/app';
const OFFLINE = path.join(__dirname, 'offline.html');
let win = null;
let tray = null;
let quitting = false;
let ringTimer = null;
let ringTitle = '';

// ---------- التحديث التلقائي داخل التطبيق ----------
let updateInfo = null; // { version, url, sha256, size }
let updateFilePath = '';
let installingUpdate = false;
let updateChecking = false;
let updateDownloading = false;
let updateTimer = null;
let updateState = { state: 'idle', current: app.getVersion(), version: null, percent: 0, error: null, size: 0 };

function configDir() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;
  return path.dirname(app.getPath('exe'));
}

function serverUrl() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(configDir(), 'chatly.json'), 'utf8'));
    if (typeof cfg.url === 'string' && /^https?:\/\//i.test(cfg.url)) return cfg.url;
  } catch {}
  return DEFAULT_URL;
}

function sameOrigin(a, b) {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

function buildMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Chatly',
      submenu: [
        { label: 'تحديث', role: 'reload' },
        { label: 'تكبير', role: 'zoomIn' },
        { label: 'تصغير', role: 'zoomOut' },
        { label: 'الحجم الطبيعي', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'ملء الشاشة', role: 'togglefullscreen' },
        { type: 'separator' },
        { label: 'التحقق من التحديثات', click: () => checkForUpdates(true) },
        { type: 'separator' },
        { label: 'خروج', role: 'quit' },
      ],
    },
    {
      label: 'تعديل',
      submenu: [
        { label: 'تراجع', role: 'undo' },
        { label: 'إعادة', role: 'redo' },
        { type: 'separator' },
        { label: 'قص', role: 'cut' },
        { label: 'نسخ', role: 'copy' },
        { label: 'لصق', role: 'paste' },
        { label: 'تحديد الكل', role: 'selectAll' },
      ],
    },
  ]);
}

function loadOffline(url, message) {
  if (!win || win.isDestroyed()) return;
  win.loadFile(OFFLINE, { query: { url: url || DEFAULT_URL, err: message || '' } });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 840,
    minWidth: 920,
    minHeight: 600,
    backgroundColor: '#0f1420',
    title: 'Chatly',
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false,
    },
  });

  win.once('ready-to-show', () => win.show());
  win.on('focus', () => {
    if (win && !win.isDestroyed()) win.flashFrame(false);
  });
  // الإغلاق (X) يُخفي النافذة إلى شريط النظام بدل إنهاء التطبيق،
  // حتى تستمر الإشعارات والمكالمات بالوصول. الخروج الحقيقي من قائمة الشريط.
  win.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => {
    win = null;
  });

  const wc = win.webContents;

  // الروابط الخارجية تُفتح في المتصفح
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  wc.on('will-navigate', (event, url) => {
    const current = wc.getURL();
    // الصفحة المحلية (offline) مسموح لها الانتقال إلى أي عنوان http(s)
    if (!current || current.startsWith('file://')) return;
    if (sameOrigin(url, current)) return;
    if (/^https?:\/\//i.test(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  wc.on('did-fail-load', (_event, code, desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = إلغاء مقصود
    if (validatedURL.startsWith('file://')) return;
    loadOffline(validatedURL, `${desc} (${code})`);
  });

  wc.on('did-finish-load', () => {
    try {
      wc.send('chatly:update', updateState);
    } catch {}
  });

  win.loadURL(serverUrl());
}

// ---------- محرك التحديث التلقائي: فحص /version ثم تنزيل EXE والتحقق من SHA-256 وتثبيته ----------

function compareVersions(a, b) {
  const x = String(a || '').split('.').map((n) => parseInt(n, 10) || 0);
  const y = String(b || '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  }
  return 0;
}

function sendUpdateState(patch) {
  updateState = { ...updateState, ...patch, current: app.getVersion() };
  try {
    if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
      win.webContents.send('chatly:update', updateState);
    }
  } catch {}
}

function updateDir() {
  const dir = path.join(app.getPath('userData'), 'updates');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {}
  return dir;
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('error', reject);
    s.on('data', (d) => h.update(d));
    s.on('end', () => resolve(h.digest('hex')));
  });
}

// يسمح فقط بـ HTTPS (أو localhost للاختبار) ويتابع التحويلات
function requestStream(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(url);
    } catch {
      return reject(new Error('bad-url'));
    }
    const httpsOk = u.protocol === 'https:';
    const localOk = u.protocol === 'http:' && /^(127\.0\.0\.1|localhost)$/i.test(u.hostname);
    if (!httpsOk && !localOk) return reject(new Error('insecure-url'));
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.get(u, { headers: { 'User-Agent': 'ChatlyDesktop/' + app.getVersion() } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 5) {
        res.resume();
        const next = new URL(res.headers.location, u).toString();
        requestStream(next, redirects + 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('http-' + res.statusCode));
      }
      resolve(res);
    });
    req.setTimeout(45000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

function notifyUpdateReady(version) {
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({
      title: 'Chatly',
      body: 'اكتمل تنزيل التحديث ' + version + ' — افتح التطبيق واضغط «تحديث الآن»',
      icon: path.join(__dirname, 'icon.ico'),
    });
    n.on('click', () => showWindow());
    n.show();
  } catch {}
}

async function checkForUpdates(manual = false) {
  if (!app.isPackaged) {
    sendUpdateState({ state: 'error', error: 'not-packaged', version: null });
    return;
  }
  if (installingUpdate || ['downloading', 'verifying', 'installing'].includes(updateState.state)) return;
  if (updateState.state === 'ready') {
    if (manual) sendUpdateState({ state: 'ready' });
    return;
  }
  if (updateChecking) return;
  updateChecking = true;
  updateInfo = null;
  updateFilePath = '';
  try {
    const origin = new URL(serverUrl()).origin;
    if (!/^https:\/\//i.test(origin)) throw new Error('insecure-url');
    const res = await fetch(origin + '/version?t=' + Date.now(), {
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error('http-' + res.status);
    const data = await res.json();
    const info = (data.files && data.files.windows) || {};
    const remoteVersion = info.version || data.windows || data.version;
    if (!remoteVersion || compareVersions(remoteVersion, app.getVersion()) <= 0) {
      updateInfo = null;
      updateFilePath = '';
      sendUpdateState({ state: 'uptodate', version: null, percent: 0, error: null, size: 0 });
      return;
    }
    const url = new URL(info.url || '/download/windows', origin).toString();
    // التحديث يجب أن يأتي من نفس خادم Chatly عبر HTTPS فقط
    if (!/^https:\/\//i.test(url) || new URL(url).origin !== origin || !info.sha256) throw new Error('insecure-update');
    updateInfo = {
      version: remoteVersion,
      url,
      sha256: String(info.sha256),
      size: Number(info.size) || 0,
    };
    sendUpdateState({ state: 'available', version: remoteVersion, percent: 0, error: null, size: updateInfo.size });
    // التنزيل يبدأ تلقائياً دون أن يضطر المستخدم لتحميل أي شيء يدوياً
    await downloadUpdate();
  } catch (e) {
    sendUpdateState({ state: 'error', error: String((e && e.message) || e), version: null });
  } finally {
    updateChecking = false;
  }
}

async function downloadUpdate() {
  if (!updateInfo || updateDownloading) return;
  updateDownloading = true;
  const { version, url, sha256, size } = updateInfo;
  const dir = updateDir();
  const dest = path.join(dir, 'Chatly-Windows-' + version.replace(/[^0-9A-Za-z._-]/g, '') + '.exe');
  try {
    // ملف سبق تنزيله والتحقق من بصمته
    if (fs.existsSync(dest) && (await sha256File(dest)) === sha256.toLowerCase()) {
      updateFilePath = dest;
      sendUpdateState({ state: 'ready', version, percent: 100, error: null });
      return;
    }
    const part = dest + '.part';
    try {
      fs.unlinkSync(part);
    } catch {}
    sendUpdateState({ state: 'downloading', version, percent: 0, error: null, size });
    const res = await requestStream(url);
    const total = Number(res.headers['content-length']) || size || 0;
    let received = 0;
    let lastSent = 0;
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(part);
      res.on('data', (chunk) => {
        received += chunk.length;
        const pct = total ? Math.min(99, Math.floor((received / total) * 100)) : 0;
        const now = Date.now();
        if (now - lastSent > 200) {
          lastSent = now;
          sendUpdateState({ state: 'downloading', version, percent: pct });
        }
      });
      pipeline(res, out, (err) => (err ? reject(err) : resolve()));
    });
    sendUpdateState({ state: 'verifying', version, percent: 100 });
    const gotHash = await sha256File(part);
    const gotSize = fs.statSync(part).size;
    if (gotHash !== sha256.toLowerCase() || (size && gotSize !== size)) {
      try {
        fs.unlinkSync(part);
      } catch {}
      throw new Error('checksum-mismatch');
    }
    try {
      fs.unlinkSync(dest);
    } catch {}
    fs.renameSync(part, dest);
    updateFilePath = dest;
    sendUpdateState({ state: 'ready', version, percent: 100, error: null });
    notifyUpdateReady(version);
  } catch (e) {
    sendUpdateState({ state: 'error', error: String((e && e.message) || e), version, percent: 0 });
  } finally {
    updateDownloading = false;
  }
}

function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

// PowerShell مساعد ينتظر خروج التطبيق ثم يستبدل ملف EXE بالنسخة الجديدة ويعيد تشغيله
function spawnUpdateHelper(relaunch) {
  if (!updateFilePath || !fs.existsSync(updateFilePath) || !app.isPackaged) return false;
  try {
    const log = path.join(updateDir(), 'update.log');
    // في نسخة portable يعمل التطبيق من مجلد مؤقت، لذا يجب استبدال ملف EXE الأصلي نفسه
    const targetExe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    const lines = [
      "$ErrorActionPreference = 'SilentlyContinue'",
      'Start-Sleep -Milliseconds 300',
      '$p = Get-Process -Id ' + process.pid + ' -ErrorAction SilentlyContinue',
      'if ($p) { try { $p.WaitForExit(60000) | Out-Null } catch {} }',
      'Start-Sleep -Milliseconds 900',
      '$src = ' + psQuote(updateFilePath),
      '$dst = ' + psQuote(targetExe),
      '$log = ' + psQuote(log),
      '$ok = $false',
      'for ($i = 0; $i -lt 120; $i++) {',
      '  if (-not (Test-Path -LiteralPath $src)) { break }',
      '  try { Copy-Item -LiteralPath $src -Destination $dst -Force -ErrorAction Stop; $ok = $true; break } catch { Start-Sleep -Milliseconds 500 }',
      '}',
      "if ($ok) { Add-Content -LiteralPath $log -Value ((Get-Date -Format o) + ' updated to " + String((updateInfo && updateInfo.version) || 'new').replace(/[^0-9A-Za-z._-]/g, '') + "'); Remove-Item -LiteralPath $src -Force -ErrorAction SilentlyContinue }",
      "else { Add-Content -LiteralPath $log -Value ((Get-Date -Format o) + ' copy failed')" + (relaunch ? '; Start-Process -FilePath $src' : '') + ' }',
      relaunch ? 'if ($ok) { Start-Process -FilePath $dst }' : '',
    ].filter(Boolean);
    const encoded = Buffer.from(lines.join('\n'), 'utf16le').toString('base64');
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      { detached: true, stdio: 'ignore', windowsHide: true },
    );
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function installUpdateNow() {
  if (installingUpdate || updateState.state !== 'ready' || !updateFilePath) return;
  installingUpdate = true;
  sendUpdateState({ state: 'installing' });
  const started = spawnUpdateHelper(true);
  if (!started) {
    installingUpdate = false;
    sendUpdateState({ state: 'error', version: updateInfo && updateInfo.version, error: 'helper-failed' });
    return;
  }
  quitting = true;
  setTimeout(() => app.quit(), 450);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showWindow();
  });

  // الضغط على إشعار أو أي طلب من الصفحة لإظهار النافذة
  ipcMain.on('chatly:focus', () => showWindow());

  // إصدار التطبيق (يُقرأ من package.json)
  ipcMain.on('chatly:version', (event) => {
    event.returnValue = app.getVersion();
  });

  // رنين المكالمات الواردة: إظهار النافذة وتركيزها + صوت متكرر + وميض شريط المهام
  ipcMain.on('chatly:ring', (_event, on, name) => {
    if (on) startRing(String(name || ''));
    else stopRing();
  });

  // إشعارات نظام (رسائل/مكالمات) تظهر حتى لو كانت النافذة مخفية
  ipcMain.on('chatly:notify', (_event, title, body) => {
    try {
      if (!Notification.isSupported()) return;
      const n = new Notification({
        title: String(title || 'Chatly').slice(0, 80),
        body: String(body || '').slice(0, 300),
        icon: path.join(__dirname, 'icon.ico'),
      });
      n.on('click', () => showWindow());
      n.show();
    } catch {}
  });

  // التحديث التلقائي: حالة التحديث، فحص يدوي، إعادة تنزيل، تثبيت الآن
  ipcMain.on('chatly:update-state', (event) => {
    event.returnValue = updateState;
  });
  ipcMain.on('chatly:update-check', () => {
    checkForUpdates(true);
  });
  ipcMain.on('chatly:update-download', () => {
    if (installingUpdate || ['downloading', 'verifying', 'installing'].includes(updateState.state)) return;
    if (updateState.state === 'ready') {
      sendUpdateState({ state: 'ready' });
      return;
    }
    if (updateInfo) downloadUpdate();
    else checkForUpdates(true);
  });
  ipcMain.on('chatly:update-install', () => {
    installUpdateNow();
  });

  app.on('before-quit', () => {
    quitting = true;
    // لو نزّل المستخدم التحديث ثم خرج من التطبيق: يُستبدل الملف ويشتغل الإصدار الجديد في المرة القادمة
    if (!installingUpdate && updateState.state === 'ready' && updateFilePath && fs.existsSync(updateFilePath)) {
      installingUpdate = true;
      spawnUpdateHelper(false);
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.chatly.desktop');
    Menu.setApplicationMenu(buildMenu());

    // السماح بالإشعارات والكاميرا/الميكروفون ومشاركة الشاشة وكتابة الحافظة داخل التطبيق فقط
    const allowed = new Set(['notifications', 'media', 'display-capture', 'clipboard-sanitized-write', 'fullscreen']);
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(allowed.has(permission));
    });
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
    // مشاركة الشاشة: نلتقط الشاشة الرئيسية تلقائياً (أول مصدر) عند طلب الصفحة
    session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
      desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })
        .then((sources) => {
          const screen = sources.find((s) => s.id.startsWith('screen:')) || sources[0];
          if (screen) callback({ video: screen });
          else callback({});
        })
        .catch(() => callback({}));
    });

    createWindow();
    createTray();

    // فحص التحديث تلقائياً عند الإقلاع وكل ساعتين
    setTimeout(() => checkForUpdates(false), 4000);
    updateTimer = setInterval(() => checkForUpdates(false), 2 * 60 * 60 * 1000);

    app.on('activate', () => {
      showWindow();
    });
  });

  // لا ننهي التطبيق عند إغلاق النافذة: يبقى في شريط النظام
  app.on('window-all-closed', () => {
    // يبقى شغالاً في الخلفية حتى يختار المستخدم "خروج" من شريط النظام
  });
}

function showWindow() {
  if (!win || win.isDestroyed()) {
    if (app.isReady()) createWindow();
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function startRing(name) {
  stopRing();
  try {
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      // إظهار النافذة فوق كل شيء لحظة ورود المكالمة لضمان التركيز التلقائي على Windows
      win.setAlwaysOnTop(true, 'screen-saver');
      win.show();
      win.focus();
      setTimeout(() => {
        try {
          if (win && !win.isDestroyed()) win.setAlwaysOnTop(false);
        } catch {}
      }, 1200);
      win.flashFrame(true);
      ringTitle = name ? `Chatly — مكالمة واردة من ${name}` : 'Chatly — مكالمة واردة';
      win.setTitle(ringTitle);
    }
  } catch {}
  const beep = () => {
    try {
      shell.beep();
    } catch {}
  };
  beep();
  ringTimer = setInterval(() => {
    beep();
    setTimeout(beep, 320);
  }, 2400);
}

function stopRing() {
  if (ringTimer) {
    clearInterval(ringTimer);
    ringTimer = null;
  }
  ringTitle = '';
  try {
    if (win && !win.isDestroyed()) {
      win.setTitle('Chatly');
      win.flashFrame(false);
      win.setAlwaysOnTop(false);
    }
  } catch {}
}

function createTray() {
  try {
    if (tray) return;
    const iconPath = path.join(__dirname, 'icon.ico');
    const image = nativeImage.createFromPath(iconPath);
    tray = new Tray(image.isEmpty() ? iconPath : image);
    tray.setToolTip('Chatly — الإشعارات والمكالمات شغالة في الخلفية');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'فتح Chatly', click: () => showWindow() },
      { label: 'التحقق من التحديثات', click: () => { showWindow(); checkForUpdates(true); } },
      { type: 'separator' },
      { label: 'خروج', click: () => { quitting = true; app.quit(); } },
    ]));
    tray.on('click', () => showWindow());
    tray.on('double-click', () => showWindow());
  } catch {}
}
