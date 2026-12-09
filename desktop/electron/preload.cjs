// Lets the web app know it is running inside the desktop app.
const { contextBridge } = require('electron')
contextBridge.exposeInMainWorld('desktop', { isApp: true, platform: process.platform })
