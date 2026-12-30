// Windows: the same mini player as the Ubuntu top bar, from the tray icon next
// to the clock. Hover or click the icon to open it; it closes when you click
// elsewhere or move the pointer away (unless you're typing a search).
// Right-click the icon for "Open Aesthetic Player" and "Quit".
// (On Ubuntu the GNOME top-bar button does this job; see topbar.cjs.)

const { app, Tray, Menu, BrowserWindow, ipcMain, nativeImage, screen } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const W = 360
const IDLE_MS = 5 * 60 * 1000
let tray = null
let popup = null
let height = 300
let hoverTimer = null
let hiddenAt = 0
let busy = false // typing a search, or just picked a song
let leaveTimer = null
let warmTimer = null
let idleTimer = null
let wanted = '' // to be shown as soon as its page has drawn: asked for by a 'hover' or a 'click'
let quitting = false

function position() {
  const b = tray.getBounds()
  const anchor = b.width ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : screen.getCursorScreenPoint()
  const d = screen.getDisplayNearestPoint(anchor)
  const wa = d.workArea
  const bounds = d.bounds
  const gap = 10
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi))
  let x = clamp(Math.round(anchor.x - W / 2), wa.x + gap, wa.x + wa.width - W - gap)
  let y = wa.y + wa.height - height - gap // taskbar at the bottom (usual)
  if (wa.y > bounds.y) y = wa.y + gap // taskbar at the top
  else if (wa.x > bounds.x) { x = wa.x + gap; y = clamp(Math.round(anchor.y - height / 2), wa.y + gap, wa.y + wa.height - height - gap) } // left
  else if (wa.width < bounds.width && wa.x === bounds.x) { x = wa.x + wa.width - W - gap; y = clamp(Math.round(anchor.y - height / 2), wa.y + gap, wa.y + wa.height - height - gap) } // right
  popup.setBounds({ x, y, width: W, height })
}

const inside = (p, r) => r && p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height

// The popup is a process of its own: it is only made once it is wanted, and let
// go after a while closed.
function make() {
  if (popup || quitting) return
  height = 300
  busy = false
  const p = popup = new BrowserWindow({
    width: W, height, show: false, frame: false, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
    alwaysOnTop: true, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    title: 'Aesthetic Player mini player',
    webPreferences: { preload: path.join(__dirname, 'tray-preload.cjs'), contextIsolation: true, sandbox: true },
  })
  p.loadFile(path.join(__dirname, 'tray-popup.html')).catch(() => {}) // (rejects if let go while loading)
  p.on('blur', hide)
  // Ctrl+W or Alt+F4 only puts it away: a closed window can't be shown again.
  // Quitting must still be able to close it.
  p.on('close', (e) => { if (!quitting) { e.preventDefault(); hide() } })
  p.on('closed', () => { if (popup === p) { clearInterval(leaveTimer); popup = null } })
  p.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  p.webContents.on('will-navigate', (e) => e.preventDefault())
}
function drop() {
  clearInterval(leaveTimer)
  clearTimeout(idleTimer)
  wanted = ''
  popup?.destroy()
  popup = null
}

function open(by = 'click') {
  if (!tray || popup?.isVisible()) return
  make()
  if (wanted !== 'click') wanted = by
  if (popup?.drawn) reveal()
}
function reveal() {
  if (!wanted || !popup) return
  wanted = ''
  clearTimeout(idleTimer)
  popup.used = true
  position()
  popup.show()
  popup.focus()
  popup.webContents.send('tray:opened')
  // Close a moment after the pointer is away from both the icon and the popup.
  let outSince = 0
  clearInterval(leaveTimer)
  leaveTimer = setInterval(() => {
    const c = screen.getCursorScreenPoint()
    if (busy || inside(c, popup.getBounds()) || inside(c, tray.getBounds())) { outSince = 0; return }
    if (!outSince) outSince = Date.now()
    else if (Date.now() - outSince > 700) hide()
  }, 150)
}
function hide() {
  wanted = ''
  clearInterval(leaveTimer)
  if (!popup?.isVisible()) return
  hiddenAt = Date.now()
  popup.hide()
  idleTimer = setTimeout(drop, IDLE_MS)
}
function toggle() {
  // A click on the icon also takes focus away from the popup (which hides it);
  // don't reopen it straight away in that case.
  if (popup?.isVisible()) hide()
  else if (Date.now() - hiddenAt > 300) open()
}

function start({ hub, show, icon, window }) {
  if (process.platform !== 'win32' && process.env.AP_TRAY !== '1') return
  // Crisp at 100% and 200% screen scaling (Windows shows tray icons at 16 px).
  const img = nativeImage.createEmpty()
  img.addRepresentation({ scaleFactor: 1, buffer: fs.readFileSync(path.join(__dirname, 'tray-icons', '16x16.png')) })
  img.addRepresentation({ scaleFactor: 2, buffer: fs.readFileSync(path.join(__dirname, 'tray-icons', '32x32.png')) })
  tray = new Tray(img.isEmpty() ? nativeImage.createFromPath(icon).resize({ width: 16, height: 16, quality: 'best' }) : img)
  tray.setToolTip('Aesthetic Player')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Aesthetic Player', click: show },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]))
  tray.on('click', toggle)
  const stopHover = () => { clearTimeout(warmTimer); clearTimeout(hoverTimer) }
  tray.on('mouse-enter', () => {
    stopHover()
    warmTimer = setTimeout(make, 100) // resting on the icon: load it while the delay runs
    hoverTimer = setTimeout(() => open('hover'), 250)
  })
  tray.on('mouse-leave', () => {
    stopHover()
    if (popup && !popup.used && wanted !== 'click') drop() // the pointer was only passing
  })

  app.once('before-quit', () => { quitting = true })
  // Closing the main window still quits the app.
  window()?.once('closed', () => { stopHover(); drop(); tray?.destroy(); tray = null })

  const fromPopup = (e) => e.sender === popup?.webContents
  ipcMain.handle('tray:get', (e) => (fromPopup(e) ? hub.snapshot() : null))
  ipcMain.handle('tray:cmd', (e, cmd) => {
    if (!fromPopup(e)) return null
    if (cmd?.type === 'show') { hide(); show(); return { ok: true } }
    return hub.command(cmd).catch((err) => ({ ok: false, error: err.message }))
  })
  ipcMain.handle('tray:search', (e, q) => (fromPopup(e) ? hub.search(q).then((r) => ({ ok: true, ...r }), (err) => ({ ok: false, error: err.message })) : null))
  ipcMain.on('tray:height', (e, h) => {
    if (!fromPopup(e)) return
    height = Math.max(120, Math.min(Math.round(h), 640))
    if (popup.isVisible()) return position()
    // The first report says the state is drawn; a moment later it is painted too.
    const p = popup
    if (!p.drawn) setTimeout(() => { p.drawn = true; if (p === popup) reveal() }, 30)
  })
  ipcMain.on('tray:hide', (e) => { if (fromPopup(e)) hide() })
  ipcMain.on('tray:busy', (e, b) => { if (fromPopup(e)) busy = Boolean(b) })
  hub.onChange((s) => { if (popup?.isVisible()) popup.webContents.send('tray:state', s) })
}

module.exports = { start, open, hide }
