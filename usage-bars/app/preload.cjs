const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('usage', {
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  refresh: () => ipcRenderer.invoke('refresh'),
  login: (url) => ipcRenderer.invoke('login', url),
  logout: () => ipcRenderer.invoke('logout'),
  setOnTop: (on) => ipcRenderer.invoke('set-on-top', on),
  setAutostart: (on) => ipcRenderer.invoke('set-autostart', on),
  openSettingsPage: () => ipcRenderer.invoke('open-settings-page'),
});
