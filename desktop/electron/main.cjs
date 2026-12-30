// Desktop app shell for Aesthetic Player.
//
// The player is the same web app as before. This file:
//  1. serves the built app (dist/) from a tiny web server on http://127.0.0.1,
//     because Spotify only sends logins back to an address like that;
//  2. opens it in its own window (castlabs' Electron build, which includes the
//     Widevine copy protection Spotify needs to play music in the app);
//  3. sends the Spotify login to the person's normal web browser (so "Continue
//     with Google/Apple/Facebook" works) and brings the answer back here.

const { app, BrowserWindow, shell, Menu, components, nativeImage, screen } = require('electron')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const topbar = require('./topbar.cjs')
const tray = require('./tray.cjs')

// Let the in-app player start sound without a click inside the window first,
// so Play from the top-bar/tray mini player or right after launch works too.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
// (2.3.0 ran the network and sound services inside the main process to save
// memory. After that update the in-app player stopped playing on Ubuntu, so
// 2.3.1 put this back the way it was; don't bring it back without testing
// with a real Spotify login.)

const DIST = path.join(__dirname, '..', 'dist')
// 5173 matches the Redirect URI already saved in the Spotify dashboard
// (http://127.0.0.1:5173/callback). If it's busy (on Windows, Hyper-V/WSL often
// reserve ports around it), any port works too, because Spotify accepts any
// loopback port for PKCE logins. The app's saved login and settings belong to the
// address (port included), so the first port that ever worked is remembered for
// good: one launch while another program holds it must not move the app for ever
// (that looks like being logged out). The port used instead is remembered too.
const PREFERRED_PORTS = [5173, 27173, 37173, 15173, 45173]
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain',
}

let win = null
let origin = ''
let loginPending = false

const DONE_PAGE = `<!doctype html><meta charset="utf-8"><title>Aesthetic Player</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#06070b;color:#e8ebf2;font:16px system-ui,sans-serif;text-align:center">
<div><h1 style="font-weight:600">You're connected</h1><p>You can close this tab and go back to Aesthetic Player.</p></div>`

function serve(req, res) {
  // Anything on the computer can send a request here, and whatever this throws
  // stops the whole app behind an error box. ("//" is no address to new URL.)
  let url
  try { url = new URL(req.url, origin) } catch { res.writeHead(400); res.end(); return }
  if (topbar.handle(req, res, url)) return // the top-bar mini player (topbar.cjs)
  // The browser comes back here after the Spotify login: hand the answer to the app window.
  if (url.pathname === '/callback' && loginPending) {
    loginPending = false
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(DONE_PAGE)
    if (win) {
      win.loadURL(`${origin}/callback${url.search}`)
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
    return
  }
  let file
  try { file = path.normalize(path.join(DIST, decodeURIComponent(url.pathname))) } catch { file = '' }
  // (fs.stat throws at once on a zero byte, "%00" in an address.)
  if (file.includes('\0') || (file !== DIST && !file.startsWith(DIST + path.sep))) { res.writeHead(403); res.end(); return }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) file = path.join(DIST, 'index.html') // single-page app: unknown paths get the app
    fs.readFile(file, (err2, data) => {
      if (err2) { res.writeHead(500); res.end('The app files are missing.'); return }
      const ext = path.extname(file)
      res.writeHead(200, {
        'Content-Type': TYPES[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'max-age=31536000, immutable',
      })
      res.end(data)
    })
  })
}

const portFile = () => path.join(app.getPath('userData'), 'port.json')
async function startServer() {
  const server = http.createServer(serve)
  const listen = (port) => new Promise((resolve, reject) => {
    const fail = (e) => { server.removeListener('listening', ok); reject(e) }
    const ok = () => { server.removeListener('error', fail); resolve(server.address().port) }
    server.once('error', fail)
    server.once('listening', ok)
    server.listen(port, '127.0.0.1')
  })
  let saved
  try { saved = JSON.parse(fs.readFileSync(portFile(), 'utf8')) } catch { /* first launch */ }
  const home = saved?.port | 0, fallback = saved?.fallback | 0
  const tries = [...new Set([home, fallback, ...PREFERRED_PORTS].filter(Boolean)), 0]
  for (const port of tries) {
    try {
      const got = await listen(port)
      if (got !== home && got !== fallback) {
        try { fs.writeFileSync(portFile(), JSON.stringify(home ? { port: home, fallback: got } : { port: got })) } catch { /* ignore */ }
      }
      return got
    } catch (e) {
      console.warn(`Port ${port} unavailable (${e.code || e.message}), trying another`)
    }
  }
  throw new Error('Could not start the local web server')
}

