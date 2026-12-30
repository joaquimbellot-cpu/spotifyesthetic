// Memory test (developers only, not part of the app; see run.sh).
// Runs the real desktop app (electron/main.cjs) against fake Spotify / YouTube
// servers and records memory use (PSS) per process over a scripted session:
// 30 songs in Aesthetic mode, Focus mode, back, window hidden, shown again.
const path = require('node:path')
const { app, protocol, session, BrowserWindow, webContents, contentTracing } = require('electron')
const fs = require('node:fs')
const fakes = require('./fakes.cjs')

const APP_MAIN = process.env.MT_APP_MAIN || path.join(__dirname, '..', 'electron', 'main.cjs')
const DIR = path.join(__dirname, 'out')
fs.mkdirSync(DIR, { recursive: true })
const OUT = process.env.MT_OUT || path.join(DIR, `memory-${process.env.MT_TAG || 'run'}.json`)
const SONGS = +(process.env.MT_SONGS || 30)
// (The app itself may take 30 s before its page loads: it waits that long for Widevine.)
const WAIT_S = +(process.env.MT_WAIT_S || 60)
const SETTINGS = JSON.parse(process.env.MT_SETTINGS || '{}')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

app.whenReady().then(() => {
  session.defaultSession.protocol.handle('https', (req) => fakes.handle(req))
})

let injected = false
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (e, _l, msg) => { const m = e?.message ?? msg; if (typeof m === 'string' && m.startsWith('[mt]')) console.log(m) })
  wc.on('did-finish-load', () => {
    const url = wc.getURL()
    if (injected || !url.startsWith('http://127.0.0.1')) return
    injected = true
    const tok = JSON.stringify({ access_token: 'fake', refresh_token: 'r', expires_at: Date.now() + 3600e3 })
    wc.executeJavaScript(`localStorage.setItem('sp-token', ${JSON.stringify(tok)});
      localStorage.setItem('own-youtube-key', 'fake');
      localStorage.setItem('player-settings', ${JSON.stringify(JSON.stringify(SETTINGS))});
      location.reload()`)
  })
})

function pss(pid) {
  try {
    const t = fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8')
    return +(t.match(/^Pss:\s+(\d+)/m)?.[1] || 0)
  } catch { return 0 }
}

async function sample(label) {
  const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('http://127.0.0.1'))
  const names = {}
  if (win) {
    names[win.webContents.getOSProcessId()] = 'app page'
    for (const f of win.webContents.mainFrame.framesInSubtree) {
      if (f === win.webContents.mainFrame) continue
      const h = (() => { try { return new URL(f.url).hostname } catch { return f.url } })()
      if (f.osProcessId && !names[f.osProcessId]) names[f.osProcessId] = h.includes('youtube') ? 'YouTube video' : h.includes('scdn') ? 'Spotify player' : h
    }
  }
  const procs = app.getAppMetrics().map((m) => {
    const name = m.type === 'Browser' ? 'main (browser)' : m.type === 'GPU' ? 'GPU' : names[m.pid] || (m.type === 'Utility' ? `utility: ${m.serviceName || m.name || ''}` : m.type)
    return { pid: m.pid, type: m.type, name, pssKB: pss(m.pid), wsKB: m.memory.workingSetSize }
  })
  let page = null
  if (win) {
    page = await win.webContents.executeJavaScript(`({ heapMB: performance.memory ? +(performance.memory.usedJSHeapSize/1048576).toFixed(1) : null,
      nodes: document.getElementsByTagName('*').length, iframes: document.querySelectorAll('iframe').length, ytOn: !!document.querySelector('.ytbg.on'), mvon: !!document.querySelector('#aes.mvon'), lyric: document.querySelector('.lyrics .cur:not(.out)')?.innerText?.slice(0,40) || null,
      yt: (() => { const f = document.querySelector('.ytbg iframe'); return f ? f.getBoundingClientRect().width + 'x' + f.getBoundingClientRect().height + ' (layout ' + f.offsetWidth + 'x' + f.offsetHeight + ')' : null })() })`).catch((e) => ({ err: e.message }))
  }
  if (win && process.env.MT_SHOTS) { try { const im = await win.webContents.capturePage(); fs.writeFileSync(path.join(DIR, `shot-${process.env.MT_TAG || 'x'}-${label.replace(/\W+/g, '_')}.png`), im.toPNG()) } catch (e) { console.log('[mt] shot failed', e.message) } }
  const total = procs.reduce((a, p) => a + p.pssKB, 0)
  const row = { label, t: Math.round(process.uptime()), totalMB: +(total / 1024).toFixed(1), page, procs }
  console.log(`[mt] ${label}: total ${row.totalMB} MB  ` + procs.map((p) => `${p.name}=${(p.pssKB / 1024).toFixed(0)}`).join(' ') + '  ' + JSON.stringify(page))
  return row
}

async function dump(label) {
  if (!process.env.MT_DUMP) return
  await contentTracing.startRecording({ included_categories: ['disabled-by-default-memory-infra'], excluded_categories: ['*'],
    memory_dump_config: { triggers: [{ mode: 'detailed', periodic_interval_ms: 2000 }] } })
  await sleep(4500)
  const f = await contentTracing.stopRecording(path.join(DIR, `trace-${label.replace(/\W+/g, '_')}-${process.env.MT_TAG || 'x'}.json`))
  console.log('[mt] trace', f)
}

async function key(k) {
  const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('http://127.0.0.1'))
  await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)} }))`)
}

app.whenReady().then(async () => {
  const rows = []
  let code = 0
  try {
    const giveUp = Date.now() + WAIT_S * 1000
    while (!injected) {
      if (Date.now() > giveUp) throw new Error(`the app page did not load within ${WAIT_S} s`)
      await sleep(200)
    }
    await sleep(3000)
    const start = Date.now()
    await sleep(Math.max(0, fakes.T0 + fakes.SONG_MS * 2 - Date.now()))
    rows.push(await sample('aesthetic, song 2'))
    const end = fakes.T0 + fakes.SONG_MS * SONGS
    while (Date.now() < end) {
      await sleep(Math.min(fakes.SONG_MS * 5, end - Date.now()))
      rows.push(await sample(`aesthetic, song ${Math.floor((Date.now() - fakes.T0) / fakes.SONG_MS)}`))
    }
    await dump('aes-end')
    if (process.env.MT_SHORT) { fs.writeFileSync(OUT, JSON.stringify(rows, null, 1)); app.exit(0); return }
    await key('f'); await sleep(20000)
    rows.push(await sample('focus mode'))
    await key('f'); await sleep(20000)
    rows.push(await sample('back to aesthetic'))
    await key('k'); await sleep(25000)
    rows.push(await sample('lyrics screen'))
    await key('k'); await sleep(5000)
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('http://127.0.0.1'))
    win.minimize(); win.hide()
    await sleep(30000)
    rows.push(await sample('window hidden'))
    win.show()
    await sleep(15000)
    rows.push(await sample('shown again'))
    void start
  } catch (e) {
    console.error('[mt] failed', e)
    code = 1
  }
  fs.writeFileSync(OUT, JSON.stringify(rows, null, 1))
  app.exit(code)
})

require(APP_MAIN)
