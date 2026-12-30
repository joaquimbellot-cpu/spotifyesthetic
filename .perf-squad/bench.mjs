// perf-squad benchmark. Usage: .perf-squad/bench.sh [repo-or-worktree-dir] [workload...]
// Prints one JSON line per workload. No network, no secrets. Uses dev/harness.mjs
// and the pretend Spotify of THIS checkout, and measures the dist/ of the given dir.
//   lyrics / aesthetic / focus : a song playing on that screen; after it settles,
//       a WINDOW_MS window. cpu_ms = CPU of all Chromium processes in the window,
//       wall_ms = time the page's main thread was busy in the window,
//       main_cpu_ms = main-thread CPU (thread ticks). peak_rss_kb = peak summed RSS
//       of all Chromium processes (double-counts shared pages; pss_kb does not).
//   start : page load to the first song row (median of 3 loads).
// Headless Chromium, software raster (no GPU): compositor/raster CPU is higher than
// on a real computer. Env: WINDOW_MS (default 3000).
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const target = path.resolve(args[0] && !/^(lyrics|aesthetic|focus|start)$/.test(args[0]) ? args.shift() : ROOT)
const only = args
const WINDOW = +(process.env.WINDOW_MS || 3000)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// The same playwright module the harness will get, so it can be wrapped.
const require = createRequire(path.join(ROOT, 'dev', 'harness.mjs'))
const { chromium } = (() => {
  try { return require('playwright') } catch { return require(path.join(execSync('npm root -g').toString().trim(), 'playwright')) }
})()

// ---- the browser's processes (descendants of this one), from /proc ----
const HZ = 100
function tree() {
  const kids = new Map(), cpu = new Map()
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue
    try {
      const s = readFileSync(`/proc/${d}/stat`, 'utf8'), f = s.slice(s.lastIndexOf(')') + 2).split(' ')
      const pid = +d, ppid = +f[1]
      if (!kids.has(ppid)) kids.set(ppid, [])
      kids.get(ppid).push(pid)
      cpu.set(pid, ((+f[11] + +f[12]) * 1000) / HZ)
    } catch { /* gone */ }
  }
  const out = [], todo = [...(kids.get(process.pid) || [])]
  while (todo.length) { const p = todo.pop(); out.push(p); todo.push(...(kids.get(p) || [])) }
  return { pids: out, cpu }
}
const cpuNow = () => { const t = tree(); return new Map(t.pids.map((p) => [p, t.cpu.get(p)])) }
const cpuSince = (a) => { const t = tree(); return Math.round(t.pids.reduce((n, p) => n + t.cpu.get(p) - (a.get(p) || 0), 0)) }
function memory() {
  let rss = 0, pss = 0
  for (const p of tree().pids) {
    try {
      const t = readFileSync(`/proc/${p}/smaps_rollup`, 'utf8')
      rss += +(t.match(/^Rss:\s+(\d+)/m)?.[1] || 0); pss += +(t.match(/^Pss:\s+(\d+)/m)?.[1] || 0)
    } catch { /* gone */ }
  }
  return { rss, pss }
}

// ---- wrap the launch: no web fonts, note the first song row, CDP from the start ----
let hook = null
const launch = chromium.launch.bind(chromium)
chromium.launch = async (o) => {
  const browser = await launch(o)
  const newContext = browser.newContext.bind(browser)
  browser.newContext = async (co) => {
    const ctx = await newContext(co)
    const route = ctx.route.bind(ctx)
    ctx.route = (m, h) => route(m, (r) => (/(^|\.)fonts\.g(oogleapis|static)\.com$/.test(new URL(r.request().url()).hostname) ? r.abort() : h(r)))
    await ctx.addInitScript(() => {
      window.__bench = { long: [] }
      new PerformanceObserver((l) => window.__bench.long.push(...l.getEntries().map((e) => [e.startTime, e.duration]))).observe({ type: 'longtask', buffered: true })
      const see = new MutationObserver(() => { if (document.querySelector('.list .row')) { window.__bench.firstRow = performance.now(); see.disconnect() } })
      see.observe(document, { childList: true, subtree: true })
    })
    const newPage = ctx.newPage.bind(ctx)
    ctx.newPage = async () => {
      const page = await newPage()
      const wall = await ctx.newCDPSession(page), thread = await ctx.newCDPSession(page)
      await wall.send('Performance.enable', { timeDomain: 'timeTicks' })
      await thread.send('Performance.enable', { timeDomain: 'threadTicks' })
      hook = { wall, thread, cpu0: cpuNow() }
      return page
    }
    return ctx
  }
  return browser
}
const { open } = await import(path.join(ROOT, 'dev', 'harness.mjs'))

