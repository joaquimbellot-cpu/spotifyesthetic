import { execFile, spawn } from 'node:child_process'
import { chmod, copyFile, mkdir, mkdtemp, readdir, rm, rmdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { availableParallelism, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as harness from '../harness.mjs'

// Runs dev/check.mjs with these group names, as a person typing them would.
const runChecks = (...names) => runChecksWith({}, ...names)
const runChecksWith = (env, ...names) => new Promise((done) => execFile(process.execPath, [fileURLToPath(new URL('../check.mjs', import.meta.url)), ...names], { timeout: 60000, env: { ...process.env, ...env } }, (err, stdout) => done({ code: err ? err.code : 0, out: String(stdout) })))

// Runs a few lines that use the harness in a node of their own: a crash there is
// seen here, and it only ends by itself when no browser or server is left.
const alone = (code) => new Promise((done) => execFile(process.execPath, ['--input-type=module', '-e', `import { open, serve } from ${JSON.stringify(new URL('../harness.mjs', import.meta.url).href)}\n${code}`], { timeout: 30000, killSignal: 'SIGKILL' }, (err, stdout) => done({ code: err ? err.code ?? err.signal : 0, out: String(stdout).trim() })))

// Runs the memory test's own run.sh and run.cjs with a pretend Electron, so no
// window is needed. Gives the exit code of each way a run can go, and what it left.
async function memtest() {
  const root = await mkdtemp(path.join(tmpdir(), 'memtest-check-'))
  const at = (...p) => path.join(root, ...p)
  const put = async (file, text) => { await mkdir(path.dirname(at(file)), { recursive: true }); await writeFile(at(file), text) }
  await put('memtest/media/v1080.webm', '') // (so no test videos are made)
  for (const f of ['run.sh', 'run.cjs', 'fakes.cjs']) await copyFile(new URL(`../../desktop/memtest/${f}`, import.meta.url), at('memtest', f))
  await put('node_modules/electron/dist/electron', `#!/bin/sh\nexec "${process.execPath}" "$1"\n`)
  await chmod(at('node_modules/electron/dist/electron'), 0o755)
  await put('node_modules/electron/index.js', `const app = new (require('node:events'))()
    app.whenReady = () => Promise.resolve()
    app.exit = (code) => process.exit(code)
    app.getAppMetrics = () => { if (process.env.BROKEN) throw new Error('no numbers'); return [] }
    module.exports = { app, session: { defaultSession: { protocol: { handle() {} } } }, BrowserWindow: { getAllWindows: () => [] } }`)
  await put('silent.cjs', '') // an app whose page never loads
  await put('loads.cjs', `const wc = new (require('node:events'))()
    wc.getURL = () => 'http://127.0.0.1/'
    wc.executeJavaScript = async () => {}
    setImmediate(() => { require('electron').app.emit('web-contents-created', {}, wc); wc.emit('did-finish-load') })`)
  const run = async (name, main, env) => {
    const tmp = at(`tmp-${name}`)
    await mkdir(tmp)
    const child = spawn('bash', [at('memtest/run.sh'), name], { detached: true, stdio: 'ignore', env: { ...process.env, TMPDIR: tmp, DISPLAY: ':0', MT_APP_MAIN: at(main), MT_OUT: at(`${name}.json`), MT_SONGS: '1', MT_SONG_MS: '100', MT_SHORT: '1', MT_WAIT_S: '2', ...env } })
    const stuck = setTimeout(() => process.kill(-child.pid, 'SIGKILL'), 15000)
    const code = await new Promise((done) => child.on('exit', (c, signal) => done(signal ? 'still waiting' : c)))
    clearTimeout(stuck)
    return { code, left: await readdir(tmp) }
  }
  const all = await Promise.all([run('good', 'loads.cjs'), run('silent', 'silent.cjs'), run('broken', 'loads.cjs', { BROKEN: '1' })])
  await rm(root, { recursive: true, force: true })
  return all
}

// Runs the script of the memory test's pretend Spotify player with a pretend
// browser. Gives what it asked for, what it kept and what it said.
async function memtestPlayer(refuse) {
  const { handle } = createRequire(import.meta.url)('../../desktop/memtest/fakes.cjs')
  const code = (await handle(new Request('https://sdk.scdn.co/embedded/index.html')).text()).match(/<script>([\s\S]*)<\/script>/)?.[1] || ''
  const asked = [], said = [], window = {}
  const requestMediaKeySystemAccess = async (system) => {
    asked.push(system)
    if (refuse) throw new Error('not here')
    return { createMediaKeys: async () => 'keys' }
  }
  new Function('navigator', 'window', 'console', code)({ requestMediaKeySystemAccess }, window, { log: (m) => said.push(m) })
  await new Promise((r) => setImmediate(r))
  return { asked, kept: window.keys, said }
}

export default ({ is, open, ready, sleep }) => ({
  'check.mjs: group names': async () => {
    const typo = await runChecks('clockk')
    is('a mistyped group name exits with an error', typo.code, 1)
    is('a mistyped group name is named, with the real ones', [typo.out.includes('clockk'), typo.out.includes('clock')], [true, true])
    is('a mistyped name next to a real one still exits with an error', (await runChecks('clock', 'clockk')).code, 1)
    is('a real group name still passes', (await runChecks('clock')).code, 0)
  },
  // (only there for the check after it: it drops one promise, then fails while it holds another)
  ...(process.env.CHECK_HELD && {
    'fails while it waits': async () => {
      Promise.reject(new Error('dropped'))
      const { page } = await open({ playing: false })
      const held = page.evaluate(() => new Promise(() => {}))
      await page.locator('#not-there').click({ timeout: 100 })
      await held
    },
  }),
  'check.mjs: a group that fails while it waits': async () => {
    const { code, out } = await runChecksWith({ CHECK_HELD: '1' }, 'fails while it waits', 'clock')
    const [, passed, all] = out.match(/(\d+) of (\d+) passed/) || []
    is('a group that fails while it still waits for the page ends with a summary', [code, all - passed, out.includes('✗ fails while it waits ran to the end')], [1, 2, true])
    is('a failure that no check waits for is reported', out.includes('got "dropped"'))
  },
  'moving playback to this app': async () => {
    const { page, close } = await open({ remote: { id: 'phone', name: 'Phone', type: 'Smartphone' }, position: 30000 })
    await sleep(1500)
    const before = await page.evaluate(() => window.fake.position())
    await page.getByText('Style', { exact: true }).click()
    await page.getByText('Move it here').click()
    await sleep(2000)
    const gained = (await page.evaluate(() => window.fake.position())) - before
    is('a song that plays on another device goes on from where it was when moved here', [gained > 1000, gained < 6000], [true, true])
    await close()
  },
  'check.mjs: waits that never come true': async () => {
    const { page, close } = await open()
    await page.goto('about:blank') // (a page where the songs never show)
    const said = await ready(page, 500).then(() => '', (e) => e.message)
    is('a page without the song list fails the group', said.includes('.list .row'))
    await close()
  },
  'check.mjs: browsers at once': async () => {
    const limit = Math.max(2, availableParallelism() - 1)
    const run = async () => {
      // A place comes back after an app that fails to open and after a group that fails, and once after two closes.
      for (let i = 0; i < limit; i++) await open({ width: 'wide' }).catch(() => {})
      for (let i = 0; i < limit; i++) await harness.closing(async () => { await open({ playing: false }); throw new Error('a check that fails') }).catch(() => {})
      const twice = await open({ playing: false }); await twice.close(); await twice.close()
      let now = 0, most = 0
      await Promise.all(Array.from({ length: 6 }, async () => {
        const { close } = await open({ playing: false })
        most = Math.max(most, ++now); await sleep(1500); now--
        await close()
      }))
      return most
    }
    const most = await Promise.race([run(), sleep(120000).then(() => 'stuck')])
    is('six browsers wanted at once are only opened a few at a time', most, (n) => n <= limit)
  },
  'harness: no build': async () => {
    const none = await alone(`await open({ dist: '/nonexistent-dist' }).catch((e) => console.log(e.message))`)
    is('without a build the harness says to build first', [none.code, none.out], [0, 'No build in /nonexistent-dist: run npm run build first'])
    const empty = await mkdtemp(path.join(tmpdir(), 'no-build-'))
    const gone = await alone(`const web = await serve(${JSON.stringify(empty)}); console.log((await fetch(web.url)).status); web.stop()`)
    await rmdir(empty)
    is('a build that goes away during a run does not crash it', [gone.code, gone.out], [0, '500'])
  },
  'harness: nothing left running': async () => {
    const failed = await alone(`await open({ width: 'wide' }).catch(() => console.log('failed'))`)
    is('an app that fails to open leaves no browser or server behind', [failed.code, failed.out], [0, 'failed'])
    let app, late
    await harness.closing(async () => {
      app = await open({ playing: false })
      late = sleep(200).then(() => open()).then(() => 'opened', () => 'refused')
      throw new Error('a check that fails')
    }).catch(() => {})
    is('a group that fails has its browser closed', app.browser.isConnected(), false)
    is('and its web server stopped', await fetch(app.url).then(() => 'answers', () => 'stopped'), 'stopped')
    is('and what it still had to open stays shut', await late, 'refused')
  },
  'memory test: it ends and tidies up': async () => {
    if (process.platform === 'win32') return // (run.sh needs a Unix shell)
    const [good, silent, broken] = await memtest()
    is('a good memory run reports success', good.code, 0)
    is('a memory run whose page never loads gives up and fails', silent.code, 1)
    is('a memory run that fails half way reports failure', broken.code, 1)
    is('no run leaves its temporary home folder behind', [good.left, silent.left, broken.left], [[], [], []])
  },
  'memory test: the copy protection process': async () => {
    const has = await memtestPlayer(), not = await memtestPlayer(true)
    is('the pretend Spotify player starts Widevine as the real one does', [has.asked, has.kept, has.said], [['com.widevine.alpha'], 'keys', []])
    is('a memory run without Widevine says that its totals miss it', not.said.some((m) => m.startsWith('[mt]') && m.includes('not here')))
  },
})
