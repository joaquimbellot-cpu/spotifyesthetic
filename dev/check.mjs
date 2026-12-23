// Checks the built app against the pretend Spotify: things that broke before,
// and the features that are easy to break. Developers only.
//   npm run build && node dev/check.mjs [name…]
import { open, sleep } from './harness.mjs'
import { arrange } from '../src/upnext.js'
import { readLyricsfile, wordLines } from '../src/lyrics.js'
import { buildSong, placeAt, splitLines } from '../src/sung.js'
import { STYLES, contrast, lookFor } from '../src/lyricStyles.js'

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
  // The lyrics-only screen: getting there and back, and its settings.
  async lyricsScreen() {
    const { page, errors, close } = await open({ position: 33300, settings: { mode: 'foc' } })
    await ready(page)
    await page.keyboard.press('k'); await page.waitForSelector('#lyr .ls .wd.on')
    is('K opens a screen with only the lyrics', await page.evaluate(() => ['.queue', '.clock', '.card', '.ring', '.task'].filter((x) => document.querySelector(x))), [])
    is('the buttons fade when the mouse rests', await until(page, () => document.querySelector('#lyr.idle') && getComputedStyle(document.querySelector('.lybar')).opacity === '0'))
    await page.mouse.move(400, 300); await page.mouse.move(420, 320)
    is('and come back when it moves', await until(page, () => !document.querySelector('#lyr.idle') && getComputedStyle(document.querySelector('.lybar')).opacity === '1'))
    await page.keyboard.press('s')
    is('S opens the settings, with a preview of every style', await page.locator('.lytile').count(), STYLES.length)
    await page.getByRole('button', { name: 'Poster' }).click()
    is('picking a style shows it at once', await until(page, () => document.querySelector('.lystage .ls-poster')))
    await page.getByRole('tab', { name: 'Text' }).click()
    const wide = () => page.evaluate(() => Math.round(document.querySelector('.lystage .ls .line').offsetHeight))
    await page.keyboard.press('ArrowRight')
    is('the arrow keys move between the tabs, not between songs', [await page.getByRole('tab', { selected: true }).innerText(), await page.evaluate(() => window.fake.st.i)], ['Colours', 0])
    await page.getByRole('button', { name: 'Highlight colour #ff4d4d' }).click(); await page.getByRole('button', { name: 'Black', exact: true }).click()
    is('colours change', await page.evaluate(() => [document.querySelector('.lystage .ls').style.getPropertyValue('--k'), document.querySelector('.lybg').className]), ['#ff4d4d', 'lybg b-black'])
    await page.getByRole('tab', { name: 'Text' }).click(); await page.getByLabel('Lyrics size').fill('60'); await page.getByRole('button', { name: 'Handwriting' }).click()
    is('size and font change', await until(page, () => { const l = document.querySelector('.lystage .ls'); return l.style.getPropertyValue('--size') === '0.6' && getComputedStyle(l.querySelector('.line')).fontFamily.startsWith('Caveat') }))
    is('the text still has a size', await wide(), (x) => x > 40)
    await page.getByRole('tab', { name: 'Timing' }).click(); await page.getByRole('button', { name: 'Earlier', exact: true }).click()
    is('timing can be moved here too', await page.evaluate(() => localStorage.getItem('lyrics-nudge')), '{"spotify:track:t0":100}')
    await page.reload(); await page.waitForSelector('#lyr .ls')
    is('all of it is remembered', await page.evaluate(() => { const l = document.querySelector('.ls'); return [l.className.includes('ls-poster'), l.style.getPropertyValue('--size'), l.style.getPropertyValue('--k')] }), [true, '0.6', '#ff4d4d'])
    await page.keyboard.press('s'); await page.keyboard.press('Escape')
    is('Esc closes the settings first', await page.evaluate(() => [Boolean(document.querySelector('.lypanel')), Boolean(document.querySelector('#lyr'))]), [false, true])
    await page.keyboard.press('Escape')
    is('and then goes back to where you were', await until(page, () => document.querySelector('#foc')))
    await page.keyboard.press('k'); await page.keyboard.press('s'); await page.getByRole('button', { name: 'Match each song' }).click()
    is('a style can be picked by the song', await until(page, () => /song, so: /.test(document.querySelector('.lyauto.on')?.innerText)))
    await page.keyboard.press('Escape'); await page.keyboard.press('ArrowRight')
    is('the next song shows its own name first', await until(page, () => document.querySelector('.intro b')?.innerText.toLowerCase().includes('night swim')))
    is('no errors on the lyrics screen', errors, [])
    await close()
  },
  // Every style, with an ordinary line and with awkward ones: all the words that
  // are being sung can be seen, whole, inside the window.
  async lyricStyles() {
    const LINES = ['The lamps along the river start to glow', 'Supercalifragilisticexpialidocious', 'I keep on driving through the night until the city lights are nothing but a memory in the mirror and I think of you again', 'Oh', '', '', '', 'Hey']
    // Moments: the end of line 1, line 2, the middle of 3, and 4.
    const looks = async (width, height, extra) => {
      const { page, errors, close } = await open({ width, height, lines: LINES, paused: true, position: 3100, settings: { mode: 'lyr', video: false, ...extra } })
      await page.waitForSelector('#lyr .ls .wd'); await page.evaluate(() => document.fonts.ready)
      const bad = []
      for (const st of STYLES) {
        await page.keyboard.press('s'); await page.getByRole('button', { name: st.name, exact: true }).click(); await page.keyboard.press('s')
        for (const at of [3100, 5500, 9900, 10150]) {
          await page.evaluate((ms) => { window.fake.setPos(ms); window.fake.emit() }, at)
          await sleep(at === 3100 ? 700 : 480)
          const r = await page.evaluate(() => {
            const box = document.querySelector('.lystage .ls').getBoundingClientRect()
            let now = [...document.querySelectorAll('.ls .wd.on, .ls-wheel .wd.now, .ls-deep .wd:last-child')].filter((w) => !w.closest('.out') && (!w.closest('.ls-wall') || w.closest('.now')))
            if (document.querySelector('.lystage .ls-wall, .lystage .ls-chat')) now = now.slice(-1) // these scroll: only the word being sung has to be there
            const cut = now.filter((w) => { const b = (w.querySelector('span') || w).getBoundingClientRect(); return b.width < 1 || b.left < box.left - 2 || b.right > box.right + 2 || b.top < box.top - 2 || b.bottom > box.bottom + 2 })
            return [now.length, cut.map((w) => w.textContent)]
          })
          if (!r[0] || r[1].length) bad.push([st.id, at, ...r])
        }
      }
      is(`${STYLES.length} styles, ${width}×${height}${extra ? ', large text in a wide font' : ''}: nothing is missing or cut off`, bad, [])
      is('and no errors', errors, [])
      await close()
    }
    await Promise.all([looks(1440, 900), looks(700, 900), looks(1440, 900, { lySize: 150, lyFont: 'Unbounded', lyCase: 'uppercase' })])
  },
  // Words light up when they're sung, in a style that waits for the first word
  // and in one that shows the line early.
  async lyricTiming() {
    await Promise.all([['edit', 80], ['sing', 0]].map(async ([id, lead]) => {
      const { page, close } = await open({ position: 500, settings: { mode: 'lyr', lyStyle: id, video: false } })
      await page.waitForSelector('.ls')
      const seen = await page.evaluate(async () => {
        const out = [], had = new Map(), end = performance.now() + 9000
        while (performance.now() < end) {
          const words = [...document.querySelectorAll('.ls .line:not(.out) .wd')]
          const id = words.map((w) => w.textContent).join(' '), on = words.filter((w) => w.classList.contains('on')).length
          for (let k = had.get(id) || 0; k < on; k++) out.push([id, k, window.fake.position()])
          had.set(id, on)
          await new Promise((r) => setTimeout(r, 8))
        }
        return out
      })
      const L = ['The lamps along the river start to glow', 'I count the windows on the way back home', 'Your coat is still hanging by the door', 'And every road is quiet in the rain']
      const off = []
      for (const [text, k, at] of seen) {
        const l = L.indexOf(text)
        if (l < 1) continue
        let t = 1000 + l * 3000
        for (let j = 0; j < k; j++) t += 140 + ((j * 7 + l * 3) % 5) * 90
        off.push(at - (t - lead))
      }
      off.sort((a, b) => a - b)
      is(`${id}: ${off.length} words lit on time (middle ${Math.round(off[off.length >> 1])} ms, worst ${Math.round(off.at(-1))} ms)`, off, (x) => x.length > 15 && x[0] > -60 && x[x.length >> 1] < 60 && x.at(-1) < 200)
      await page.keyboard.press(' '); await sleep(300)
      const count = () => page.evaluate(() => document.querySelectorAll('.ls .wd.on').length)
      const a = await count(); await sleep(900)
      is(`${id}: words wait while the music is paused`, await count(), a)
      await close()
    }))
  },
  async lyricsScreenEmpty() {
    const none = await open({ lyrics: 'none', settings: { mode: 'lyr' } })
    is('a song without lyrics says so', await until(none.page, () => document.querySelector('.lynote')?.innerText.includes('No lyrics found')))
    is('no errors without lyrics', none.errors, [])
    await none.close()
    const idle = await open({ playing: false, settings: { mode: 'lyr' } })
    is('with nothing playing it says how to start', await until(idle.page, () => document.querySelector('.lynote')?.innerText.includes('Press L')))
    await idle.close()
  },
  async pieces() {
    const lrc = buildSong([{ time: 0, text: 'one two three' }, { time: 3000, text: '' }, { time: 9000, text: '♪' }, { time: 12000, text: 'four' }])
    is('no word timing: words are spread over their line', lrc[0].words.map((w) => w.t), (t) => t[0] === 0 && t[1] > 100 && t[2] > t[1] && t[2] < 2700)
    is('♪ and empty lines count as a break', lrc.map((l) => l.rest), [false, true, true, false])
    const long = buildSong([{ time: 0, text: Array.from({ length: 23 }, (_, k) => `w${k}`).join(' ') }, { time: 9000, text: 'end' }])
    const parts = splitLines(long, 9)
    is('long lines are split without losing a word', [parts.map((l) => l.words.length), parts.flatMap((l) => l.words.map((w) => w.text)).length, parts.map((l) => l.from)], [[8, 7, 8, 1], 24, [0, 8, 15, 23]])
    let wrong = 0
    for (let t = 0; t < 10000; t += 37) { const a = placeAt(long, t), b = placeAt(parts, t); if (long[a.i].from + a.k !== parts[b.i].from + b.k) wrong++ }
    is('and stay on time', wrong, 0)
    const dull = []
    for (let h = 0; h < 360; h += 15) for (const s of [0.1, 0.5, 1]) for (const st of STYLES) for (const lyBg of [null, 'black', 'colour']) {
      const l = lookFor(st, { lyBg, lyBgColour: null }, { colors: [{ h, s, l: 0.5 }, { h: h + 60, s, l: 0.5 }] }), on = l.colour || '#1b1c22'
      if (contrast(l.text, on) < 4.5 || contrast(l.key, on) < 3 || contrast(l.onKey, l.key) < 4) dull.push([st.id, h, s, lyBg])
    }
    is('words can be read on every cover’s colours', dull, [])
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
