// perf-squad profiler. Usage: node .perf-squad/profile.mjs <mode> [name...]
//   cpu     threads (per-process/thread CPU from /proc) + JS sampling profile (CDP Profiler)
//   trace   Chrome trace of every process -> folded stacks weighted by thread CPU
//   heap    JS allocation sampling (bytes allocated, collected ones included)
//   layers  composited layers on each screen, and a memory-infra dump
//   ablate  CPU of each screen with one CSS thing switched off at a time
//   styles  CPU of the lyrics screen in each of its nine styles
//   start   page load: request waterfall, and time to first row at 0/40/200 ms latency
// Needs a profiling build (not minified, with source maps) in $PDIST (default
// .perf-squad/raw/pdist): npx vite build --sourcemap --minify false --outDir .perf-squad/raw/pdist
// Same harness, pretend Spotify, settle times and blocked web fonts as bench.mjs.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { flame } from './flamegraph.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, '..')
const RAW = path.join(HERE, 'raw'), FLAME = path.join(HERE, 'flame')
mkdirSync(RAW, { recursive: true }); mkdirSync(FLAME, { recursive: true })
const PDIST = process.env.PDIST || path.join(RAW, 'pdist')
const [mode, ...only] = process.argv.slice(2)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const require = createRequire(path.join(ROOT, 'dev', 'harness.mjs'))
const { chromium } = (() => {
  try { return require('playwright') } catch { return require(path.join(execSync('npm root -g').toString().trim(), 'playwright')) }
})()

let onBrowser = null, onPage = null, last = null
const launch = chromium.launch.bind(chromium)
chromium.launch = async (o) => {
  const browser = await launch(o)
  if (onBrowser) await onBrowser(browser)
  const newContext = browser.newContext.bind(browser)
  browser.newContext = async (co) => {
    const ctx = await newContext(co)
    const route = ctx.route.bind(ctx)
    ctx.route = (m, h) => route(m, (r) => (/(^|\.)fonts\.g(oogleapis|static)\.com$/.test(new URL(r.request().url()).hostname) ? r.abort() : h(r)))
    await ctx.addInitScript(() => {
      window.__bench = {}
      const see = new MutationObserver(() => { if (document.querySelector('.list .row')) { window.__bench.firstRow = performance.now(); see.disconnect() } })
      see.observe(document, { childList: true, subtree: true })
    })
    const newPage = ctx.newPage.bind(ctx)
    ctx.newPage = async () => {
      const page = await newPage()
      last = { page, ctx, browser }
      if (onPage) await onPage(page, ctx)
      return page
    }
    return ctx
  }
  return browser
}
const { open } = await import(path.join(ROOT, 'dev', 'harness.mjs'))

export const SCREENS = {
  lyrics: { settings: { mode: 'lyr' }, sel: '.lystage .wd', settle: 3500 },
  aesthetic: { settings: { mode: 'aes' }, sel: '#aes .list .row', settle: 7500 },
  focus: { settings: { mode: 'foc' }, sel: '#foc', settle: 2000 },
}
const wanted = Object.keys(SCREENS).filter((n) => !only.length || only.includes(n))

async function screen(name, extra = {}) {
  const s = SCREENS[name]
  const app = await open({ dist: PDIST, position: 10000, settings: { ...s.settings, ...extra } })
  await app.page.waitForSelector(s.sel, { state: 'attached' })
  await app.page.waitForFunction(() => window.fake.st.listed && !window.fake.st.paused)
  await sleep(s.settle)
  return app
}

