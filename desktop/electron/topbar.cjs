// Mini player outside the main window.
//
// The player window (the React app) stays in charge of the music. This file is
// a small hub around it:
//  - it keeps the latest "now playing" the window reports;
//  - it passes commands (play/pause, next, previous, play a song) and searches
//    to the window and returns the answer;
//  - it answers the GNOME top-bar button (desktop/topbar-extension) on
//    http://127.0.0.1:<port>/topbar/…, protected by a random token that only
//    this user can read (~/.config/aesthetic-player/topbar.json);
//  - on Ubuntu/GNOME it installs that top-bar button for the user.
// The Windows tray popup (tray.cjs) uses the same hub through IPC.

const { app, ipcMain, net, Notification } = require('electron')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')

const EXT_UUID = 'aesthetic-player@joaquimbellot-cpu.github.io'
const EXT_SRC = path.join(__dirname, '..', 'topbar-extension')
const CONFIG_DIR = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'aesthetic-player')
const CONFIG_FILE = path.join(CONFIG_DIR, 'topbar.json')
const ART_DIR = path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'aesthetic-player', 'art')

const token = crypto.randomBytes(24).toString('hex')
let getWin = () => null
let showWin = () => {}
let state = { loggedIn: false }
const listeners = new Set()
const pending = new Map()
let nextId = 1

// ---------- album covers: saved to a small cache so GNOME can show them ----------

const artCache = new Map() // url -> file path or promise
// (Only the GNOME button reads them; the Windows popup and other systems show the covers from Spotify directly.)
function artFile(url) {
  if (!isGnome() || !url || !/^https:\/\//.test(url)) return Promise.resolve('')
  const hit = artCache.get(url)
  if (hit) return Promise.resolve(hit)
  const file = path.join(ART_DIR, crypto.createHash('sha1').update(url).digest('hex').slice(0, 20) + '.jpg')
  if (fs.existsSync(file)) { artCache.set(url, file); return Promise.resolve(file) }
  // A download that stalls is given up, so that a later report tries again.
  const job = net.fetch(url, { signal: AbortSignal.timeout(15000) })
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .then((buf) => {
      fs.mkdirSync(ART_DIR, { recursive: true })
      fs.writeFileSync(file, Buffer.from(buf))
      artCache.set(url, file)
      return file
    })
    .catch(() => { artCache.delete(url); return '' })
  artCache.set(url, job)
  return job
}
// Keeps the cache small: removes covers not used for a week.
function pruneArt() {
  try {
    const old = Date.now() - 7 * 864e5
    for (const f of fs.readdirSync(ART_DIR)) {
      const p = path.join(ART_DIR, f)
      if (fs.statSync(p).mtimeMs < old) fs.unlinkSync(p)
    }
  } catch { /* nothing cached yet */ }
}
const withTimeout = (p, ms, fallback) => Promise.race([p, new Promise((r) => setTimeout(() => r(fallback), ms))])

// ---------- talking to the player window ----------

function setState(s) {
  state = { ...s, at: Date.now() }
  if (s.track?.image) artFile(s.track.image).then((f) => { if (state.track?.image === s.track.image) { state.track.art = f; emit() } })
  emit()
}
function emit() { for (const fn of listeners) fn(snapshot()) }

// What is playing, with the position worked out for right now.
function snapshot() {
  const win = getWin()
  if (!win) return { running: true, window: false, loggedIn: false }
  const s = state
  const out = { running: true, window: true, loggedIn: Boolean(s.loggedIn) }
  if (!s.loggedIn || !s.track) return out
  const position = s.paused ? s.position : s.position + (Date.now() - s.at)
  // The cache holds a promise while a cover downloads; the top bar needs text.
  const art = artCache.get(s.track.image)
  return {
    ...out,
    paused: s.paused,
    position: Math.max(0, Math.min(position || 0, s.track.duration || 0)),
    device: s.device || '',
    track: { ...s.track, art: s.track.art || (typeof art === 'string' ? art : '') },
  }
}

// Sends a request to the player window and waits for its answer.
function ask(kind, payload, ms = 8000) {
  const win = getWin()
  if (!win) return Promise.reject(new Error('Aesthetic Player is closed.'))
  if (!state.loggedIn) return Promise.reject(new Error('Log in to Spotify in Aesthetic Player first.'))
  const id = nextId++
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('The player did not answer.')) }, ms)
    pending.set(id, { resolve, reject, timer })
    win.webContents.send('topbar:ask', { id, kind, payload })
  })
}

