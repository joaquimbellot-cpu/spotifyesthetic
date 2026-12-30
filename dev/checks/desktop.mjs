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

// The same hub as on Ubuntu, with a home folder of its own and a pretend gsettings.
// Each launch starts topbar.cjs afresh. `fail` names a call ('get enabled-extensions')
// that errors; with `hang` it never answers, as when the app is closed during it.
function gnomeHome(enabled = [], disabled = []) {
  const file = fileURLToPath(new URL('../../desktop/electron/topbar.cjs', import.meta.url))
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-gnome-'))
  const lists = { 'enabled-extensions': enabled, 'disabled-extensions': disabled }
  const pc = { lists, notes: 0, writes: 0 }
  pc.launch = async ({ fail, hang } = {}) => {
    const run = (cmd, [verb, , key, value], options, done) => {
      if (cmd !== 'gsettings') return done(null, 'GNOME Shell 46.0')
      if (hang) return
      if (`${verb} ${key}` === fail) return done(new Error('timed out'), '')
      if (verb === 'set') { pc.writes++; lists[key] = [...value.matchAll(/'([^']*)'/g)].map((m) => m[1]); return done(null, '') }
      done(null, lists[key].length ? `[${lists[key].map((x) => `'${x}'`).join(', ')}]\n` : '@as []\n')
    }
    class Notification { static isSupported() { return true } show() { pc.notes++ } }
    const fakes = {
      electron: { app: {}, ipcMain: { on() {} }, net: {}, Notification },
      'node:fs': fs, 'node:path': path, 'node:os': os, 'node:crypto': crypto, 'node:child_process': { execFile: run },
    }
    const env = { XDG_CURRENT_DESKTOP: 'ubuntu:GNOME', XDG_CONFIG_HOME: path.join(home, 'config'), XDG_DATA_HOME: path.join(home, 'data'), XDG_CACHE_HOME: path.join(home, 'cache') }
    const mod = { exports: {} }
    new Function('require', 'module', '__dirname', 'process', 'console', readFileSync(file, 'utf8'))(
      (id) => fakes[id], mod, path.dirname(file), { platform: 'linux', env }, console)
    mod.exports.start({ port: 1, window: () => null, show() {} })
    await new Promise((r) => setTimeout(r, 20))
  }
  pc.installedBefore = () => fs.cpSync(path.join(path.dirname(file), '..', 'topbar-extension'),
    path.join(home, 'data', 'gnome-shell', 'extensions', 'aesthetic-player@joaquimbellot-cpu.github.io'), { recursive: true })
  pc.remove = () => fs.rmSync(home, { recursive: true, force: true })
  return pc
}

// The hub as on Ubuntu (as GNOME, or on another Linux desktop when `gnome` is false),
// with a window that reports songs. It is started with AP_NO_TOPBAR so that nothing is
// installed. Cover downloads stay open until the check answers them or their
// time limit, ended by hand with `expire`, runs out.
function loadTopbarCovers(gnome = true) {
  const file = fileURLToPath(new URL('../../desktop/electron/topbar.cjs', import.meta.url))
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-cover-'))
  const fetches = []
  let report
  const net = {
    fetch: (url, { signal } = {}) => new Promise((answer, fail) => {
      fetches.push({ url, signal, answer: () => answer({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }) })
      signal?.addEventListener('abort', () => fail(signal.reason))
    }),
  }
  const timeouts = []
  const limit = { timeout: (ms) => { const c = new AbortController(); timeouts.push({ ms, expire: () => c.abort() }); return c.signal } }
  const fakes = {
    electron: { app: {}, ipcMain: { on: (channel, fn) => { if (channel === 'topbar:state') report = fn } }, net, Notification: {} },
    'node:fs': fs, 'node:path': path, 'node:os': os, 'node:crypto': crypto, 'node:child_process': { execFile },
  }
  const env = { XDG_CONFIG_HOME: path.join(home, 'config'), XDG_CACHE_HOME: path.join(home, 'cache'), AP_NO_TOPBAR: '1' }
  if (gnome) env.XDG_CURRENT_DESKTOP = 'ubuntu:GNOME'
  const mod = { exports: {} }
  new Function('require', 'module', '__dirname', 'process', 'console', 'AbortSignal', readFileSync(file, 'utf8'))(
    (id) => fakes[id], mod, path.dirname(file), { platform: 'linux', env }, console, limit)
  const webContents = {}
  mod.exports.start({ port: 1, window: () => ({ webContents }), show() {} })
  return {
    fetches, timeouts,
    song: (image) => report({ sender: webContents }, { loggedIn: true, paused: true, position: 0, track: { name: 'Song', image, duration: 1000 } }),
    art: () => JSON.parse(JSON.stringify(mod.exports.snapshot())).track.art,
    cached: () => fs.existsSync(path.join(home, 'cache', 'aesthetic-player', 'art')),
    remove: () => fs.rmSync(home, { recursive: true, force: true }),
  }
}

// The tray mini player (tray.cjs) as on Windows, with stand-ins for Electron and for
// time, which only passes in `wait`. Like Electron's, a window that was closed
// throws on almost any use. `draw` is its page reporting that it has drawn.
function loadTray() {
  const file = fileURLToPath(new URL('../../desktop/electron/tray.cjs', import.meta.url))
  const app = new EventEmitter(), main = new EventEmitter(), windows = [], timers = new Set(), later = new Set(), sent = [], ipc = {}
  let publish, icon, now = 1e6
  class BrowserWindow extends EventEmitter {
    shown = false
    gone = false
    contents = { send: (channel) => sent.push(channel), setWindowOpenHandler() {}, on() {} }
    constructor() { super(); windows.push(this) }
    use() { if (this.gone) throw new TypeError('Object has been destroyed') }
    get webContents() { this.use(); return this.contents }
    async loadFile() {}
    isVisible() { this.use(); return this.shown }
    show() { this.use(); this.shown = true }
    hide() { this.use(); this.shown = false }
    focus() { this.use() }
    setBounds() { this.use() }
    getBounds() { this.use(); return { x: 0, y: 0, width: 360, height: 300 } }
    destroy() { if (!this.gone) { this.gone = true; this.emit('closed') } }
    // Ctrl+W, Alt+F4 and quitting all ask a window to close this way.
    close() { let kept = false; this.emit('close', { preventDefault: () => { kept = true } }); if (!kept) this.destroy() }
  }
  class Tray extends EventEmitter {
    constructor() { super(); icon = this }
    setToolTip() {}
    setContextMenu() {}
    getBounds() { return { x: 900, y: 740, width: 16, height: 16 } }
    destroy() {}
  }
  const area = { x: 0, y: 0, width: 1280, height: 720 }
  const electron = {
    app, Tray, BrowserWindow, Menu: { buildFromTemplate() {} }, ipcMain: { on: (channel, fn) => { ipc[channel] = fn }, handle() {} },
    nativeImage: { createEmpty: () => ({ addRepresentation() {}, isEmpty: () => false }) },
    screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ workArea: area, bounds: area }) },
  }
  const fakes = { electron, 'node:fs': { readFileSync() {} }, 'node:path': path }
  const mod = { exports: {} }
  new Function('require', 'module', '__dirname', 'process', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date', readFileSync(file, 'utf8'))(
    (id) => fakes[id], mod, path.dirname(file), { platform: 'win32', env: {} },
    (fn) => { const timer = { fn }; timers.add(timer); return timer }, (timer) => timers.delete(timer),
    (fn, ms) => { const timer = { fn, due: now + ms }; later.add(timer); return timer }, (timer) => later.delete(timer), { now: () => now })
  mod.exports.start({ hub: { onChange: (fn) => { publish = fn } }, show() {}, icon: '', window: () => main })
  const wait = (ms) => {
    const end = now + ms
    for (let t; (t = [...later].filter((x) => x.due <= end).sort((a, b) => a.due - b.due)[0]);) { later.delete(t); now = t.due; t.fn() }
    now = end
  }
  const draw = () => { const p = windows.at(-1); if (p && !p.gone) { ipc['tray:height']({ sender: p.contents }, 240); wait(30) } }
  // What each of these throws would stop the real app behind an error box.
  const tried = (fn) => { try { fn(); return 'ok' } catch (e) { return `threw ${e.message}` } }
  return {
    app, main, windows, sent, wait, draw,
    get icon() { return icon },
    get popup() { return windows.at(-1) },
    open: () => tried(() => { mod.exports.open(); draw() }),
    tick: () => tried(() => { for (const t of timers) t.fn() }),
    publish: () => tried(() => publish({ loggedIn: false })),
  }
}

