import { execFile } from 'node:child_process'
import { mkdtemp, rmdir } from 'node:fs/promises'
import { availableParallelism, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as harness from '../harness.mjs'

// Runs dev/check.mjs with these group names, as a person typing them would.
const runChecks = (...names) => new Promise((done) => execFile(process.execPath, [fileURLToPath(new URL('../check.mjs', import.meta.url)), ...names], { timeout: 60000 }, (err, stdout) => done({ code: err ? err.code : 0, out: String(stdout) })))

// Runs a few lines that use the harness in a node of their own: a crash there is
// seen here, and it only ends by itself when no browser or server is left.
const alone = (code) => new Promise((done) => execFile(process.execPath, ['--input-type=module', '-e', `import { open, serve } from ${JSON.stringify(new URL('../harness.mjs', import.meta.url).href)}\n${code}`], { timeout: 30000, killSignal: 'SIGKILL' }, (err, stdout) => done({ code: err ? err.code ?? err.signal : 0, out: String(stdout).trim() })))

export default ({ is, open, ready, sleep }) => ({
  'check.mjs: group names': async () => {
    const typo = await runChecks('clockk')
    is('a mistyped group name exits with an error', typo.code, 1)
    is('a mistyped group name is named, with the real ones', [typo.out.includes('clockk'), typo.out.includes('clock')], [true, true])
    is('a mistyped name next to a real one still exits with an error', (await runChecks('clock', 'clockk')).code, 1)
    is('a real group name still passes', (await runChecks('clock')).code, 0)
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
})