// ---- threads of the browser's processes, from /proc (10 ms ticks) ----
function threads() {
  const kids = new Map()
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue
    try {
      const s = readFileSync(`/proc/${d}/stat`, 'utf8'), ppid = +s.slice(s.lastIndexOf(')') + 2).split(' ')[1]
      if (!kids.has(ppid)) kids.set(ppid, [])
      kids.get(ppid).push(+d)
    } catch { /* gone */ }
  }
  const out = new Map(), todo = [...(kids.get(process.pid) || [])]
  while (todo.length) {
    const p = todo.pop(); todo.push(...(kids.get(p) || []))
    try {
      const cmd = readFileSync(`/proc/${p}/cmdline`, 'utf8')
      const type = cmd.match(/--type=([\w-]+)/)?.[1] || 'browser'
      const sub = cmd.match(/--utility-sub-type=([\w.]+)/)?.[1]
      for (const t of readdirSync(`/proc/${p}/task`)) {
        const s = readFileSync(`/proc/${p}/task/${t}/stat`, 'utf8'), f = s.slice(s.lastIndexOf(')') + 2).split(' ')
        const comm = s.slice(s.indexOf('(') + 1, s.lastIndexOf(')')).replace(/\/\d+$|\d+$/, '')
        out.set(`${p}:${t}`, { proc: sub ? `utility:${sub.split('.').pop()}` : type, thread: comm, ms: (+f[11] + +f[12]) * 10 })
      }
    } catch { /* gone */ }
  }
  return out
}
function cpuBetween(a, b) {
  const sum = new Map()
  for (const [k, v] of b) {
    const d = v.ms - (a.get(k)?.ms || 0)
    if (d > 0) sum.set(`${v.proc};${v.thread}`, (sum.get(`${v.proc};${v.thread}`) || 0) + d)
  }
  return [...sum].sort((x, y) => y[1] - x[1])
}
async function cpuFor(ms) {
  const a = threads(), t = performance.now()
  await sleep(ms)
  const rows = cpuBetween(a, threads()), wall = performance.now() - t
  return { wall, total: rows.reduce((n, r) => n + r[1], 0), rows }
}