// The GNOME button (extension.js) with stand-ins for GNOME's parts, for its search
// box. Its timers run when `wait` is called; searches end when `answer` is called.
function loadExtension() {
  const file = fileURLToPath(new URL('../../desktop/topbar-extension/extension.js', import.meta.url))
  const src = readFileSync(file, 'utf8').replace(/^import .*$/gm, '').replace('export default class', 'class')
  const timers = new Map(), searches = [], played = []
  let nextTimer = 1
  const GLib = { get_user_config_dir: () => '', build_filenamev: () => '', timeout_add: (_p, _ms, fn) => { timers.set(nextTimer, fn); return nextTimer++ }, source_remove: (id) => timers.delete(id) }
  class Widget {
    constructor(props) { Object.assign(this, props, { kids: [], clutter_text: {} }) }
    add_child(c) { this.kids.push(c) }
    destroy_all_children() { this.kids = [] }
    connect() {}
  }
  const St = { BoxLayout: Widget, Bin: Widget, Button: Widget, Label: Widget }
  const Button = new Function('GObject', 'GLib', 'St', 'Clutter', 'Pango', 'PanelMenu', 'Extension', 'PACKAGE_VERSION', `${src}\nreturn TopbarPlayer`)(
    { registerClass: (c) => c }, GLib, St, { ActorAlign: {} }, { EllipsizeMode: {} }, { Button: class {} }, class {}, '46')
  // Only the search side of the button is used, so its popup is never built.
  const b = Object.create(Button.prototype)
  const box = { text: '', get_text: () => box.text, set_text: (t) => { if (t !== box.text) { box.text = t; b._onSearchChanged() } } }
  Object.assign(b, {
    _entry: box, _timers: new Set(), _searchSeq: 0, _render() {}, _results: new Widget(), _cmd: (type, { uri }) => played.push(uri),
    _link: { request: (_m, url) => new Promise((done) => searches.push({ q: decodeURIComponent(url.split('q=')[1]), done })) },
  })
  return {
    button: b, played, searches,
    type: (t) => box.set_text(t),
    enter: () => b._playFirst(),
    listed: () => b._results.kids.map((row) => row.accessible_name),
    wait: () => { for (const [id, fn] of [...timers]) { timers.delete(id); fn() } },
    answer: async (q) => { for (const s of searches) if (s.q === q) s.done({ ok: true, tracks: [{ uri: `first ${q}`, name: q, artists: 'x' }] }); await new Promise((r) => setTimeout(r)) },
  }
}

