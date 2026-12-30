import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Runs dev/check.mjs with these group names, as a person typing them would.
const runChecks = (...names) => new Promise((done) => execFile(process.execPath, [fileURLToPath(new URL('../check.mjs', import.meta.url)), ...names], { timeout: 60000 }, (err, stdout) => done({ code: err ? err.code : 0, out: String(stdout) })))

export default ({ is }) => ({
  'check.mjs: group names': async () => {
    const typo = await runChecks('clockk')
    is('a mistyped group name exits with an error', typo.code, 1)
    is('a mistyped group name is named, with the real ones', [typo.out.includes('clockk'), typo.out.includes('clock')], [true, true])
    is('a mistyped name next to a real one still exits with an error', (await runChecks('clock', 'clockk')).code, 1)
    is('a real group name still passes', (await runChecks('clock')).code, 0)
  },
})
