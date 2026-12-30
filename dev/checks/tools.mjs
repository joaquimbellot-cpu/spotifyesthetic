import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Runs dev/check.mjs with these group names, as a person typing them would.
const runChecks = (...names) => new Promise((done) => execFile(process.execPath, [fileURLToPath(new URL('../check.mjs', import.meta.url)), ...names], { timeout: 60000 }, (err, stdout) => done({ code: err ? err.code : 0, out: String(stdout) })))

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
})