async function command(cmd) {
  if (cmd?.type === 'show') { showWin(); return { ok: true } }
  await ask('cmd', cmd)
  return { ok: true }
}

async function search(q) {
  const term = String(q || '').trim().slice(0, 100)
  if (!term) return { tracks: [] }
  const res = await ask('search', term)
  const tracks = (res?.tracks || []).slice(0, 8)
  await withTimeout(Promise.all(tracks.map(async (t) => { t.art = await artFile(t.thumb) })), 2500)
  return { tracks: tracks.map((t) => ({ ...t, art: t.art || '' })) }
}

ipcMain.on('topbar:state', (e, s) => {
  if (e.sender !== getWin()?.webContents) return
  setState(s && typeof s === 'object' ? s : { loggedIn: false })
})
ipcMain.on('topbar:answer', (e, { id, ok, value, error } = {}) => {
  const p = pending.get(id)
  if (!p) return
  pending.delete(id)
  clearTimeout(p.timer)
  ok ? p.resolve(value) : p.reject(new Error(error || 'Something went wrong.'))
})

// ---------- HTTP routes for the GNOME top-bar button ----------

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(obj))
}
function readBody(req) {
  return new Promise((resolve) => {
    let data = ''
    req.on('data', (c) => { data += c; if (data.length > 1e5) req.destroy() })
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')) } catch { resolve({}) } })
  })
}

// Returns true when the request was for the top bar (and has been answered).
function handle(req, res, url) {
  if (!url.pathname.startsWith('/topbar/')) return false
  // Only the top-bar button knows the token. Web pages can't send this header
  // to us (it would need permission we never give), so they can't press play.
  // Compare bytes: a header with characters above ASCII has more bytes than characters.
  const given = Buffer.from(String(req.headers['x-topbar-token'] || ''))
  const want = Buffer.from(token)
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    send(res, 403, { error: 'forbidden' })
    return true
  }
  const fail = (e) => send(res, 200, { ok: false, error: e.message })
  if (url.pathname === '/topbar/state' && req.method === 'GET') send(res, 200, snapshot())
  else if (url.pathname === '/topbar/search' && req.method === 'GET') search(url.searchParams.get('q')).then((r) => send(res, 200, { ok: true, ...r }), fail)
  else if (url.pathname === '/topbar/cmd' && req.method === 'POST') readBody(req).then(command).then((r) => send(res, 200, r), fail)
  else send(res, 404, { error: 'not found' })
  return true
}

// ---------- GNOME top-bar button: install it for this user ----------

