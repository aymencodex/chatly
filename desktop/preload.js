// جسر آمن بين صفحة Chatly (المستضافة) وتطبيق سطح المكتب
// يتيح إظهار النافذة عند الضغط على إشعار النظام، رنين المكالمات، وتحديث التطبيق تلقائياً.
const { contextBridge, ipcRenderer } = require('electron');

let version = '';
try {
  version = ipcRenderer.sendSync('chatly:version');
} catch {}

const updateListeners = [];
ipcRenderer.on('chatly:update', (_event, state) => {
  for (const cb of updateListeners) {
    try {
      cb(state);
    } catch {}
  }
});

contextBridge.exposeInMainWorld('chatlyDesktop', {
  version: String(version || ''),
  focus: () => {
    try {
      ipcRenderer.send('chatly:focus');
    } catch {}
  },
  // إشعار نظام حقيقي من العملية الرئيسية (يشتغل والنافذة مخفية في شريط النظام)
  notify: (title, body) => {
    try {
      ipcRenderer.send('chatly:notify', String(title || 'Chatly'), String(body || ''));
    } catch {}
  },
  // رنين المكالمة الواردة: on=true مع اسم المتصل، أو false لإيقاف الرنين
  ring: (on, name) => {
    try {
      ipcRenderer.send('chatly:ring', !!on, String(name || ''));
    } catch {}
  },
  // التحديث التلقائي داخل التطبيق
  updateState: () => {
    try {
      return ipcRenderer.sendSync('chatly:update-state');
    } catch {
      return null;
    }
  },
  checkUpdate: () => {
    try {
      ipcRenderer.send('chatly:update-check');
    } catch {}
  },
  downloadUpdate: () => {
    try {
      ipcRenderer.send('chatly:update-download');
    } catch {}
  },
  installUpdate: () => {
    try {
      ipcRenderer.send('chatly:update-install');
    } catch {}
  },
  onUpdate: (cb) => {
    if (typeof cb !== 'function') return;
    updateListeners.push(cb);
    try {
      const state = ipcRenderer.sendSync('chatly:update-state');
      if (state) cb(state);
    } catch {}
  },
});
