// Desktop app shell for Aesthetic Player.
//
// The player is the same web app as before. This file:
//  1. serves the built app (dist/) from a tiny web server on http://127.0.0.1,
//     because Spotify only sends logins back to an address like that;
//  2. opens it in its own window (castlabs' Electron build, which includes the
//     Widevine copy protection Spotify needs to play music in the app);
//  3. sends the Spotify login to the person's normal web browser (so "Continue
//     with Google/Apple/Facebook" works) and brings the answer back here.

const { app, BrowserWindow, shell, Menu, components, nativeImage } = require('electron')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const topbar = require('./topbar.cjs')
const tray = require('./tray.cjs')

const DIST = path.join(__dirname, '..', 'dist')
// 5173 matches the Redirect URI already saved in the Spotify dashboard
// (http://127.0.0.1:5173/callback). If it's busy, any free port works too,
// because Spotify accepts any loopback port for this kind of login.
const PREFERRED_PORT = 5173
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
  const url = new URL(req.url, origin)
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
  let file = path.normalize(path.join(DIST, decodeURIComponent(url.pathname)))
  if (!file.startsWith(DIST)) { res.writeHead(403); res.end(); return }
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

function startServer() {
  const server = http.createServer(serve)
  const listen = (port) => new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => { server.removeListener('error', reject); resolve(server.address().port) })
  })
  return listen(PREFERRED_PORT).catch(() => listen(0))
}

// Window size and position are remembered between launches.
const boundsFile = () => path.join(app.getPath('userData'), 'window.json')
function loadBounds() {
  try { return JSON.parse(fs.readFileSync(boundsFile(), 'utf8')) } catch { return {} }
}
function saveBounds() {
  if (!win) return
  try { fs.writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized(), fullscreen: win.isFullScreen() })) } catch { /* ignore */ }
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
    },
  })
  if (b.maximized) win.maximize()
  if (b.fullscreen) win.setFullScreen(true)
  // Look like regular Chrome to websites (some check for it).
  win.webContents.setUserAgent(win.webContents.getUserAgent().replace(/\s(Electron|AestheticPlayer|aesthetic-player)\/\S+/gi, ''))

  // The Spotify login opens in the person's normal browser.
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith(origin)) return
    e.preventDefault()
    if (url.startsWith('https://accounts.spotify.com/')) loginPending = true
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
  })
  // Links that would open a new window open in the browser instead.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  for (const ev of ['resize', 'move', 'close']) win.on(ev, saveBounds)
  win.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) topbar.reset() })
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
    if (win) win.loadURL(origin)
  })

  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => topbar.stop())
}
