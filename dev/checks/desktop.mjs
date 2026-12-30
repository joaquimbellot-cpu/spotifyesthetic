// Checks for one part of the app: see the end of dev/check.mjs.
import { EventEmitter } from 'node:events'
import { readFileSync, stat } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Starts the desktop app's main file with stand-ins for Electron and the web server
// (no real port is used: `busy` lists those other programs hold) and returns the
// port its window opened on. `disk` is what stays between launches; `swap` puts
// other stand-ins in place.
function launch(disk, busy = [], swap = {}) {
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
      ...swap,
    }
    new Function('require', '__dirname', 'process', 'console', readFileSync(file, 'utf8'))((id) => fakes[id], path.dirname(file), { platform: 'linux', env: {} }, { warn() {}, error() {} })
  })
}

// The same main file behind a real web server (on any free port), to send it requests
// a browser would not make. What it throws is noted here: in the app it would stop
// the whole main process behind an error box.
async function serveApp() {
  const threw = []
  let server
  const createServer = (serve) => {
    server = http.createServer((req, res) => {
      try { serve(req, res) } catch (e) { threw.push(e.code); res.destroy() }
    })
    const listen = server.listen.bind(server)
    server.listen = () => listen(0, '127.0.0.1')
    return server
  }
  const port = await launch(new Map(), [], {
    'node:http': { createServer },
    'node:fs': { readFileSync: () => { throw new Error('no such file') }, writeFileSync() {}, stat, readFile: (f, done) => done(null, 'the app') },
    './topbar.cjs': { start() {}, handle: () => false },
  })
  const get = (target) => new Promise((done) => {
    http.get({ host: '127.0.0.1', port, path: target, agent: false }, (res) => { res.resume(); done(res.statusCode) }).on('error', () => done('no answer'))
  })
  return { get, threw, stop: () => server.close() }
}

export default ({ open, sleep, is, until, ready, apiCalls }) => ({
  // Any program on the computer can ask the app's own web server for anything.
  desktopBadRequests: async () => {
    const { get, threw, stop } = await serveApp()
    is('desktop app: an address that cannot be read is refused', [await get('//'), await get('http://[')], [400, 400])
    is('desktop app: a file name with a zero byte in it is refused', await get('/%00'), 403)
    is('desktop app: neither one throws in the main process', threw, [])
    is('desktop app: the app is still served after them', await get('/'), 200)
    stop()
  },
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