const metrics = async (s) => Object.fromEntries((await s.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
const ms = (a, b, k) => +(((b[k] - a[k]) * 1000).toFixed(1))
const dist = path.join(target, 'dist')
const print = (o) => console.log(JSON.stringify(o))

async function screen(name, mode, sel, settle) {
  const app = await open({ dist, position: 10000, settings: { mode } })
  try {
    const { page } = app
    await page.waitForSelector(sel)
    await page.waitForFunction(() => window.fake.st.listed && !window.fake.st.paused)
    await sleep(settle)
    const w0 = await metrics(hook.wall), t0 = await metrics(hook.thread), from = await page.evaluate(() => performance.now())
    const c0 = cpuNow(), began = performance.now()
    let peak = memory()
    while (performance.now() - began < WINDOW) {
      await sleep(Math.min(500, Math.max(10, WINDOW - (performance.now() - began))))
      const m = memory(); peak = { rss: Math.max(peak.rss, m.rss), pss: Math.max(peak.pss, m.pss) }
    }
    const window_ms = Math.round(performance.now() - began), cpu_ms = cpuSince(c0)
    const w1 = await metrics(hook.wall), t1 = await metrics(hook.thread)
    const long = await page.evaluate((f) => window.__bench.long.filter(([s]) => s >= f), from)
    await hook.wall.send('HeapProfiler.collectGarbage')
    const after = await metrics(hook.wall)
    if (app.errors.length) throw new Error(`page errors: ${app.errors.join('; ')}`)
    print({
      workload: name, wall_ms: ms(w0, w1, 'TaskDuration'), cpu_ms, peak_rss_kb: peak.rss, pss_kb: peak.pss,
      main_cpu_ms: ms(t0, t1, 'TaskDuration'), script_ms: ms(t0, t1, 'ScriptDuration'), style_ms: ms(t0, t1, 'RecalcStyleDuration'), layout_ms: ms(t0, t1, 'LayoutDuration'),
      layouts: w1.LayoutCount - w0.LayoutCount, recalcs: w1.RecalcStyleCount - w0.RecalcStyleCount,
      heap_kb: Math.round(after.JSHeapUsedSize / 1024), nodes: after.Nodes, long_tasks: long.length, long_task_ms: Math.round(long.reduce((a, [, d]) => a + d, 0)), window_ms,
    })
  } finally { await app.close() }
}

async function start() {
  const all = []
  for (let i = 0; i < 3; i++) {
    const app = await open({ dist })
    try {
      await app.page.waitForFunction(() => window.__bench.firstRow, null, { polling: 20 })
      const cpu_ms = cpuSince(hook.cpu0), m = await metrics(hook.thread), mem = memory()
      const p = await app.page.evaluate(() => ({ row: window.__bench.firstRow, fcp: performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint')?.startTime }))
      if (app.errors.length) throw new Error(`page errors: ${app.errors.join('; ')}`)
      all.push({ wall_ms: p.row, cpu_ms, peak_rss_kb: mem.rss, pss_kb: mem.pss, fcp_ms: p.fcp || 0, main_cpu_ms: m.TaskDuration * 1000, script_ms: m.ScriptDuration * 1000, heap_kb: m.JSHeapUsedSize / 1024 })
    } finally { await app.close() }
  }
  print({ workload: 'start', ...Object.fromEntries(Object.keys(all[0]).map((k) => [k, Math.round(all.map((x) => x[k]).sort((a, b) => a - b)[1])])) })
}

const jobs = {
  lyrics: () => screen('lyrics', 'lyr', '.lystage .wd', 3500), // the buttons fade after 2.6 s
  aesthetic: () => screen('aesthetic', 'aes', '#aes .list .row', 7500), // the side songs shrink after 6 s
  focus: () => screen('focus', 'foc', '#foc', 2000),
  start,
}
for (const [name, job] of Object.entries(jobs)) if (!only.length || only.includes(name)) await job()
