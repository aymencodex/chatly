// غلاف سطح المكتب لـ Chatly (Electron)
// يحمّل الموقع المنشور في نافذة مستقلة. لتغيير العنوان:
//  - ضع ملف chatly.json بجانب الملف التنفيذي: { "url": "https://example.com/app" }
//  - أو متغير البيئة CHATLY_URL
const { app, BrowserWindow, shell, session, Menu, Tray, nativeImage, ipcMain, Notification, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');

const DEFAULT_URL = process.env.CHATLY_URL || 'https://chatly-xlun.onrender.com/app';
const OFFLINE = path.join(__dirname, 'offline.html');
let win = null;
let tray = null;
let quitting = false;
let ringTimer = null;
let ringTitle = '';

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

  win.loadURL(serverUrl());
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

  app.on('before-quit', () => {
    quitting = true;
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
      { type: 'separator' },
      { label: 'خروج', click: () => { quitting = true; app.quit(); } },
    ]));
    tray.on('click', () => showWindow());
    tray.on('double-click', () => showWindow());
  } catch {}
}
