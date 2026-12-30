// Opens the built app (dist/) in a headless browser against the pretend Spotify
// in fake-spotify.js. Developers only; needs Playwright installed somewhere node
// can find it (it is not a dependency of the app).
//
//   import { open } from './harness.mjs'
//   const { page, close } = await open({ settings: { mode: 'foc' }, songMs: 20000 })
//
// `closing(f)` runs f and then closes whatever it opened, also when it threw.
//
// Options go to fake-spotify.js (songMs, position, index, playing, paused, words,
// lyrics, lines, liked, playlists, settings…), plus: dist, width, height,
// scale, record (a folder to save a video of the run in).
import { AsyncLocalStorage } from 'node:async_hooks'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const { chromium } = (() => {
  try { return require('playwright') } catch { return require(path.join(execSync('npm root -g').toString().trim(), 'playwright')) }
})()
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' }

export function serve(dist) {
  const server = createServer((req, res) => {
    let f, body
    // A build that runs meanwhile empties dist/: that must not end the whole run.
    try {
      f = path.join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname))
      if (!f.startsWith(dist) || !existsSync(f) || !statSync(f).isFile()) f = path.join(dist, 'index.html')
      body = readFileSync(f)
    } catch (e) { return res.writeHead(500).end(e.message) }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' })
    res.end(body)
  })
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${server.address().port}`, stop: () => server.close() })))
}

// Album covers: two-colour gradients with a shape, different for every album.
function cover(n, size) {
  const h = (n * 67) % 360, h2 = (h + 40 + (n % 4) * 35) % 360, l = 38 + (n % 5) * 7
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${h} 75% ${l}%)"/><stop offset="1" stop-color="hsl(${h2} 80% ${l - 14}%)"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><circle cx="${30 + (n * 13) % 40}" cy="${35 + (n * 7) % 30}" r="${16 + (n % 4) * 5}" fill="hsl(${h2} 90% 72%)" opacity=".85"/><path d="M0 ${70 + n % 12} Q 30 ${52 + n % 20} 60 ${72 - n % 9} T 100 66 V100 H0Z" fill="hsl(${h} 60% 14%)" opacity=".8"/></svg>`
}

const group = new AsyncLocalStorage()
export const over = () => Boolean(group.getStore()?.over)

export async function closing(f) {
  const mine = { apps: [], over: false }
  try { return await group.run(mine, f) } finally {
    mine.over = true
    await Promise.all(mine.apps.map((a) => a.close().catch(() => {})))
  }
}

// Jobs that run side by side go on after one of them has failed its group: they
// get no new browser.
export async function open(options) {
  const mine = group.getStore(), tooLate = () => new Error('this group of checks is over')
  if (mine?.over) throw tooLate()
  const app = await launch(options)
  if (mine?.over) { await app.close(); throw tooLate() }
  mine?.apps.push(app)
  return app
}

async function launch({ dist = path.join(HERE, '..', 'dist'), width = 1440, height = 900, scale = 1, record, ...fake } = {}) {
  const root = path.resolve(dist)
  if (!existsSync(path.join(root, 'index.html'))) throw new Error(`No build in ${root}: run npm run build first`)
  const web = await serve(root)
  let browser
  const stop = async () => { try { await browser?.close() } finally { web.stop() } }
  try {
    browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
    return await show(browser, web, { width, height, scale, record, fake, stop })
  } catch (e) {
    await stop().catch(() => {})
    throw e
  }
}

async function show(browser, web, { width, height, scale, record, fake, stop }) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, ...(record ? { recordVideo: { dir: record, size: { width, height } } } : null) })
  const cors = { 'access-control-allow-origin': '*' }
  let sdkDown = Boolean(fake.sdkDown)
  await ctx.route((u) => u.origin !== web.url, async (route) => {
    const u = new URL(route.request().url())
    if (u.hostname === 'i.scdn.co') { const [n, s] = u.pathname.split('/').pop().split('-'); return route.fulfill({ contentType: 'image/svg+xml', headers: cors, body: cover(+n || 0, +s || 300) }) }
    if (u.hostname === 'sdk.scdn.co') return sdkDown ? route.abort() : route.fulfill({ contentType: 'text/javascript', body: 'window.Spotify={Player:window.fake.Player};window.onSpotifyWebPlaybackSDKReady&&window.onSpotifyWebPlaybackSDKReady()' })
    if (/^fonts\.g(oogleapis|static)\.com$/.test(u.hostname)) return route.continue().catch(() => {})
    return route.abort()
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED/.test(m.text())) errors.push(m.text()) })
  await page.addInitScript({ content: `window.__fakeOptions=${JSON.stringify(fake)};\n${readFileSync(path.join(HERE, 'fake-spotify.js'), 'utf8')}` })
  await page.goto(web.url)
  return { page, ctx, browser, errors, url: web.url, setSdkDown: (v) => { sdkDown = v }, close: async () => { try { await ctx.close() } finally { await stop() } } }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
