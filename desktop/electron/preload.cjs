// Lets the web app know it is running inside the desktop app.
const { contextBridge, ipcRenderer, webFrame } = require('electron')

// Every 30 s, ask this page's process to let go of memory it no longer uses.
// The player's animations (the floating songs, the lyric styles) leave a lot of
// garbage behind, and the browser otherwise lets it pile up: about 55 MB more
// in the memory test (desktop/memtest). It only asks; the clean-up runs in the
// background, and the video and Spotify frames (other processes) aren't touched.
setInterval(() => webFrame.clearCache(), 30000)

contextBridge.exposeInMainWorld('desktop', {
  isApp: true,
  platform: process.platform,
  // Tells the page when the window is minimized/hidden (false) or back (true),
  // so it can let go of things nobody can see. Returns a function that stops it.
  onVisibility: (cb) => {
    const listener = (_e, shown) => cb(Boolean(shown))
    ipcRenderer.on('win:visible', listener)
    return () => ipcRenderer.removeListener('win:visible', listener)
  },
  // The mini player in the top bar / tray (see electron/topbar.cjs).
  topbar: {
    // Tell it what is playing.
    publish: (state) => ipcRenderer.send('topbar:state', state),
    // Answer its requests: handler(kind, payload) returns a value or a promise.
    serve: (handler) => {
      const listener = async (_e, { id, kind, payload }) => {
        try {
          ipcRenderer.send('topbar:answer', { id, ok: true, value: await handler(kind, payload) })
        } catch (err) {
          ipcRenderer.send('topbar:answer', { id, ok: false, error: err?.message || String(err) })
        }
      }
      ipcRenderer.on('topbar:ask', listener)
      return () => ipcRenderer.removeListener('topbar:ask', listener)
    },
  },
})
