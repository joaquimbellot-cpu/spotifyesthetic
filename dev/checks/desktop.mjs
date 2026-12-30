// Checks for one part of the app: see the end of dev/check.mjs.
import { EventEmitter } from 'node:events'
import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs, { readFileSync, stat } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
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

// The top-bar hub (topbar.cjs) with stand-ins for Electron and for its settings file.
// It is started as on Windows, so it writes that file but touches no real folder.
function loadTopbar() {
  const file = fileURLToPath(new URL('../../desktop/electron/topbar.cjs', import.meta.url))
  let saved = ''
  const fakeFs = { ...fs, mkdirSync() {}, chmodSync() {}, writeFileSync: (f, data) => { saved = data } }
  const fakes = {
    electron: { app: {}, ipcMain: { on() {}, handle() {} }, net: {}, Notification: { isSupported: () => false } },
    'node:fs': fakeFs, 'node:path': path, 'node:os': os, 'node:crypto': crypto, 'node:child_process': { execFile },
  }
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', '__dirname', 'process', 'console', readFileSync(file, 'utf8'))(
    (id) => fakes[id], mod, mod.exports, path.dirname(file), { platform: 'win32', env: { AP_NO_TOPBAR: '1' } }, console)
  mod.exports.start({ port: 1, window: () => null, show() {} })
  return { handle: mod.exports.handle, token: JSON.parse(saved).token }
}

// Sends one request to the top-bar hub and says what came back, or what it threw.
function topbarRequest(handle, headers) {
  const res = { writeHead(code) { this.code = code }, end() {} }
  const req = { method: 'GET', headers, on() {} }
  try { handle(req, res, new URL('http://127.0.0.1/topbar/state')); return res.code }
  catch (e) { return `threw ${e.name}` }
}

export default ({ open, sleep, is, until, ready, apiCalls }) => ({
  // A token header with characters above ASCII has more bytes than the token
  // has characters; that must be refused, not thrown in the main process.
  desktopTopbarToken: async () => {
    const { handle, token } = loadTopbar()
    is('desktop app: a top-bar token of 48 non-ASCII characters is refused', topbarRequest(handle, { 'x-topbar-token': 'é'.repeat(48) }), 403)
    is('desktop app: a top-bar token of 96 non-ASCII characters is refused', topbarRequest(handle, { 'x-topbar-token': 'é'.repeat(96) }), 403)
    is('desktop app: the real top-bar token is still accepted', topbarRequest(handle, { 'x-topbar-token': token }), 200)
  },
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
