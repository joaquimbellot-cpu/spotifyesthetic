// Checks the built app against the pretend Spotify: things that broke before,
// and the features that are easy to break. Developers only.
//   npm run build && node dev/check.mjs [name…]
import { open, sleep } from './harness.mjs'
import { arrange } from '../src/upnext.js'
import { readLyricsfile, wordLines } from '../src/lyrics.js'

const results = []
const is = (name, got, want = true) => {
  const ok = typeof want === 'function' ? want(got) : JSON.stringify(got) === JSON.stringify(want)
  results.push(ok)
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `\n    got ${JSON.stringify(got)}${typeof want === 'function' ? '' : `, wanted ${JSON.stringify(want)}`}`}`)
}
const apiCalls = (page, method, path = '') => page.evaluate(([m, p]) => window.fake.calls.filter((c) => c.host === 'api.spotify.com' && c.method === m && c.path.startsWith(p)).length, [method, path])
const until = (page, fn, arg, timeout = 12000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false)
const ready = (page) => until(page, () => window.fake.st.listed && document.querySelector('.list .row'))
const drag = async (page, box, from, to) => {
  await page.mouse.move(box.x + from, box.y + 11); await page.mouse.down()
  for (let i = 1; i <= 25; i++) { await page.mouse.move(box.x + from + ((to - from) * i) / 25, box.y + 11); await sleep(15) }
  await page.mouse.up()
}

const CHECKS = {
  // The computer starts without a network: everything loads once it's there.
  async offline() {
    const { page, setSdkDown, close } = await open({ offline: true, sdkDown: true, playing: false })
    await sleep(2500)
    is('no scary message while there is no network', await page.locator('.toast').count(), 0)
    setSdkDown(false)
    await page.evaluate(() => { window.fake.offline = false; window.dispatchEvent(new Event('online')) })
    is('player connects once the network is back', await until(page, () => window.fake.st.listed))
    is('playlists load once the network is back', await until(page, () => document.querySelectorAll('.pls button').length === 8))
    await close()
  },
  // Dragging a slider must not flood Spotify with requests.
  async sliders() {
    const { page, close } = await open()
    await ready(page); await sleep(600)
    const total = () => page.evaluate(() => window.fake.calls.filter((c) => c.host === 'api.spotify.com').length)
    let n = await total()
    await drag(page, await page.locator('.right input').boundingBox(), 10, 40); await sleep(600)
    is('a volume drag makes hardly any requests', (await total()) - n, (x) => x <= 1)
    await page.evaluate(() => { window.fake.sdk.length = 0 })
    await drag(page, await page.locator('.prog input').boundingBox(), 20, 220); await sleep(300)
    is('a seek drag jumps once', await page.evaluate(() => window.fake.sdk.filter((x) => x === 'seek').length), 1)
    await page.locator('.right input').fill('30'); await sleep(300); await page.reload(); await ready(page)
    is('the volume is remembered', await page.evaluate(() => window.fake.st.volume), 30)
    await page.evaluate(() => { for (let i = 0; i < 10; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', repeat: i > 0 })) }); await sleep(300)
    is('holding the arrow key skips one song', await page.evaluate(() => window.fake.sdk.filter((x) => x === 'next').length), 1)
    await page.getByLabel('Shuffle').click(); await sleep(300)
    is('shuffle switches on', await page.evaluate(() => window.fake.st.shuffle))
    await page.getByLabel('Shuffle').click(); await sleep(300)
    is('and off again', await page.evaluate(() => window.fake.st.shuffle), false)
    await close()
  },
  async library() {
    const { page, close } = await open()
    await ready(page)
    await page.keyboard.press('l')
    // The answer to the first search arrives after the answer to the second.
    await page.evaluate(() => { const f = window.fetch; window.fetch = async (...a) => { if (String(a[0]).includes('q=night')) await new Promise((r) => setTimeout(r, 1200)); return f(...a) } })
    await page.fill('#libq', 'night'); await sleep(350); await page.fill('#libq', 'neon orchard'); await sleep(1900)
    is('search shows the last thing typed', await page.locator('.songs .song b').first().innerText(), 'Neon Orchard')
    await page.fill('#libq', ''); await page.getByLabel('Open Liked Songs').click()
    is('all liked songs show, not just 50', await until(page, () => document.querySelectorAll('.songs .song').length === 130))
    await close()
  },
  async focus() {
    const { page, errors, close } = await open({ settings: { mode: 'foc' } })
    await ready(page)
    await page.getByText('Quiet breaks').click(); await page.keyboard.press('t'); await page.getByLabel('Skip to next phase').click(); await sleep(400)
    is('skipping to a quiet break pauses the music', await page.evaluate(() => window.fake.st.paused))
    await page.getByLabel('Skip to next phase').click(); await sleep(400)
    is('and back to focus starts it again', await page.evaluate(() => window.fake.st.paused), false)
    is('no errors in Focus mode', errors, [])
    await close()
  },
  // Every word comes in when the lyrics file says it is sung.
  async words() {
    const { page, errors, close } = await open({ position: 500, settings: { vibe: false } })
    await page.waitForSelector('.sung')
    const seen = await page.evaluate(async () => {
      const out = [], had = new Map()
      const end = performance.now() + 9000
      while (performance.now() < end) {
        const line = document.querySelector('.sung')
        const words = [...(line?.querySelectorAll('.w') || [])]
        const on = words.filter((w) => !w.classList.contains('wait')).length
        const id = words.map((w) => w.textContent).join(' ')
        for (let k = had.get(id) || 0; k < on; k++) out.push([id, k, window.fake.position()])
        had.set(id, on)
        await new Promise((r) => setTimeout(r, 10))
      }
      return out
    })
    // The same uneven timing as in fake-spotify.js.
    const LINES = ['The lamps along the river start to glow', 'I count the windows on the way back home', 'Your coat is still hanging by the door', 'And every road is quiet in the rain']
    const off = []
    for (const [text, k, at] of seen) {
      const l = LINES.indexOf(text)
      if (l < 1) continue // (the app opened in the middle of the first line)
      let t = 1000 + l * 3000
      for (let j = 0; j < k; j++) t += 140 + ((j * 7 + l * 3) % 5) * 90
      if (at > 1200) off.push(at - (t - 80)) // words start 80 ms early, so they are readable on time
    }
    off.sort((a, b) => a - b)
    is(`${off.length} words came in on time (middle ${Math.round(off[off.length >> 1])} ms, worst ${Math.round(off.at(-1))} ms)`, off, (x) => x.length > 15 && x[0] > -60 && x[x.length >> 1] < 60 && x.at(-1) < 200)
    await page.keyboard.press(' '); await sleep(300)
    const count = () => page.evaluate(() => document.querySelectorAll('.sung .w:not(.wait)').length)
    const a = await count(); await sleep(900)
    is('words wait while the music is paused', await count(), a)
    await page.locator('.lyrics').hover(); await page.getByText('Timing').click(); await page.getByText('Earlier', { exact: true }).click(); await page.getByText('Earlier', { exact: true }).click()
    is('timing can be moved for one song', await page.locator('.vtnudge .by').innerText(), '0.2 s earlier')
    is('and is remembered', await page.evaluate(() => localStorage.getItem('lyrics-nudge')), '{"spotify:track:t0":200}')
    is('no errors with timed words', errors, [])
    await close()
  },
  async plainLyrics() {
    const { page, errors, close } = await open({ position: 4500, words: false })
    is('songs without word timing still show lyrics line by line', await until(page, () => document.querySelector('.lyrics .cur')?.innerText.length > 5 && !document.querySelector('.sung')))
    // A moment without network is not "no lyrics", and the next song's are fetched ahead.
    await sleep(5500)
    is("the next song's lyrics are fetched ahead", await page.evaluate(() => window.fake.calls.filter((c) => c.host === 'lrclib.net').length), 2)
    await page.evaluate(() => { window.fake.respond = (u) => { if (u.hostname === 'lrclib.net') throw new TypeError('offline') } })
    await page.keyboard.press('ArrowRight'); await sleep(300); await page.keyboard.press('ArrowRight'); await sleep(700)
    await page.evaluate(() => { window.fake.respond = null })
    await page.keyboard.press('ArrowRight'); await sleep(500); await page.keyboard.press('ArrowLeft')
    is('lyrics come back after a moment without network', await until(page, () => document.querySelector('.lyrics .next')?.innerText.includes('windows') || document.querySelector('.lyrics .cur')))
    is('no errors while skipping', errors, [])
    await close()
  },
  async upNext() {
    const { page, errors, close } = await open()
    await ready(page)
    const row = (n) => page.locator('.list .rowwrap').nth(n)
    await page.getByRole('tab', { name: /Up next/ }).click(); await page.waitForSelector('.upn .row')
    is('Up next shows the rest of the playlist, once', await page.locator('.upn .row b').allInnerTexts(), (x) => x.length === 11 && x[0] === 'Night Swim' && x.at(-1) === 'Half Moon Bay')
    await page.getByRole('tab', { name: 'Playlist' }).click()
    for (const n of [5, 9, 5]) { await row(n).hover(); await row(n).locator('.add').dispatchEvent('click') }
    await sleep(600)
    is('+ lines songs up, each once', await page.evaluate(() => window.fake.st.queue), ['spotify:track:t5', 'spotify:track:t9'])
    await page.getByRole('tab', { name: /Up next/ }).click(); await sleep(900)
    is('they show first', (await page.locator('.upn .row b').allInnerTexts()).slice(0, 3), ['Radio Silence', 'Low Tide', 'Night Swim'])
    await page.evaluate(() => { window.fake.calls.length = 0 })
    await page.keyboard.press('ArrowRight'); await sleep(1500)
    is('and play in that order', await page.locator('.bar .mid b').innerText(), (x) => x.startsWith('Radio Silence'))
    is('the list moves up', (await page.locator('.upn .row b').allInnerTexts()).slice(0, 2), ['Low Tide', 'Night Swim'])
    await sleep(3000)
    is('and costs few requests', await apiCalls(page, 'GET', '/me/player/queue'), (x) => x <= 3)
    await page.evaluate(() => { window.fake.offline = true })
    await page.getByRole('tab', { name: 'Playlist' }).click(); await row(7).locator('.add').dispatchEvent('click')
    is('adding without network says so', await until(page, () => document.querySelector('.upnote.bad')?.innerText.includes("Couldn't add")))
    is('no errors in Up next', errors, [])
    await close()
  },
  async pieces() {
    const t = (n) => ({ uri: n, name: n, artists: [{ name: 'x' }] })
    const order = [...'abcdefgh'].map(t)
    is('Up next: added songs, then the playlist, no second round', (({ mine, rest, end }) => [mine.map((x) => x.uri).join(''), rest.map((x) => x.uri).join(''), end])(arrange({ queue: [...'zcdefghabc'].map(t), added: [t('z')], base: [t('b')], order })), ['z', 'cdefgh', true])
    is('Up next: shuffled lists promise no end', (({ rest, end }) => [rest.length, end])(arrange({ queue: [...'hdgacebhdgace'].map(t), base: [t('f')], order, shuffle: true })), [7, false])
    const file = 'version: "1.0"\nlines:\n- text: "Hi there "\n  start_ms: 1000\n  end_ms: 2000\n  words:\n  - text: "Hi "\n    start_ms: 1000\n    end_ms: 1200\n  - text: "there "\n    start_ms: 1500\n    end_ms: 2000\n'
    is('word file: read', wordLines(readLyricsfile(file))[0].at, [0, 500])
    let broke = 0
    for (let i = 0; i < file.length; i++) for (const s of [file.slice(0, i), file.slice(0, i) + '\t[{' + file.slice(i)]) { try { wordLines(readLyricsfile(s)) } catch { broke++ } }
    is('word file: damaged files never crash it', broke, 0)
  },
}

const only = process.argv.slice(2)
await Promise.all(Object.entries(CHECKS).filter(([k]) => !only.length || only.includes(k)).map(([k, f]) => f().catch((e) => is(`${k} ran to the end`, e.message.split('\n')[0], 'yes'))))
console.log(`${results.filter(Boolean).length} of ${results.length} passed`)
process.exit(results.every(Boolean) ? 0 : 1)
