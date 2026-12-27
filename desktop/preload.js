// جسر آمن بين صفحة Chatly (المستضافة) وتطبيق سطح المكتب
// يتيح إظهار النافذة عند الضغط على إشعار النظام.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chatlyDesktop', {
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
});
