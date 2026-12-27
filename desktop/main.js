// غلاف سطح المكتب لـ Chatly (Electron)
// يحمّل الموقع المنشور في نافذة مستقلة. لتغيير العنوان:
//  - ضع ملف chatly.json بجانب الملف التنفيذي: { "url": "https://example.com/app" }
//  - أو متغير البيئة CHATLY_URL
const { app, BrowserWindow, shell, session, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

const DEFAULT_URL = process.env.CHATLY_URL || 'https://chatly-xlun.onrender.com/app';
const OFFLINE = path.join(__dirname, 'offline.html');
let win = null;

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
    },
  });

  win.once('ready-to-show', () => win.show());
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
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.chatly.desktop');
    Menu.setApplicationMenu(buildMenu());

    // السماح بالإشعارات والكاميرا/الميكروفون وكتابة الحافظة داخل التطبيق فقط
    const allowed = new Set(['notifications', 'media', 'clipboard-sanitized-write', 'fullscreen']);
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(allowed.has(permission));
    });
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
    session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => callback({}));

    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