// The Windows tray popup (tray-popup.html) with a stand-in for its bridge. Its
// searches end when `answer` is called.
async function loadPopup(open) {
  const env = await open()
  const { page } = env
  await page.addInitScript(() => {
    if (location.host !== 'tray.test') return
    window.searches = []
    window.played = []
    window.mini = {
      get: async () => ({ running: true, loggedIn: true }), command: async (c) => { window.played.push(c.uri); return { ok: true } },
      setHeight() {}, hide() {}, setBusy() {}, onState() {}, onOpened: (fn) => { window.reopen = fn },
      search: (q) => new Promise((done) => window.searches.push({ q, done })),
    }
  })
  const body = readFileSync(new URL('../../desktop/electron/tray-popup.html', import.meta.url), 'utf8')
  await page.route('http://tray.test/', (route) => route.fulfill({ contentType: 'text/html', body }))
  await page.goto('http://tray.test/')
  await page.locator('#q').waitFor()
  return {
    close: env.close,
    type: (t) => page.fill('#q', t),
    enter: () => page.press('#q', 'Enter'),
    reopen: () => page.evaluate(() => window.reopen()),
    sent: (q) => page.waitForFunction((q) => window.searches.some((s) => s.q === q), q),
    searches: () => page.evaluate(() => window.searches.map((s) => s.q)),
    answer: (q) => page.evaluate((q) => { for (const s of window.searches) if (s.q === q) s.done({ ok: true, tracks: [{ uri: `first ${q}`, name: q, artists: 'x' }] }) }, q),
    listed: () => page.locator('.r-title').allTextContents(),
    played: () => page.evaluate(() => window.played),
  }
}