// Window size and position are remembered between launches.
const boundsFile = () => path.join(app.getPath('userData'), 'window.json')
function loadBounds() {
  let b
  try { b = JSON.parse(fs.readFileSync(boundsFile(), 'utf8')) } catch { return {} }
  // Forget the position if that screen is gone (laptop unplugged from a monitor),
  // otherwise the window would open off-screen.
  if (Number.isFinite(b.x) && Number.isFinite(b.y)) {
    const visible = screen.getAllDisplays().some(({ workArea: a }) =>
      b.x < a.x + a.width - 80 && b.x + (b.width || 0) > a.x + 80 && b.y >= a.y - 20 && b.y < a.y + a.height - 80)
    if (!visible) { delete b.x; delete b.y }
  }
  return b
}
// Full screen that a button in the page asked for ends with the app; only the
// window's own (F11) is remembered. The page's makes the window full screen in
// the same moment, so a window that already was, was so by itself.
let pageFull = false, fullSince = 0
function saveBounds() {
  if (!win) return
  try { fs.writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized(), fullscreen: win.isFullScreen() && !pageFull })) } catch { /* ignore */ }
}

// Waits (at most 30 s) for the Widevine module. On the very first launch it is
// downloaded once, which can take a few seconds.
async function widevineReady() {
  if (!components?.whenReady) return
  try {
    await Promise.race([components.whenReady(), new Promise((r) => setTimeout(r, 30000))])
  } catch (e) {
    console.error('Widevine not ready:', e)
  }
}

const SPLASH = 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#06070b;color:#8e95a6;font:15px system-ui,sans-serif">Getting ready…`)

const sameOrigin = (url) => { try { return new URL(url).origin === origin } catch { return false } }

function createWindow() {
  const b = loadBounds()
  win = new BrowserWindow({
    width: b.width || 1440, height: b.height || 900, x: b.x, y: b.y,
    minWidth: 800, minHeight: 560,
    title: 'Aesthetic Player',
    backgroundColor: '#06070b',
    autoHideMenuBar: true,
    icon: nativeImage.createFromPath(path.join(__dirname, 'icon.png')),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false, // keep the music and clock running when the window is hidden
      spellcheck: false, // only search boxes here; spell checking loads dictionaries into memory
    },
  })
  if (b.maximized) win.maximize()
  if (b.fullscreen) win.setFullScreen(true)
  // Look like regular Chrome to websites (some check for it).
  win.webContents.setUserAgent(win.webContents.getUserAgent().replace(/\s(Electron|AestheticPlayer|aesthetic-player)\/\S+/gi, ''))

  // The Spotify login opens in the person's normal browser.
  win.webContents.on('will-navigate', (e, url) => {
    if (sameOrigin(url)) return
    e.preventDefault()
    if (url.startsWith('https://accounts.spotify.com/')) loginPending = true
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
  })
  // Links that would open a new window open in the browser instead.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  pageFull = false
  fullSince = b.fullscreen ? 1 : 0
  win.on('enter-full-screen', () => { fullSince ||= Date.now() })
  win.on('leave-full-screen', () => { fullSince = 0 })
  win.on('enter-html-full-screen', () => { pageFull = !fullSince || Date.now() - fullSince < 1000 })
  win.on('leave-html-full-screen', () => { pageFull = false })
  // (Moving or resizing fires many times a second: write the file once it stops.)
  let boundsTimer = 0
  for (const ev of ['resize', 'move']) win.on(ev, () => { clearTimeout(boundsTimer); boundsTimer = setTimeout(saveBounds, 400) })
  win.on('close', () => { clearTimeout(boundsTimer); saveBounds() })
  // Tell the page when nobody can see it (minimized or hidden), so it can let go
  // of the music video until the window is back. (backgroundThrottling is off,
  // so the page's own visibility events never fire.)
  const visible = (shown) => () => { if (!win.isDestroyed()) win.webContents.send('win:visible', shown) }
  win.on('minimize', visible(false))
  win.on('hide', visible(false))
  win.on('restore', visible(true))
  win.on('show', visible(true))
  win.on('focus', visible(true))
  win.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) topbar.reset() })
  // If the page crashes, the window would stay black: load it again (but not
  // over and over if it keeps crashing).
  let crashes = []
  win.webContents.on('render-process-gone', (_e, d) => {
    console.error('Player page stopped:', d.reason)
    if (d.reason === 'clean-exit') return
    // The page is not playing any more, whether it is loaded again or not.
    topbar.reset()
    if (!origin) return
    crashes = crashes.filter((t) => Date.now() - t < 60000).concat(Date.now())
    if (crashes.length <= 3) setTimeout(() => { if (win && !win.isDestroyed()) win.loadURL(origin) }, 800)
  })
  win.on('closed', () => { win = null })
  return win
}

function showWindow() {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())

  // Windows: groups the taskbar button, notifications and media controls under the app.
  if (process.platform === 'win32') app.setAppUserModelId('io.github.joaquimbellotcpu.aestheticplayer')

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
      { role: 'windowMenu' },
    ]))
    const port = await startServer()
    origin = `http://127.0.0.1:${port}`
    createWindow()
    topbar.start({ port, window: () => win, show: showWindow })
    tray.start({ hub: topbar, show: showWindow, window: () => win, icon: path.join(__dirname, 'icon.png') })
    win.loadURL(SPLASH)
    await widevineReady()
    if (!win) return
    const loaded = win.loadURL(origin)
    // Automated tests only (CI): check the app, write a report and quit.
    if (process.env.AP_SMOKE_TEST) {
      await loaded.catch(() => {})
      require('./smoke.cjs').run(win, origin, process.env.AP_SMOKE_TEST)
    }
  })

  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => topbar.stop())
}
