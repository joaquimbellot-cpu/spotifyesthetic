// Self-check used by the automated tests (CI) on Windows and Linux.
// Runs only when the app is started with AP_SMOKE_TEST=<folder>: it waits for the
// player page to load, checks what Spotify needs to play music inside the app
// (Widevine copy protection and the audio/video formats), writes report.json and
// screenshot.png into that folder, then quits. Normal launches never load it.
const { app, components, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

// Waits for React to draw (the page, its fonts, then two frames so the screenshot has it),
// and gives up after 3 s so that a page which never draws is checked as it is.
const DRAWN = `new Promise((done) => {
  const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  const look = async () => {
    if (!document.querySelector('#root')?.children.length) return setTimeout(look, 50)
    await frames(); await document.fonts.ready; await frames()
    done()
  }
  setTimeout(done, 3000)
  look()
})`

const PAGE_CHECKS = `(async () => {
  const r = { title: document.title, hasRoot: !!document.querySelector('#root')?.children.length, desktop: window.desktop ? { isApp: window.desktop.isApp, platform: window.desktop.platform } : null }
  r.text = (document.body?.innerText || '').slice(0, 300)
  const mse = (t) => { try { return window.MediaSource ? MediaSource.isTypeSupported(t) : false } catch { return false } }
  r.codecs = {
    aac: mse('audio/mp4; codecs="mp4a.40.2"'),
    h264: mse('video/mp4; codecs="avc1.42E01E"'),
    vp9: mse('video/webm; codecs="vp9"'),
    opus: mse('audio/webm; codecs="opus"'),
  }
  try {
    const access = await navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{
      initDataTypes: ['cenc'],
      audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }],
    }])
    r.widevine = access.keySystem
    // Creating the keys is what loads Widevine, so failing there fails the check; the policy query is only for the report.
    try {
      const keys = await access.createMediaKeys()
      try { await keys.getStatusForPolicy?.({ minHdcpVersion: '1.0' }); r.widevineKeys = 'ok' } catch (e) { r.widevineKeys = 'mediakeys ok, policy: ' + e.message }
    } catch (e) { r.widevineKeys = 'FAILED: ' + e.message }
  } catch (e) { r.widevine = 'NOT AVAILABLE: ' + e.message }
  try {
    await new Promise((ok, bad) => {
      if (window.Spotify) return ok()
      const s = document.createElement('script')
      s.src = 'https://sdk.scdn.co/spotify-player.js'
      const t = setTimeout(() => bad(new Error('timeout')), 20000)
      window.onSpotifyWebPlaybackSDKReady = () => { clearTimeout(t); ok() }
      s.onerror = () => { clearTimeout(t); bad(new Error('script failed to load')) }
      document.body.appendChild(s)
    })
    r.spotifySdk = typeof window.Spotify?.Player === 'function' ? 'loaded' : 'missing'
  } catch (e) { r.spotifySdk = 'FAILED: ' + e.message }
  return r
})()`

exports.run = async function smoke(win, origin, outDir) {
  const report = { platform: process.platform, arch: process.arch, electron: process.versions.electron, chrome: process.versions.chrome, origin, ok: false }
  const finish = (code) => {
    try {
      fs.mkdirSync(outDir, { recursive: true })
      fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2))
    } catch (e) { console.error(e) }
    console.log('SMOKE REPORT ' + JSON.stringify(report))
    app.exit(code)
  }
  setTimeout(() => { report.error = 'timed out after 90 s'; finish(1) }, 90000)
  try {
    try { report.components = components?.status?.() } catch (e) { report.components = 'error: ' + e.message }
    // Is the local web server answering?
    const res = await fetch(origin + '/')
    report.server = res.status
    await win.webContents.executeJavaScript(DRAWN)
    Object.assign(report, await win.webContents.executeJavaScript(PAGE_CHECKS))
    try {
      const img = await win.webContents.capturePage()
      fs.mkdirSync(outDir, { recursive: true })
      fs.writeFileSync(path.join(outDir, 'screenshot.png'), img.toPNG())
    } catch (e) { report.screenshot = 'failed: ' + e.message }
    // Windows tray mini player (tray.cjs), when this build has one: open it and photograph it.
    try {
      const tray = require('./tray.cjs')
      const before = BrowserWindow.getAllWindows().length
      tray.open?.()
      // The popup is made on this first open, so give its page time to load. Once
      // shown it closes itself ~0.8 s after the pointer is away.
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const shown = () => BrowserWindow.getAllWindows().find((w) => w !== win && w.isVisible())
      for (let i = 0; i < 200 && BrowserWindow.getAllWindows().length > before && !shown(); i++) await sleep(50)
      await sleep(400)
      const pop = shown()
      report.tray = { windows: before, popupVisible: !!pop, bounds: pop?.getBounds() }
      if (pop) {
        report.tray.text = (await pop.webContents.executeJavaScript('document.body.innerText')).slice(0, 200)
        fs.writeFileSync(path.join(outDir, 'tray-popup.png'), (await pop.webContents.capturePage()).toPNG())
        tray.hide?.()
      }
    } catch (e) { report.tray = e.code === 'MODULE_NOT_FOUND' ? 'none in this build' : 'error: ' + e.message }
    report.ok = report.server === 200 && report.hasRoot && String(report.widevine).includes('widevine') && !String(report.widevineKeys).startsWith('FAILED') && report.codecs.aac
    finish(report.ok ? 0 : 1)
  } catch (e) {
    report.error = e.stack || String(e)
    finish(1)
  }
}