export default ({ open, sleep, is, until, ready, apiCalls }) => ({
  // Enter in a mini player must play what the box says, and an emptied box must
  // stay empty when a slow search comes back.
  desktopTraySearch: async () => {
    const p = await loadPopup(open)
    await p.type('queen'); await p.sent('queen'); await p.answer('queen')
    await p.type('queen bohemian'); await p.enter()
    is('tray search: Enter after typing on does not play the earlier result', await p.played(), [])
    await p.sent('queen bohemian'); await p.answer('queen bohemian')
    is('tray search: it plays the first result for the typed text when that arrives', await p.played(), ['first queen bohemian'])
    await p.type('abba'); await p.sent('abba'); await p.reopen(); await p.answer('abba')
    is('tray search: a search answered after reopening lists nothing', await p.listed(), [])
    await p.enter()
    is('tray search: Enter in the emptied box plays nothing', (await p.played()).length, 1)
    await p.type('muse'); await p.sent('muse'); await p.type(''); await p.answer('muse')
    is('tray search: a search answered after clearing the box lists nothing', await p.listed(), [])
    await p.type('blur'); await p.sent('blur'); await p.enter(); await p.answer('blur')
    is('tray search: Enter while its search runs sends no second one', (await p.searches()).filter((q) => q === 'blur').length, 1)
    is('tray search: and plays when it arrives', (await p.played()).slice(1), ['first blur'])
    await p.type('pulp'); await p.enter(); await p.type('pulp disco'); await p.answer('pulp')
    is('tray search: typing on after Enter plays nothing', (await p.played()).length, 2)
    await p.sent('pulp disco'); await p.answer('pulp disco'); await p.enter()
    is('tray search: Enter on the results for the text plays the first', (await p.played()).slice(2), ['first pulp disco'])
    await p.close()
  },
  desktopTopbarSearch: async () => {
    const p = loadExtension()
    p.type('queen'); p.wait(); await p.answer('queen')
    p.type('queen bohemian'); p.enter()
    is('top-bar search: Enter after typing on does not play the earlier result', p.played, [])
    p.wait(); await p.answer('queen bohemian')
    is('top-bar search: it plays the first result for the typed text when that arrives', p.played, ['first queen bohemian'])
    p.type('abba'); p.wait(); p.type(''); await p.answer('abba')
    is('top-bar search: a search answered after the box was emptied lists nothing', p.listed(), [])
    p.enter()
    is('top-bar search: Enter in the emptied box plays nothing', p.played.length, 1)
    p.type('blur'); p.wait(); p.enter(); p.wait(); await p.answer('blur')
    is('top-bar search: Enter while its search runs sends no second one', p.searches.filter((s) => s.q === 'blur').length, 1)
    is('top-bar search: and plays when it arrives', p.played.slice(1), ['first blur'])
    p.type('pulp'); p.enter(); p.type('pulp disco'); await p.answer('pulp')
    is('top-bar search: typing on after Enter plays nothing', p.played.length, 2)
    p.wait(); await p.answer('pulp disco'); p.enter()
    is('top-bar search: Enter on the results for the text plays the first', p.played.slice(2), ['first pulp disco'])
  },
  // The button asks for the state every few seconds. An app that has stopped
  // answering must not leave those requests piling up inside GNOME.
  desktopTopbarPoll: async () => {
    const b = loadExtension().button, asks = []
    const settle = () => new Promise((r) => setTimeout(r))
    b._link.request = () => new Promise((answer, fail) => asks.push({ answer, fail }))
    for (let i = 0; i < 40; i++) b._refresh()
    is('top-bar button: while the app does not answer, only one state request waits', asks.length, 1)
    asks[0].answer({ running: true }); await settle()
    is('top-bar button: a refresh asked for meanwhile runs once when it ends', [b._state.running, asks.length], [true, 2])
    asks.at(-1).fail(new Error('timed out')); await settle()
    is('top-bar button: a failed request shows the app as closed and sends nothing more', [b._state.running, asks.length], [false, 2])
    b._refresh()
    is('top-bar button: and the next refresh asks again', asks.length, 3)
    b._refresh(); b._destroyed = true; asks.at(-1).answer({ running: true }); await settle()
    is('top-bar button: nothing is asked once the button is switched off', asks.length, 3)
  },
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
  // Ctrl+W or Alt+F4 in the Windows tray popup must not end its window for good.
  desktopTrayClose: async () => {
    const t = loadTray()
    t.open()
    t.popup.close()
    is('desktop app: closing the tray mini player puts it away', [t.popup.gone, t.popup.shown], [false, false])
    is('desktop app: nothing throws afterwards, on the timer or on news from the player', [t.tick(), t.publish()], ['ok', 'ok'])
    t.sent.length = 0
    is('desktop app: it opens again and hears from the player', [t.open(), t.popup.shown, t.publish(), t.sent], ['ok', true, 'ok', ['tray:opened', 'tray:state']])
    t.app.emit('before-quit')
    t.popup.close()
    is('desktop app: quitting is not held up by the open mini player', t.popup.gone, true)
    is('desktop app: nothing throws while it quits', [t.tick(), t.publish(), t.open(), t.tick()], ['ok', 'ok', 'ok', 'ok'])
    const u = loadTray()
    u.open()
    u.main.emit('closed')
    is('desktop app: closing the main window still takes the mini player with it', [u.popup.gone, u.tick(), u.publish()], [true, 'ok', 'ok'])
  },
  // The tray popup is a process of its own: it costs memory, and before it was
  // first shown it kept asking for the state.
  desktopTrayOnDemand: async () => {
    const t = loadTray()
    const alive = () => t.windows.filter((w) => !w.gone).length
    const hover = (ms) => { t.icon.emit('mouse-enter'); t.wait(ms) }
    const leave = () => { t.icon.emit('mouse-leave'); t.wait(1000) }
    const click = () => { t.wait(1000); t.icon.emit('click') }
    t.wait(60000)
    is('tray popup: none is made until it is wanted', t.windows.length, 0)
    hover(60); leave()
    is('tray popup: a pointer passing over the icon makes none', t.windows.length, 0)
    hover(150)
    is('tray popup: resting on the icon starts loading it, not yet shown', [alive(), t.popup?.shown], [1, false])
    leave()
    is('tray popup: leaving before it opens lets it go again', alive(), 0)
    hover(1000)
    is('tray popup: it is not shown before its page has drawn', [alive(), t.popup?.shown], [1, false])
    t.draw()
    is('tray popup: then it shows and is told so', [t.popup?.shown, t.sent], [true, ['tray:opened']])
    t.icon.emit('mouse-leave'); click(); hover(150); leave()
    is('tray popup: passing by keeps one that was open a moment ago', [alive(), t.popup?.shown], [1, false])
    t.wait(4 * 60000); click()
    is('tray popup: it opens again at once, the same one', [t.windows.length, t.popup?.shown], [2, true])
    click(); t.wait(6 * 60000)
    is('tray popup: closed for more than five minutes, it is let go', alive(), 0)
    click(); t.icon.emit('mouse-leave'); t.draw()
    is('tray popup: a click makes it anew, also if the pointer leaves while it loads', [alive(), t.popup?.shown], [1, true])
    const w = loadTray()
    w.wait(60000); w.icon.emit('mouse-enter'); w.wait(300); w.icon.emit('mouse-leave'); w.draw(); w.wait(1000)
    is('tray popup: it does not open after the pointer has left again', [w.windows.filter((x) => !x.gone).length, w.windows.some((x) => x.shown)], [0, false])
    w.icon.emit('mouse-enter'); w.wait(120); w.icon.emit('click'); w.wait(300); w.icon.emit('mouse-leave'); w.draw()
    is('tray popup: a click counts, also while the pointer rests there', w.popup?.shown, true)
    const u = loadTray()
    u.icon.emit('mouse-enter'); u.main.emit('closed'); u.wait(1000)
    is('tray popup: none is made once the main window has closed', u.windows.length, 0)
  },
  // Switching the GNOME button on must never cost the person their other
  // extensions, and must be tried again until it has worked once.
  desktopTopbarSwitchOn: async () => {
    const us = 'aesthetic-player@joaquimbellot-cpu.github.io', others = ['dock@x', 'tray@y']
    const homes = []
    const home = (...lists) => { const pc = gnomeHome(...lists); homes.push(pc); return pc }
    const on = (pc) => [pc.lists['enabled-extensions'], pc.notes]

    for (const call of ['get enabled-extensions', 'get disabled-extensions', 'set enabled-extensions']) {
      const pc = home([...others])
      await pc.launch({ fail: call })
      is(`desktop app: a failed "${call}" keeps the other extensions and claims nothing`, on(pc), [others, 0])
      await pc.launch()
      is('desktop app: the next launch switches the top-bar button on beside them', on(pc), [[...others, us], 1])
    }
    const cut = home([...others])
    await cut.launch({ hang: true })
    await cut.launch()
    is('desktop app: a first launch closed too early is finished by the next', on(cut), [[...others, us], 1])

    const off = home([...others])
    await off.launch()
    Object.assign(off.lists, { 'enabled-extensions': [...others], 'disabled-extensions': [us] })
    await off.launch()
    off.lists['disabled-extensions'] = []
    await off.launch()
    is('desktop app: a top-bar button the person switched off stays off', on(off), [others, 1])

    const between = home([...others])
    await between.launch({ fail: 'get enabled-extensions' })
    between.lists['disabled-extensions'] = [us]
    await between.launch()
    is('desktop app: also when it was switched off before a retry', [on(between), between.writes], [[others, 0], 0])

    // An earlier version left only the extension's own files behind.
    const before = home([...others])
    before.installedBefore()
    await before.launch()
    is('desktop app: an install from an earlier version is left as it is', [on(before), before.writes], [[others, 0], 0])

    const again = home([], [us, 'other@z'])
    await again.launch()
    is('desktop app: installing anew takes it off the switched-off list', [on(again), again.lists['disabled-extensions']], [[[us], 1], ['other@z']])
    for (const pc of homes) pc.remove()
  },
  // The GNOME button reads the cover as a file name, so anything but text stops
  // its popup from updating. A download that stalls must also end, to be retried.
  desktopTopbarCover: async () => {
    const t = loadTopbarCovers()
    const settle = () => new Promise((r) => setTimeout(r, 10))
    const image = 'https://i.scdn.co/image/abc'
    t.song(image)
    is('desktop app: the top bar gets an empty cover while it downloads', t.art(), '')
    is('desktop app: the cover download has a time limit', [Boolean(t.fetches[0].signal), t.timeouts.map((x) => x.ms)], [true, [15000]])
    t.timeouts[0]?.expire()
    await settle()
    is('desktop app: still empty when the download gives up', t.art(), '')
    t.song(image)
    is('desktop app: the next report tries the cover again', t.fetches.length, 2)
    t.fetches[1]?.answer()
    await settle()
    is('desktop app: then the top bar gets the cover file', [typeof t.art(), String(t.art()).endsWith('.jpg')], ['string', true])
    t.remove()
  },
  // Only the GNOME button reads the covers: elsewhere on Linux a song must not
  // download one or write it to disk.
  desktopTopbarCoverOffGnome: async () => {
    const t = loadTopbarCovers(false)
    t.song('https://i.scdn.co/image/abc')
    await new Promise((r) => setTimeout(r, 10))
    is('desktop app: outside GNOME a song downloads no cover', t.fetches.length, 0)
    is('desktop app: outside GNOME the top bar gets no cover', t.art(), '')
    is('desktop app: outside GNOME no cover is written to disk', t.cached(), false)
    t.remove()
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
  // When the player page crashes for good, the top bar and tray must stop showing
  // its last song as playing. A clean exit is not a crash and keeps the state.
  desktopCrashClearsTopbar: async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-crash-'))
    const tfile = fileURLToPath(new URL('../../desktop/electron/topbar.cjs', import.meta.url))
    let report
    const env = { XDG_CONFIG_HOME: path.join(home, 'config'), XDG_CACHE_HOME: path.join(home, 'cache') }
    const topbar = { exports: {} }
    const topbarFakes = {
      electron: { app: {}, ipcMain: { on: (channel, fn) => { if (channel === 'topbar:state') report = fn }, handle() {} }, net: {}, Notification: {} },
      'node:fs': fs, 'node:path': path, 'node:os': os, 'node:crypto': crypto, 'node:child_process': { execFile },
    }
    new Function('require', 'module', '__dirname', 'process', 'console', readFileSync(tfile, 'utf8'))(
      (id) => topbarFakes[id], topbar, path.dirname(tfile), { platform: 'linux', env }, console)
    const wins = []
    let crash, loaded
    const ready = new Promise((r) => { loaded = r })
    class BrowserWindow {
      webContents = {
        getUserAgent: () => '', setUserAgent() {}, setWindowOpenHandler() {}, send() {},
        on: (event, fn) => { if (event === 'render-process-gone') crash = fn },
      }
      constructor() { wins.push(this) }
      on() {}
      isDestroyed() { return false }
      loadURL(url) { if (url.startsWith('http:')) loaded(); return Promise.resolve() }
    }
    const electron = {
      app: { commandLine: { appendSwitch() {} }, requestSingleInstanceLock: () => true, on() {}, quit() {}, getPath: () => '', whenReady: () => Promise.resolve() },
      BrowserWindow, Menu: { setApplicationMenu() {}, buildFromTemplate() {} }, nativeImage: { createFromPath() {} },
    }
    launch(new Map(), [], { electron, './topbar.cjs': topbar.exports })
    await ready
    report({ sender: wins[0].webContents }, { loggedIn: true, paused: false, position: 1000, track: { name: 'Song', image: '', duration: 200000 } })
    const playing = topbar.exports.snapshot()
    const counts = []
    for (let i = 0; i < 4; i++) { crash({}, { reason: 'crashed' }); counts.push(topbar.exports.snapshot().loggedIn) }
    is('desktop app: a song that is playing shows in the top bar', [playing.loggedIn, playing.paused], [true, false])
    is('desktop app: after the page crashes for good, the top bar shows nothing playing', counts, [false, false, false, false])
    report({ sender: wins[0].webContents }, { loggedIn: true, paused: true, position: 0, track: { name: 'Song', image: '', duration: 200000 } })
    crash({}, { reason: 'clean-exit' })
    is('desktop app: a clean exit of the page keeps the state', topbar.exports.snapshot().loggedIn, true)
    fs.rmSync(home, { recursive: true, force: true })
  },
  // Electron only keeps and reuses the compiled code of a plain script, so the
  // desktop copy of the app loads its script as one.
  desktopCompiledCode: async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-copy-'))
    const root = fileURLToPath(new URL('../../', import.meta.url))
    // Runs the real copy script in a folder of its own, on the built app.
    const copy = async (name, change) => {
      const at = path.join(home, name)
      fs.mkdirSync(path.join(at, 'desktop', 'scripts'), { recursive: true })
      fs.copyFileSync(path.join(root, 'desktop/scripts/copy-dist.cjs'), path.join(at, 'desktop/scripts/copy-dist.cjs'))
      fs.cpSync(path.join(root, 'dist'), path.join(at, 'dist'), { recursive: true })
      change?.(path.join(at, 'dist', 'assets'))
      await new Promise((done, failed) => execFile(process.execPath, [path.join(at, 'desktop/scripts/copy-dist.cjs')], (e) => (e ? failed(e) : done())))
      const dist = path.join(at, 'desktop', 'dist')
      const tag = readFileSync(path.join(dist, 'index.html'), 'utf8').match(/<script[^>]*src="\/assets\/[^>]*>/)[0]
      return { dist, tag, file: tag.match(/src="\/assets\/([^"]*)/)[1], files: fs.readdirSync(path.join(dist, 'assets')).filter((f) => f.endsWith('.js')) }
    }
    const made = await copy('app')
    is('desktop app: its copy loads the app as a plain deferred script', [made.tag.includes(' defer '), made.tag.includes('module'), made.files.join() === made.file], [true, false, true])
    const names = []
    for (const dist of [path.join(root, 'dist'), made.dist]) {
      const { page, errors, close } = await open({ dist })
      const drawn = await ready(page)
      names.push({ drawn, errors, all: await page.evaluate(() => Object.getOwnPropertyNames(window).sort().join()) })
      await close()
    }
    is('desktop app: that script draws the app without errors', [names[1].drawn, names[1].errors], [true, []])
    is('desktop app: that script adds no global names', names[1].all === names[0].all)
    const kept = await copy('meta', (assets) => { for (const f of fs.readdirSync(assets)) if (f.endsWith('.js')) fs.appendFileSync(path.join(assets, f), '\nconsole.log(import.meta.url)') })
    is('desktop app: a script that needs to be a module is left as one', [kept.tag.includes('type="module"'), kept.files.join() === kept.file], [true, true])
    fs.rmSync(home, { recursive: true, force: true })
  },
  // The window keeps its icon decoded for as long as the app runs.
  desktopWindowIcon: async () => {
    const png = readFileSync(new URL('../../desktop/electron/icon.png', import.meta.url))
    // (A PNG's width and height are at bytes 16 and 20.)
    is('desktop app: the window icon is 256 by 256', [png.readUInt32BE(16), png.readUInt32BE(20)], [256, 256])
  },
  // GNOME Shell keeps every cover the top-bar popup has shown, at the file's size.
  desktopMiniCover: async () => {
    const got = []
    for (const scale of [1, 2]) {
      const { page, close } = await open({ scale })
      await page.addInitScript(() => {
        window.desktop = { topbar: { publish: (s) => { window.published = s.track?.image || window.published }, serve: () => () => {} } }
      })
      await page.reload()
      await page.waitForFunction(() => window.published)
      got.push(await page.evaluate(() => window.published.split('-').pop()))
      await close()
    }
    is('desktop app: the mini player gets a 300 px cover, also on a 2x screen', got, ['300', '300'])
  },
})