// ---- source maps ----
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const maps = new Map()
function loadMap(file) {
  if (maps.has(file)) return maps.get(file)
  let out = null
  try {
    const m = JSON.parse(readFileSync(path.join(PDIST, 'assets', `${file}.map`), 'utf8'))
    const lines = []
    let src = 0, sl = 0, sc = 0
    for (const line of m.mappings.split(';')) {
      let gc = 0
      const segs = []
      for (const seg of line.split(',')) {
        if (!seg) continue
        const v = []
        let n = 0, shift = 0
        for (const ch of seg) {
          const d = B64.indexOf(ch)
          n += (d & 31) << shift
          if (d & 32) shift += 5
          else { v.push(n & 1 ? -(n >>> 1) : n >>> 1); n = 0; shift = 0 }
        }
        gc += v[0]
        if (v.length > 1) { src += v[1]; sl += v[2]; sc += v[3]; segs.push([gc, src, sl]) }
      }
      lines.push(segs)
    }
    out = { lines, sources: m.sources }
  } catch { /* not ours */ }
  maps.set(file, out)
  return out
}
const short = (s) => s.replace(/^(\.\.\/)+/, '').replace(/.*node_modules\//, 'node_modules/')
function orig(url, line, col = 0) { // 0-based in, 'file:line' out
  const file = url?.split('/').pop()
  const m = file && loadMap(file)
  const segs = m ? m.lines[line] : null
  if (!segs?.length) return null
  let best = segs[0]
  for (const s of segs) if (s[0] <= col) best = s
  return `${short(m.sources[best[1]])}:${best[2] + 1}`
}
const label = (cf) => {
  const at = cf.url && (orig(cf.url, cf.lineNumber, cf.columnNumber) || `${cf.url.split('/').pop() || cf.url}:${cf.lineNumber + 1}`)
  return `${cf.functionName || (cf.url ? '(anonymous)' : '(native)')}${at ? ` (${at})` : ''}`.replace(/;/g, ',')
}
const add = (map, k, v) => map.set(k, (map.get(k) || 0) + v)
const writeFolded = (file, map) => writeFileSync(path.join(FLAME, file), [...map].filter(([, v]) => v >= 1).map(([k, v]) => `${k} ${Math.round(v)}`).join('\n') + '\n')

// ---- CDP sampling profile -> folded stacks (µs), and self time by source line ----
function foldCpu(profile, folded, lines, root) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n])), parent = new Map()
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id)
  const self = new Map()
  profile.samples.forEach((id, i) => add(self, id, Math.max(0, profile.timeDeltas[i + 1] ?? 0)))
  for (const [id, us] of self) {
    const stack = []
    for (let x = id; x; x = parent.get(x)) { const n = byId.get(x); if (n.callFrame.functionName !== '(root)') stack.unshift(label(n.callFrame)) }
    const top = byId.get(id).callFrame.functionName
    if (top === '(idle)') { add(lines, `(idle)`, us); continue }
    add(folded, [root, ...stack].join(';'), us)
    const n = byId.get(id), ticks = (n.positionTicks || []).reduce((a, t) => a + t.ticks, 0)
    for (const t of n.positionTicks || []) add(lines, `${n.callFrame.functionName || '(anonymous)'} ${orig(n.callFrame.url, t.line - 1, 999) || n.callFrame.url}`, (us * t.ticks) / ticks)
    if (!ticks) add(lines, label(n.callFrame), us)
  }
}
function topLines(lines, n = 30) {
  return [...lines].filter(([k]) => k !== '(idle)').sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / 1000).toFixed(1)}ms ${k}`)
}

const modes = {
  async cpu() {
    for (const name of wanted) {
      const app = await screen(name)
      try {
        const c = await cpuFor(15000)
        const th = new Map(c.rows.map(([k, v]) => [`${name};${k}`, v * 1000]))
        writeFolded(`threads-${name}.folded`, th)
        flame(path.join(FLAME, `threads-${name}.svg`), th, `${name}: CPU by process and thread, 15 s (µs)`)
        console.log(`\n## ${name}: all-process CPU ${c.total} ms in ${Math.round(c.wall)} ms = ${(100 * c.total / c.wall).toFixed(1)}% of one core`)
        for (const [k, v] of c.rows.slice(0, 14)) console.log(`  ${(100 * v / c.total).toFixed(1)}%  ${v}ms  ${k}`)
        const s = await app.ctx.newCDPSession(app.page)
        await s.send('Profiler.enable')
        await s.send('Profiler.setSamplingInterval', { interval: 100 })
        await s.send('Profiler.start')
        await sleep(20000)
        const { profile } = await s.send('Profiler.stop')
        writeFileSync(path.join(RAW, `${name}.cpuprofile`), JSON.stringify(profile))
        const folded = new Map(), lines = new Map()
        foldCpu(profile, folded, lines, name)
        writeFolded(`js-${name}.folded`, folded)
        flame(path.join(FLAME, `js-${name}.svg`), folded, `${name}: main-thread JS samples, 20 s (µs, idle left out)`)
        const busy = [...folded.values()].reduce((a, b) => a + b, 0)
        console.log(`  JS profile: ${(busy / 1000).toFixed(0)} ms non-idle of 20000 ms. Top lines by self time:`)
        for (const l of topLines(lines)) console.log('   ', l)
      } finally { await app.close() }
    }
  },

  async trace() {
    const names = [...wanted, ...(!only.length || only.includes('start') ? ['start'] : [])]
    const categories = ['-*', 'toplevel', 'devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.invalidationTracking', 'blink', 'blink.animations', 'cc', 'viz', 'gpu', 'v8', 'v8.execute', 'loading', '__metadata']
    for (const name of names) {
      let app, buf, secs = 5
      if (name === 'start') {
        onBrowser = (b) => b.startTracing(undefined, { categories })
        app = await open({ dist: PDIST })
        onBrowser = null
        await app.page.waitForFunction(() => window.__bench.firstRow, null, { polling: 20 })
        buf = await app.browser.stopTracing()
      } else {
        app = await screen(name)
        await app.browser.startTracing(app.page, { categories })
        await sleep(secs * 1000)
        buf = await app.browser.stopTracing()
      }
      await app.close()
      writeFileSync(path.join(RAW, `${name}.trace.json`), buf)
      foldTrace(name, JSON.parse(buf.toString()).traceEvents)
    }
  },

  async heap() {
    for (const name of [...wanted, ...(!only.length || only.includes('start') ? ['start'] : [])]) {
      const params = { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true }
      let app, s
      if (name === 'start') {
        onPage = async (page, ctx) => { s = await ctx.newCDPSession(page); await s.send('HeapProfiler.enable'); await s.send('HeapProfiler.startSampling', params) }
        app = await open({ dist: PDIST })
        onPage = null
        await app.page.waitForFunction(() => window.__bench.firstRow, null, { polling: 20 })
      } else {
        app = await screen(name)
        s = await app.ctx.newCDPSession(app.page)
        await s.send('HeapProfiler.enable')
        await s.send('HeapProfiler.startSampling', params)
        await sleep(20000)
      }
      const { profile } = await s.send('HeapProfiler.stopSampling')
      await app.close()
      const folded = new Map(), self = new Map()
      const walk = (n, stack) => {
        const next = n.callFrame.functionName === '(root)' ? stack : [...stack, label(n.callFrame)]
        if (n.selfSize) { add(folded, next.join(';') || name, n.selfSize); add(self, label(n.callFrame), n.selfSize) }
        for (const c of n.children || []) walk(c, next)
      }
      walk(profile.head, [name])
      writeFolded(`alloc-${name}.folded`, folded)
      flame(path.join(FLAME, `alloc-${name}.svg`), folded, `${name}: JS bytes allocated (sampled)${name === 'start' ? ', page load' : ', 20 s'}`)
      const total = [...self.values()].reduce((a, b) => a + b, 0)
      console.log(`\n## ${name}: ${(total / 1024).toFixed(0)} KB allocated`)
      for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 18)) console.log(`  ${(100 * v / total).toFixed(1)}%  ${(v / 1024).toFixed(0)}KB  ${k}`)
    }
  },

  async layers() {
    for (const name of wanted) {
      const app = await screen(name)
      try {
        const s = await app.ctx.newCDPSession(app.page)
        let layers = []
        s.on('LayerTree.layerTreeDidChange', (e) => { if (e.layers) layers = e.layers })
        await s.send('DOM.enable')
        await s.send('LayerTree.enable')
        await sleep(1500)
        const rows = []
        for (const l of layers) {
          if (!l.drawsContent) continue
          let who = ''
          if (l.backendNodeId) {
            try {
              const { node } = await s.send('DOM.describeNode', { backendNodeId: l.backendNodeId })
              const a = node.attributes || [], cls = a[a.indexOf('class') + 1]
              who = `${node.nodeName.toLowerCase()}${a.includes('class') ? `.${cls.replace(/ /g, '.')}` : ''}`
            } catch { who = '?' }
          }
          rows.push({ who, w: l.width, h: l.height, kb: Math.round(l.width * l.height * 4 / 1024), paints: l.paintCount })
        }
        const total = rows.reduce((n, r) => n + r.kb, 0)
        const by = new Map()
        for (const r of rows) { const k = `${r.who} ${r.w}x${r.h}`; const o = by.get(k) || { n: 0, kb: 0 }; o.n++; o.kb += r.kb; by.set(k, o) }
        console.log(`\n## ${name}: ${rows.length} drawing layers, ${(total / 1024).toFixed(1)} MB if each held a full RGBA bitmap (upper bound)`)
        for (const [k, o] of [...by].sort((a, b) => b[1].kb - a[1].kb).slice(0, 20)) console.log(`  ${(o.kb / 1024).toFixed(2)}MB x${o.n}  ${k}`)
        const folded = new Map(rows.map((r, i) => [`${name};${r.who.replace(/;/g, ',') || 'layer'} ${r.w}x${r.h} #${i}`, r.kb]))
        writeFolded(`layers-${name}.folded`, folded)
        // memory-infra: what each process's allocators hold
        await app.browser.startTracing(app.page, { categories: ['-*', 'disabled-by-default-memory-infra'] })
        const b = await app.browser.newBrowserCDPSession()
        const dump = await b.send('Tracing.requestMemoryDump', { levelOfDetail: 'detailed' }).catch((e) => ({ err: e.message }))
        await sleep(1000)
        const trace = JSON.parse((await app.browser.stopTracing()).toString()).traceEvents
        writeFileSync(path.join(RAW, `${name}.meminfra.json`), JSON.stringify(trace))
        console.log('  memory dump', JSON.stringify(dump))
        memory(name, trace)
      } finally { await app.close() }
    }
  },

  async ablate() {
    const CUTS = {
      aesthetic: {
        'as is': '',
        'no drift (styles.css:187)': '#aes [data-near]{animation:none!important}',
        'no card (styles.css:249)': '.card{visibility:hidden!important}',
        'no edge glow (styles.css:22)': '.glow{display:none!important}',
        'no colour canvas': '.cbg{display:none!important}',
        'no lyrics': '.lyrics{visibility:hidden!important}',
        'no lyrics text-shadow': '.lyrics .cur{text-shadow:none!important}',
        'no curwrap drift (styles.css:343)': '.curwrap{animation:none!important}',
        'no side songs': '#aes .queue{visibility:hidden!important}',
        'all animations+transitions off': '*,*::before,*::after{animation:none!important;transition:none!important}',
      },
      lyrics: {
        'as is': '',
        'no word animations': '.ls .wd{animation:none!important;transition:none!important}',
        'all animations+transitions off': '*,*::before,*::after{animation:none!important;transition:none!important}',
      },
      focus: {
        'as is': '',
        'no ring drop-shadow (styles.css:405)': '.ring .prog{filter:none!important}',
        'no ring transition (styles.css:405)': '.ring .prog{transition:none!important}',
      },
    }
    const reps = +(process.env.REPS || 2)
    for (const name of wanted) {
      console.log(`\n## ${name}: CPU % of one core over 8 s (median of ${reps})`)
      for (const [what, css] of Object.entries(CUTS[name])) {
        const all = []
        for (let i = 0; i < reps; i++) {
          const app = await screen(name)
          if (css) { await app.page.addStyleTag({ content: css }); await sleep(1000) }
          const m = await app.ctx.newCDPSession(app.page)
          await m.send('Performance.enable', { timeDomain: 'threadTicks' })
          const get = async () => Object.fromEntries((await m.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]))
          const a = await get(), c = await cpuFor(8000), b = await get()
          all.push({ ...c, main: (b.TaskDuration - a.TaskDuration) * 1000, style: (b.RecalcStyleDuration - a.RecalcStyleDuration) * 1000, recalcs: b.RecalcStyleCount - a.RecalcStyleCount })
          await app.close()
        }
        all.sort((a, b) => a.total / a.wall - b.total / b.wall)
        const m = all[Math.floor(all.length / 2)]
        const part = (re) => (100 * m.rows.filter(([k]) => re.test(k)).reduce((n, r) => n + r[1], 0) / m.wall).toFixed(1)
        console.log(`  ${(100 * m.total / m.wall).toFixed(1).padStart(5)}%  gpu ${part(/^gpu/)}  renderer ${part(/^renderer/)}  browser ${part(/^browser/)}  main ${m.main.toFixed(0)}ms style ${m.style.toFixed(0)}ms recalcs ${m.recalcs} | ${what}  [all runs: ${all.map((x) => (100 * x.total / x.wall).toFixed(1)).join(', ')}]`)
      }
    }
  },

  // What one song change costs: five skips, sampled and traced for 3 s each.
  async skip() {
    for (const name of wanted) {
      const app = await screen(name)
      const s = await app.ctx.newCDPSession(app.page)
      await s.send('Performance.enable', { timeDomain: 'threadTicks' })
      const get = async () => Object.fromEntries((await s.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
      await s.send('Profiler.enable')
      await s.send('Profiler.setSamplingInterval', { interval: 100 })
      const folded = new Map(), lines = new Map(), rows = []
      for (let n = 0; n < 5; n++) {
        await app.browser.startTracing(app.page, { categories: ['-*', 'toplevel', 'devtools.timeline', '__metadata'] })
        await s.send('Profiler.start')
        const a = await get(), c0 = threads()
        await app.page.evaluate(() => window.fake.skip(1))
        await sleep(3000)
        const c = cpuBetween(c0, threads()), b = await get()
        foldCpu((await s.send('Profiler.stop')).profile, folded, lines, `skip-${name}`)
        const ev = JSON.parse((await app.browser.stopTracing()).toString()).traceEvents
        const main = new Set(ev.filter((e) => e.name === 'thread_name' && e.args.name === 'CrRendererMain').map((e) => `${e.pid}:${e.tid}`))
        const tasks = ev.filter((e) => /RunTask$/.test(e.name) && e.tdur !== undefined && main.has(`${e.pid}:${e.tid}`)).map((e) => e.tdur / 1000).sort((x, y) => y - x)
        rows.push({ main: (b.TaskDuration - a.TaskDuration) * 1000, script: (b.ScriptDuration - a.ScriptDuration) * 1000, style: (b.RecalcStyleDuration - a.RecalcStyleDuration) * 1000, layout: (b.LayoutDuration - a.LayoutDuration) * 1000, all: c.reduce((t, r) => t + r[1], 0), longest: tasks.slice(0, 3) })
      }
      await app.close()
      writeFolded(`js-skip-${name}.folded`, folded)
      flame(path.join(FLAME, `js-skip-${name}.svg`), folded, `${name}: main-thread JS samples, 3 s after each of 5 song changes (µs)`)
      console.log(`\n## skip on ${name} (per song change, 3 s windows)`)
      for (const r of rows) console.log(`  main ${r.main.toFixed(0)}ms script ${r.script.toFixed(0)} style ${r.style.toFixed(0)} layout ${r.layout.toFixed(0)} all-process ${r.all}ms  longest main tasks ${r.longest.map((x) => x.toFixed(1)).join(', ')}ms`)
      for (const l of topLines(lines, 22)) console.log('   ', l.replace(/^([\d.]+)ms/, (_, x) => `${(x / 5).toFixed(2)}ms/skip`))
    }
  },

  // JS samples of ten page loads, added up.
  async startcpu() {
    const folded = new Map(), lines = new Map(), N = 10
    for (let i = 0; i < N; i++) {
      let s
      onPage = async (page, ctx) => { s = await ctx.newCDPSession(page); await s.send('Profiler.enable'); await s.send('Profiler.setSamplingInterval', { interval: 100 }); await s.send('Profiler.start') }
      const app = await open({ dist: PDIST })
      onPage = null
      await app.page.waitForFunction(() => window.__bench.firstRow, null, { polling: 20 })
      foldCpu((await s.send('Profiler.stop')).profile, folded, lines, 'start')
      await app.close()
    }
    writeFolded('js-start.folded', folded)
    flame(path.join(FLAME, 'js-start.svg'), folded, `page load to first song row: main-thread JS samples, ${N} loads added up (µs)`)
    console.log(`non-idle per load ${([...folded.values()].reduce((a, b) => a + b, 0) / N / 1000).toFixed(1)} ms`)
    for (const l of topLines(lines, 30)) console.log('  ', l.replace(/^([\d.]+)ms/, (_, x) => `${(x / N).toFixed(2)}ms/load`))
  },

  // First paint when the web font stylesheet in <head> is slow to answer.
  async fonts() {
    for (const delay of [0, 300, 1000]) {
      const got = []
      for (let i = 0; i < 3; i++) {
        onPage = (page) => page.route(/fonts\.googleapis\.com/, async (r) => { await sleep(delay); await r.fulfill({ contentType: 'text/css', body: '' }) })
        const app = await open({ dist: PDIST })
        onPage = null
        await app.page.waitForFunction(() => window.__bench.firstRow, null, { polling: 20 })
        got.push(await app.page.evaluate(() => ({ fcp: performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint')?.startTime, row: window.__bench.firstRow })))
        await app.close()
      }
      const med = (k) => got.map((x) => x[k]).sort((a, b) => a - b)[1].toFixed(0)
      console.log(`font CSS answers after ${delay} ms: first contentful paint ${med('fcp')} ms, first song row ${med('row')} ms`)
    }
  },

  // Extra CPU of one song change on the Aesthetic screen with one thing off at a time:
  // CPU of the 1.2 s after a skip, minus the 1.2 s before it, over 5 skips.
  async skipablate() {
    for (const [what, css] of [['as is', ''], ['no glow transition (styles.css:22)', '.glow{transition:none!important}'], ['no glow at all', '.glow{display:none!important}'], ['no colour canvas (styles.css .cbg)', '.cbg{display:none!important}'], ['no lyrics', '.lyrics{display:none!important}'], ['no side songs', '#aes .queue{display:none!important}']]) {
      const app = await screen('aesthetic')
      if (css) await app.page.addStyleTag({ content: css })
      await sleep(1500)
      const after = [], before = []
      for (let n = 0; n < 5; n++) {
        before.push((await cpuFor(1200)).total)
        const c0 = threads()
        await app.page.evaluate(() => window.fake.skip(1))
        await sleep(1200)
        after.push(cpuBetween(c0, threads()).reduce((t, r) => t + r[1], 0))
        await sleep(2500)
      }
      await app.close()
      const med = (a) => [...a].sort((x, y) => x - y)[2]
      console.log(`  ${what}: 1.2 s before a skip ${med(before)} ms CPU, after ${med(after)} ms`)
    }
  },

  async styleablate() {
    const CUTS = {
      neon: { 'no edge light (lyric-stage.css:176)': '.edge{display:none!important}', 'edge light held still': '.edge canvas{animation-play-state:paused!important}' },
      wall: { 'no mask (lyric-stage.css:71)': '.ls-wall .frame{-webkit-mask-image:none!important;mask-image:none!important}' },
      chat: { 'no mask (lyric-stage.css:85)': '.ls-chat .frame{-webkit-mask-image:none!important;mask-image:none!important}' },
      deep: { 'no creep (lyric-stage.css:228)': '.ls-deep .hit .wd.on{animation:none!important}', 'no animations or transitions in the stage': '.ls *{animation:none!important;transition:none!important}' },
      stars: { 'no slow push (lyric-stage.css:183)': '.ls-stars .push{animation:none!important}' },
      edit: { 'no lyrics shade layer (.lyshade)': '.lyshade{display:none!important}' },
    }
    for (const [id, cuts] of Object.entries(CUTS)) {
      for (const [what, css] of [['as is', ''], ...Object.entries(cuts)]) {
        const app = await screen('lyrics', { lyStyle: id })
        if (css) await app.page.addStyleTag({ content: css })
        await sleep(1000)
        const c = await cpuFor(10000)
        const part = (re) => (100 * c.rows.filter(([k]) => re.test(k)).reduce((n, r) => n + r[1], 0) / c.wall).toFixed(1)
        console.log(`  ${id.padEnd(6)} ${(100 * c.total / c.wall).toFixed(1).padStart(5)}%  gpu ${part(/^gpu/)}  renderer ${part(/^renderer/)} | ${what}`)
        await app.close()
      }
    }
  },

  async styles() {
    console.log('lyrics screen, CPU % of one core over 10 s; main-thread ms from Performance.getMetrics')
    for (const id of ['edit', 'poster', 'sing', 'wall', 'chat', 'type', 'neon', 'stars', 'deep'].filter((x) => !only.length || only.includes(x))) {
      const app = await screen('lyrics', { lyStyle: id })
      const s = await app.ctx.newCDPSession(app.page)
      await s.send('Performance.enable', { timeDomain: 'threadTicks' })
      const get = async () => Object.fromEntries((await s.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
      const a = await get(), c = await cpuFor(10000), b = await get()
      const ms = (k) => ((b[k] - a[k]) * 1000).toFixed(0)
      const part = (re) => (100 * c.rows.filter(([k]) => re.test(k)).reduce((n, r) => n + r[1], 0) / c.wall).toFixed(1)
      console.log(`  ${id.padEnd(7)} total ${(100 * c.total / c.wall).toFixed(1)}%  gpu ${part(/^gpu/)}  renderer ${part(/^renderer/)}  browser ${part(/^browser/)}  | main ${ms('TaskDuration')} script ${ms('ScriptDuration')} style ${ms('RecalcStyleDuration')} layout ${ms('LayoutDuration')}  recalcs ${b.RecalcStyleCount - a.RecalcStyleCount} layouts ${b.LayoutCount - a.LayoutCount}`)
      await app.close()
    }
  },

  async start() {
    for (const latency of [0, 40, 200]) {
      const rows = []
      let calls, res
      for (let i = 0; i < 5; i++) {
        const app = await open({ dist: PDIST, latency })
        await app.page.waitForFunction(() => window.__bench.firstRow, null, { polling: 20 })
        rows.push(await app.page.evaluate(() => window.__bench.firstRow))
        ;({ calls, res } = await app.page.evaluate(() => ({
          calls: window.fake.calls.map((c) => ({ t: c.t - performance.timeOrigin, what: `${c.method} ${c.host}${c.path}` })),
          res: performance.getEntriesByType('resource').map((r) => ({ t: r.startTime, end: r.responseEnd, what: r.name })),
        })))
        await app.close()
      }
      rows.sort((a, b) => a - b)
      console.log(`\nlatency ${latency} ms: first song row ${rows[2].toFixed(0)} ms (median of 5; ${rows.map((r) => r.toFixed(0)).join(', ')})`)
      if (latency === 200) {
        for (const r of res) console.log(`  resource ${r.t.toFixed(0)}-${r.end.toFixed(0)}  ${r.what.replace(/^https?:\/\/127[^/]+/, '')}`)
        for (const c of calls.filter((x) => x.t < rows[2] + 800)) console.log(`  call at ${c.t.toFixed(0)}  ${c.what}`)
      }
    }
  },
}

// ---- trace -> folded stacks by thread CPU time ----
function foldTrace(name, events) {
  const pname = new Map(), tname = new Map(), byThread = new Map(), open_ = new Map()
  for (const e of events) {
    if (e.ph === 'M') { if (e.name === 'process_name') pname.set(e.pid, e.args.name); if (e.name === 'thread_name') tname.set(`${e.pid}:${e.tid}`, e.args.name); continue }
    const k = `${e.pid}:${e.tid}`
    if (e.ph === 'X') { if (e.tdur !== undefined) (byThread.get(k) || byThread.set(k, []).get(k)).push(e) } else if (e.ph === 'B') (open_.get(k) || open_.set(k, []).get(k)).push(e)
    else if (e.ph === 'E') {
      const b = open_.get(k)?.pop()
      if (b && e.tts !== undefined && b.tts !== undefined) (byThread.get(k) || byThread.set(k, []).get(k)).push({ ...b, ph: 'X', dur: e.ts - b.ts, tdur: e.tts - b.tts, args: { ...b.args, ...e.args } })
    }
  }
  const what = (e) => {
    const d = e.args?.data || {}
    if (e.name === 'FunctionCall') return `FunctionCall ${d.functionName || ''} ${orig(d.url, d.lineNumber, d.columnNumber) || ''}`.trim()
    if (e.name === 'EventDispatch') return `EventDispatch ${d.type}`
    if (/RunTask$/.test(e.name)) return 'RunTask'
    return e.name
  }
  const folded = new Map()
  for (const [k, list] of byThread) {
    const [pid] = k.split(':')
    const root = `${name};${pname.get(+pid) || pid};${(tname.get(k) || k).replace(/\/\d+$|\d+$/, '')}`
    list.sort((a, b) => a.ts - b.ts || b.dur - a.dur)
    const stack = []
    const close = () => { const x = stack.pop(); add(folded, x.path, Math.max(0, x.e.tdur - x.kids)) }
    for (const e of list) {
      while (stack.length && e.ts >= stack.at(-1).e.ts + stack.at(-1).e.dur) close()
      const up = stack.at(-1)
      if (up) up.kids += e.tdur
      stack.push({ e, kids: 0, path: `${up ? up.path : root};${what(e).replace(/;/g, ',')}` })
    }
    while (stack.length) close()
  }
  writeFolded(`cpu-${name}.folded`, folded)
  flame(path.join(FLAME, `cpu-${name}.svg`), folded, `${name}: thread CPU from a Chrome trace, all processes (µs)`)
  const total = [...folded.values()].reduce((a, b) => a + b, 0)
  const self = new Map(), incl = new Map(), thr = new Map()
  for (const [k, v] of folded) {
    const f = k.split(';')
    add(self, `${f[1]};${f[2]};${f.at(-1)}`, v); add(thr, `${f[1]};${f[2]}`, v)
    for (const x of new Set(f.slice(3))) add(incl, x, v)
  }
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `  ${(100 * v / total).toFixed(1)}%  ${(v / 1000).toFixed(1)}ms  ${k}`).join('\n')
  console.log(`\n## trace ${name}: ${(total / 1000).toFixed(0)} ms thread CPU\nthreads:\n${top(thr, 10)}\nself:\n${top(self, 30)}\ninclusive:\n${top(incl, 30)}`)
  const count = new Map()
  for (const e of events) {
    const d = e.args?.data || e.args?.beginData || {}
    if (/InvalidatorInvalidationTracking|StyleRecalcInvalidationTracking|LayoutInvalidationTracking/.test(e.name)) add(count, `${e.name}: ${d.reason || ''} ${d.nodeName || ''} ${d.extraData || ''}`, 1)
    if (e.name === 'Animation' && (d.compositeFailed || d.unsupportedProperties)) add(count, `Animation not composited: code ${d.compositeFailed} ${(d.unsupportedProperties || []).join(',')}`, 1)
    if (e.name === 'Animation' && e.args?.data?.displayName) add(count, `Animation ${e.args.data.displayName || e.args.data.name}`, 1)
    if (e.name === 'UpdateLayoutTree' && e.args?.elementCount !== undefined) { add(count, 'UpdateLayoutTree elements restyled (sum)', e.args.elementCount); add(count, 'UpdateLayoutTree count', 1) }
    if (e.name === 'Paint' && e.ph === 'X') add(count, `Paint node ${d.nodeName || d.nodeId}`, 1)
  }
  console.log('counts:\n' + [...count].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => `  ${v}  ${k}`).join('\n'))
}

function memory(name, trace) {
  const pname = new Map(trace.filter((e) => e.ph === 'M' && e.name === 'process_name').map((e) => [e.pid, e.args.name]))
  const folded = new Map()
  for (const e of trace) {
    const a = e.args?.dumps?.allocators
    if (e.ph !== 'v' || !a) continue
    const size = new Map(Object.entries(a).map(([k, v]) => [k, parseInt(v.attrs?.size?.value || v.attrs?.effective_size?.value || '0', 16)]))
    const names = [...size.keys()]
    for (const k of names) {
      const kids = names.filter((x) => x.startsWith(`${k}/`) && !x.slice(k.length + 1).includes('/')).reduce((n, x) => n + size.get(x), 0)
      const own = size.get(k) - kids
      if (own > 0) folded.set(`${name};${pname.get(e.pid) || e.pid};${k.split('/').map((p) => p.replace(/0x[0-9A-Fa-f]+|\d{3,}/g, 'N')).join(';')}`, (folded.get(`${name};${pname.get(e.pid) || e.pid};${k.split('/').map((p) => p.replace(/0x[0-9A-Fa-f]+|\d{3,}/g, 'N')).join(';')}`) || 0) + own / 1024)
    }
  }
  if (!folded.size) { console.log('  no allocator data in the dump'); return }
  writeFolded(`memory-${name}.folded`, folded)
  flame(path.join(FLAME, `memory-${name}.svg`), folded, `${name}: memory held by allocator (KB), memory-infra`)
  const top = new Map()
  for (const [k, v] of folded) add(top, k.split(';').slice(1, 4).join(';'), v)
  for (const [k, v] of [...top].sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(`  ${(v / 1024).toFixed(1)} MB  ${k}`)
}

await modes[mode]()
