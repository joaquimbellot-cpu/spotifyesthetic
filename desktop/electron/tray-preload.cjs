// Bridge for the Windows tray mini player (tray-popup.html <-> tray.cjs).
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('mini', {
  get: () => ipcRenderer.invoke('tray:get'),
  command: (cmd) => ipcRenderer.invoke('tray:cmd', cmd),
  search: (q) => ipcRenderer.invoke('tray:search', q),
  setHeight: (h) => ipcRenderer.send('tray:height', h),
  hide: () => ipcRenderer.send('tray:hide'),
  setBusy: (b) => ipcRenderer.send('tray:busy', b),
  onState: (fn) => ipcRenderer.on('tray:state', (_e, s) => fn(s)),
  onOpened: (fn) => ipcRenderer.on('tray:opened', () => fn()),
})
