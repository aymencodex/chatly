// جسر آمن بين صفحة Chatly (المستضافة) وتطبيق سطح المكتب
// يتيح إظهار النافذة عند الضغط على إشعار النظام، ورنين المكالمات الواردة.
const { contextBridge, ipcRenderer } = require('electron');

let version = '';
try {
  version = ipcRenderer.sendSync('chatly:version');
} catch {}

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
});