const run = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: 5000 }, (err, stdout) => resolve(err ? null : String(stdout).trim()))
})
// null when it could not be read (an empty list reads as '@as []'): writing over
// a list we have not seen would switch off the person's other extensions.
const parseList = (s) => {
  if (!s) return null
  try { return JSON.parse(s.replace(/^@as\s*/, '').replace(/'/g, '"')) } catch { return null }
}
const gvList = (list) => `[${list.map((x) => `'${x}'`).join(', ')}]`

function isGnome() {
  return process.platform === 'linux' && /gnome/i.test(`${process.env.XDG_CURRENT_DESKTOP || ''}:${process.env.DESKTOP_SESSION || ''}`)
}

async function installExtension() {
  const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share')
  const dest = path.join(dataHome, 'gnome-shell', 'extensions', EXT_UUID)
  const meta = JSON.parse(fs.readFileSync(path.join(EXT_SRC, 'metadata.json'), 'utf8'))
  // Newer GNOME versions than the ones listed refuse to load an extension; the
  // button only uses long-stable parts of GNOME, so add the running version.
  const ver = parseInt(String(await run('gnome-shell', ['--version'])).replace(/^\D+/, ''), 10)
  if (ver >= 45 && !meta['shell-version'].includes(String(ver))) meta['shell-version'].push(String(ver))
  const firstTime = !fs.existsSync(path.join(dest, 'metadata.json'))
  // Copy the files that are missing or different (an update shows after the next login).
  const files = { 'metadata.json': Buffer.from(JSON.stringify(meta, null, 2) + '\n') }
  for (const f of fs.readdirSync(EXT_SRC)) if (f !== 'metadata.json') files[f] = fs.readFileSync(path.join(EXT_SRC, f))
  fs.mkdirSync(dest, { recursive: true })
  // Marks an install still to be switched on. Made before the files, so that a
  // launch cut short or a gsettings failure is made up for by a later one.
  const pending = path.join(dest, '.not-switched-on')
  if (firstTime) fs.writeFileSync(pending, '')
  for (const [f, data] of Object.entries(files)) {
    let cur = null
    try { cur = fs.readFileSync(path.join(dest, f)) } catch { /* new file */ }
    if (!cur || !cur.equals(data)) fs.writeFileSync(path.join(dest, f), data)
  }

  // Switch it on, once (if the person switches it off later, it stays off).
  // It shows up the next time they log in.
  if (!fs.existsSync(pending)) return
  const result = await switchOn(!firstTime)
  if (!result) return
  fs.rmSync(pending, { force: true })

  if (result === 'on' && Notification.isSupported()) {
    new Notification({
      title: 'Top-bar player added',
      body: 'Log out and back in once, then hover the ♪ at the top of your screen to control the music.',
    }).show()
  }
}

// Adds the button to GNOME's lists. 'on' or 'off' says how it ended up, null that
// gsettings failed. On a retry, "switched off" is the person's choice and stays.
async function switchOn(retry) {
  const get = async (key) => parseList(await run('gsettings', ['get', 'org.gnome.shell', key]))
  const set = async (key, list) => (await run('gsettings', ['set', 'org.gnome.shell', key, gvList(list)])) !== null
  const disabled = await get('disabled-extensions')
  const enabled = await get('enabled-extensions')
  if (!disabled || !enabled) return null
  if (disabled.includes(EXT_UUID)) {
    if (retry) return 'off'
    if (!await set('disabled-extensions', disabled.filter((x) => x !== EXT_UUID))) return null
  }
  if (!enabled.includes(EXT_UUID) && !await set('enabled-extensions', [...enabled, EXT_UUID])) return null
  return 'on'
}

// ---------- start / stop ----------

function start({ port, window, show }) {
  getWin = window
  showWin = show
  try {
    fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 })
    fs.writeFileSync(CONFIG_FILE, JSON.stringify({ port, token, pid: process.pid }), { mode: 0o600 })
    fs.chmodSync(CONFIG_FILE, 0o600)
  } catch (e) { console.error('Top bar: could not write its settings file:', e) }
  if (process.platform === 'linux') pruneArt()
  if (isGnome() && process.env.AP_NO_TOPBAR !== '1') installExtension().catch((e) => console.error('Top bar: could not install the GNOME button:', e))
}

// The window reloaded or closed: forget what it said until it reports again.
function reset() { setState({ loggedIn: false }) }

function stop() {
  try {
    const cur = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))
    if (cur.token === token) fs.unlinkSync(CONFIG_FILE)
  } catch { /* already gone */ }
}

module.exports = { start, stop, reset, handle, command, search, snapshot, onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn) } }
