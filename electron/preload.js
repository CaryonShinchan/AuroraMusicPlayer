/* ============================================================
   极光音乐 · Preload 脚本
   在 contextIsolation 下向渲染进程暴露窗口控制能力
   (sandbox 模式下 ipcRenderer / contextBridge 仍可用)
   ============================================================ */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('auroraWindow', {
  minimize: () => ipcRenderer.send('win:minimize'),
  toggleMaximize: () => ipcRenderer.send('win:toggle-maximize'),
  close: () => ipcRenderer.send('win:close'),
  isMaximized: () => ipcRenderer.invoke('win:is-maximized'),
  onMaximizeChange: (cb) => {
    if (typeof cb !== 'function') return;
    ipcRenderer.on('win:maximized-change', (_event, val) => cb(!!val));
  },
});
