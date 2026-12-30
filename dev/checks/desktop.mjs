// Checks for one part of the app: see the end of dev/check.mjs.
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Starts the desktop app's main file with stand-ins for Electron and the web server
// (no real port is used: `busy` lists those other programs hold) and returns the
// port its window opened on. `disk` is what stays between launches.
function launch(disk, busy = []) {
  const file = fileURLToPath(new URL('../../desktop/electron/main.cjs', import.meta.url))
  return new Promise((opened, failed) => {
    class BrowserWindow {
      webContents = { getUserAgent: () => '', setUserAgent() {}, on() {}, setWindowOpenHandler() {} }
      on() {}
      loadURL(url) { if (url.startsWith('http:')) opened(+new URL(url).port); return Promise.resolve() }
    }
    const createServer = () => {
      const server = new EventEmitter()
      server.listen = (port) => queueMicrotask(() => {
        if (busy.includes(port)) return server.emit('error', Object.assign(new Error('busy'), { code: 'EADDRINUSE' }))
        server.address = () => ({ port: port || 50000 })
        server.emit('listening')
      })
      return server
    }
    const app = {
      commandLine: { appendSwitch() {} }, requestSingleInstanceLock: () => true, on() {}, quit() {}, getPath: () => '',
      whenReady: () => ({ then: (start) => Promise.resolve().then(start).catch(failed) }),
    }
    const fakes = {
      electron: { app, BrowserWindow, Menu: { setApplicationMenu() {}, buildFromTemplate() {} }, nativeImage: { createFromPath() {} } },
      'node:http': { createServer },
      'node:fs': { readFileSync: (f) => { if (!disk.has(f)) throw new Error('no such file'); return disk.get(f) }, writeFileSync: (f, data) => disk.set(f, data) },
      'node:path': path,
      './topbar.cjs': { start() {} },
      './tray.cjs': { start() {} },
    }
    new Function('require', '__dirname', 'process', 'console', readFileSync(file, 'utf8'))((id) => fakes[id], path.dirname(file), { platform: 'linux', env: {} }, { warn() {}, error() {} })
  })
}

export default ({ open, sleep, is, until, ready, apiCalls }) => ({
  // The saved login and settings belong to the address the page opens on, port included.
  desktopPort: async () => {
    let disk = new Map()
    const run = async (...busy) => { const ports = []; for (const b of busy) ports.push(await launch(disk, b)); return ports }
    is('desktop app: the first launch opens on port 5173', await run([]), [5173])
    is('desktop app: with 5173 taken it opens on another port, the same every time', await run([5173], [5173], [5173]), [27173, 27173, 27173])
    is('desktop app: 5173 free again, back to the saved login and settings', await run([], []), [5173, 5173])
    disk = new Map()
    is('desktop app: that other port is kept when an earlier one frees up', await run([], [5173, 27173], [5173], []), [5173, 37173, 37173, 5173])
    disk = new Map([['port.json', '{"port":27173}']])
    is('desktop app: a port saved by an older version is still the one used', await run([], [27173], []), [27173, 5173, 27173])
  },
})
