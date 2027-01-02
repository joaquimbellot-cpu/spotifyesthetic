// Checks the built app against the pretend Spotify: things that broke before,
// and the features that are easy to break. Developers only.
//   npm run build && node dev/check.mjs [name…]
import { readdirSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { closing, open as launch, over, sleep } from './harness.mjs'
import { arrange } from '../src/upnext.js'
import { pickLyrics, readLyricsfile, wordLines } from '../src/lyrics.js'
import { TOUCH, buildSong, placeAt, splitLines } from '../src/sung.js'
import { pollClock, soundClock } from '../src/clock.js'
import { RISE, STYLES, contrast, lookFor, luminance, styleOf } from '../src/lyricStyles.js'
import { effectsFor, languageOf } from '../src/effects.js'
import { opposites } from '../src/opposites.js'
import { bare, strengths } from '../src/strong.js'
import { sungWords } from '../src/words.js'
import { H, N, W, backdrop, toLab } from '../src/backdrop.js'

const results = []
const is = (name, got, want = true) => {
  if (over()) return // (a job still running after its group failed)
  const ok = typeof want === 'function' ? want(got) : JSON.stringify(got) === JSON.stringify(want)
  results.push(ok)
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `\n    got ${JSON.stringify(got)}${typeof want === 'function' ? '' : `, wanted ${JSON.stringify(want)}`}`}`)
}
const apiCalls = (page, method, path = '') => page.evaluate(([m, p]) => window.fake.calls.filter((c) => c.host === 'api.spotify.com' && c.method === m && c.path.startsWith(p)).length, [method, path])
const until = (page, fn, arg, timeout = 12000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false)
// For a wait that the next steps need: if it never comes true, the group fails.
const must = async (page, fn, arg, timeout) => { if (!(await until(page, fn, arg, timeout))) throw new Error(`waited in vain for ${fn}`); return true }
const ready = (page, timeout) => must(page, () => window.fake.st.listed && document.querySelector('.list .row, .bigart'), null, timeout)
// Runs jobs a few at a time.
const few = async (n, jobs) => { const list = [...jobs]; await Promise.all(Array.from({ length: n }, async () => { while (list.length) await list.shift()() })) }
// Only this many browsers at once, however many jobs and groups want one: more than
// the processor can take makes the checks about timing fail. Never less than 2: a
// group may hold one while it opens another.
const BROWSERS = Math.max(2, availableParallelism() - 1)
let free = BROWSERS
const waiting = []
const giveBack = () => { const next = waiting.shift(); if (next) next(); else free++ }
const open = async (options) => {
  if (free) free--
  else await new Promise((r) => waiting.push(r))
  try {
    const app = await launch(options), close = app.close
    let closed
    app.close = () => (closed ??= close().finally(giveBack))
    return app
  } catch (e) { giveBack(); throw e }
}
const drag = async (page, box, from, to) => {
  await page.mouse.move(box.x + from, box.y + 11); await page.mouse.down()
  for (let i = 1; i <= 25; i++) { await page.mouse.move(box.x + from + ((to - from) * i) / 25, box.y + 11); await sleep(15) }
  await page.mouse.up()
}

// How far from its moment (`lead` before it is sung) each word lights up on the
// lyrics screen, by the pretend Spotify's own sound. Smallest first.
async function litOff(page, ms, lead) {
  const seen = await page.evaluate(async (time) => {
    const out = [], had = new Map(), end = performance.now() + time
    while (performance.now() < end) {
      const words = [...document.querySelectorAll('.ls .line:not(.out) .wd')]
      const id = words.map((w) => w.textContent).join(' '), on = words.filter((w) => w.classList.contains('on')).length
      // (a line that was already there when the watching began doesn't count)
      if (!had.has(id)) had.set(id, had.size ? 0 : on)
      for (let k = had.get(id); k < on; k++) out.push([id, k, window.fake.position()])
      had.set(id, on)
      await new Promise((r) => setTimeout(r, 8))
    }
    return out
  }, ms)
  // The same words and uneven timing as in fake-spotify.js; they come round every 24 s.
  const L = ['The lamps along the river start to glow', 'I count the windows on the way back home', 'Your coat is still hanging by the door', 'And every road is quiet in the rain', 'Hold on hold on the night is young', 'We were paper boats on silver water', 'Say my name and turn the radio low', 'Nothing here is heavy anymore']
  const off = seen.filter(([text]) => L.includes(text)).map(([text, k, at]) => {
    const near = Math.round((at - 1000) / 3000), l = [near - 1, near, near + 1].find((n) => n >= 0 && L[n % 8] === text)
    let t = 1000 + l * 3000
    for (let j = 0; j < k; j++) t += 140 + ((j * 7 + l * 3) % 5) * 90
    return Math.round(at - (t - lead))
  })
  return off.sort((a, b) => a - b)
}

const EDIT = styleOf('edit').lead

const CHECKS = {
  // The computer starts without a network: everything loads once it's there.
  async offline() {
    const { page, setSdkDown, close } = await open({ offline: true, sdkDown: true, playing: false })
    await sleep(2500)
    is('no scary message while there is no network', await page.locator('.toast').count(), 0)
    setSdkDown(false)
    await page.evaluate(() => { window.fake.offline = false; window.dispatchEvent(new Event('online')) })
    is('player connects once the network is back', await until(page, () => window.fake.st.listed))
    is('playlists load once the network is back', await until(page, () => document.querySelectorAll('.pls button').length === 9))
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
    await page.waitForSelector('.sung .wait')
    const seen = await page.evaluate(async () => {
      const out = [], had = new Map()
      const end = performance.now() + 9000
      while (performance.now() < end) {
        const line = document.querySelector('.sung:not(.out)')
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
      if (at > 1200) off.push(at - (t - TOUCH - RISE.plain)) // so that they can be read just before they are sung
    }
    off.sort((a, b) => a - b)
    is(`${off.length} words came in on time (middle ${Math.round(off[off.length >> 1])} ms, worst ${Math.round(off.at(-1))} ms)`, off, (x) => x.length > 15 && x[0] > -60 && x[x.length >> 1] < 60 && x.at(-1) < 200)
    await page.keyboard.press(' '); await sleep(300)
    const count = () => page.evaluate(() => document.querySelectorAll('.sung:not(.out) .w:not(.wait)').length)
    const a = await count(); await sleep(900)
    is('words wait while the music is paused', await count(), a)
    await page.locator('.lyrics').hover(); await page.getByText('Timing').click()
    const said = () => page.locator('.vtnudge .by').innerText()
    is('a song starts without any change to its timing', await said(), 'On time')
    await page.getByText('Earlier', { exact: true }).click(); await page.getByText('Earlier', { exact: true }).click()
    is('timing can be moved for one song', await said(), '0.2 s earlier')
    for (let n = 0; n < 3; n++) await page.getByText('Later', { exact: true }).click()
    is('the other way too', await said(), '0.1 s later')
    is('no errors with timed words', errors, [])
    await close()
  },
  async plainLyrics() {
    const { page, errors, close } = await open({ position: 4500, words: false })
    is('songs without word timing still show lyrics line by line', await until(page, () => document.querySelector('.lyrics .sung')?.innerText.length > 5 && !document.querySelector('.sung:not(.out) .wait')))
    // A moment without network is not "no lyrics", and the next song's are fetched ahead.
    is("the next song's lyrics are fetched ahead", await until(page, () => window.fake.calls.filter((c) => c.host === 'lrclib.net').length === 4)) // (each time its own entry and a search)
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
  // Spotify can't take a song out of its queue: it is hidden, and skipped when its turn comes.
  async upNextRemove() {
    const { page, errors, close } = await open({ songMs: 20000 })
    await ready(page); await page.mouse.move(150, 420) // (the songs hold still)
    const row = (n) => page.locator('.list .rowwrap').nth(n)
    const now = () => page.locator('.bar .mid b').innerText().then((x) => x.split(' · ')[0])
    const names = () => page.locator('.upn .row b').allInnerTexts()
    const out = (name) => page.getByLabel(`Remove ${name} from Up next`).first().dispatchEvent('click')
    for (const n of [5, 9]) { await row(n).locator('.add').dispatchEvent('click') }
    await sleep(600)
    await page.getByRole('tab', { name: /Up next/ }).click(); await page.waitForSelector('.upn .row'); await sleep(900)
    is('before: two songs lined up, then the playlist', (await names()).slice(0, 4), ['Radio Silence', 'Low Tide', 'Night Swim', 'Copper Sky'])
    await out('Radio Silence'); await out('Night Swim'); await sleep(200)
    is('✕ takes out a song you lined up, and one of the playlist', (await names()).slice(0, 3), ['Low Tide', 'Copper Sky', 'Slow Elevator'])
    is('the same song further down the playlist stays', (await names()).includes('Radio Silence'))
    is('the number of lined up songs goes down', await page.locator('.qtabs i').innerText(), '1')
    is('the Next button names the right song, or none', await page.getByLabel('Next', { exact: true }).getAttribute('title'), (x) => !x?.includes('Radio'))
    await page.keyboard.press('ArrowRight')
    is('the song you took out is skipped', await until(page, () => document.querySelector('.bar .mid b').textContent.startsWith('Low Tide'), null, 3000))
    // This time the song ends by itself.
    await page.evaluate(() => window.fake.setPos(19700))
    is('also when a song ends by itself', await until(page, () => document.querySelector('.bar .mid b').textContent.startsWith('Copper Sky'), null, 4000))
    await sleep(1500)
    is('and nothing else is', [await now(), (await names())[0]], ['Copper Sky', 'Slow Elevator'])
    // Taken out, but then you choose it yourself.
    await out('Slow Elevator'); await out('Glass Garden'); await sleep(200)
    await page.getByRole('tab', { name: 'Playlist' }).click(); await row(3).locator('.row').click(); await sleep(1500)
    is('a song you took out still plays when you choose it', await now(), 'Slow Elevator')
    await page.keyboard.press('ArrowRight'); await sleep(1200)
    is('and the other one is still skipped', await now(), 'Radio Silence')
    // Taken out and put back with +.
    await row(7).locator('.add').dispatchEvent('click'); await sleep(500)
    await page.getByRole('tab', { name: /Up next/ }).click(); await sleep(900); await out('Velvet Static'); await sleep(200)
    await page.getByRole('tab', { name: 'Playlist' }).click(); await row(7).locator('.add').dispatchEvent('click'); await sleep(400)
    is('+ puts it back without adding it twice', await page.evaluate(() => window.fake.st.queue), ['spotify:track:t7'])
    await page.keyboard.press('ArrowRight'); await sleep(1200)
    is('and then it plays', await now(), 'Velvet Static')
    is('no errors while taking songs out', errors, [])
    await close()
  },
  // The floating songs at the side: small until you reach for them, or gone.
  async sideSongs() {
    const { page, errors, close } = await open({ index: 5, position: 20000 })
    await ready(page); await page.mouse.move(720, 700)
    const small = () => until(page, () => document.querySelector('.queue.small'))
    const big = () => until(page, () => document.querySelector('.queue:not(.small)'), null, 1000)
    // The songs you can see, from top to bottom: name, height, how round.
    const seen = () => page.evaluate(() => { const l = document.querySelector('.queue .list').getBoundingClientRect(); return [...document.querySelectorAll('.queue .list .row')].map((r) => ({ name: r.querySelector('b').textContent, b: r.getBoundingClientRect(), o: +getComputedStyle(r).opacity, at: getComputedStyle(r).pointerEvents })).filter((r) => r.o > 0.05 && r.b.bottom > l.top && r.b.top < l.bottom).map((r) => ({ name: r.name, x: r.b.x + r.b.width / 2, y: r.b.y + r.b.height / 2, w: Math.round(r.b.width), h: Math.round(r.b.height), click: r.at !== 'none' })) })
    is('the songs get small when you leave them alone', await small())
    await sleep(900)
    const few = await seen()
    is('then a few round covers stay, the playing song in the middle and biggest', [few.length, few[3].name, few.every((r) => Math.abs(r.w - r.h) < 2 && r.click), few[3].h > few[2].h && few[2].h > few[1].h && few[1].h > few[0].h], [7, 'Radio Silence', true, true])
    await page.mouse.move(2, 480)
    is('they grow back when the mouse goes to the edge of the screen', await big())
    await sleep(800)
    is('and hold still while you choose', await page.evaluate(() => document.querySelector('.queue .list').getAnimations({ subtree: true }).length), 0)
    // (in steps, across the list: that is how they notice that the mouse has left)
    await page.mouse.move(720, 700, { steps: 10 }); await must(page, () => document.querySelector('.queue.small')); await sleep(900)
    const pick = (await seen())[5]
    // Clicked while still small: a mouse moved there first would make them big.
    await page.locator('.queue .row', { hasText: pick.name }).dispatchEvent('click'); await page.mouse.move(pick.x, pick.y)
    is('clicking a small cover plays that song', await until(page, (n) => document.querySelector('.card b').textContent === n, pick.name, 3000))
    await sleep(2200)
    is('the list stays big while the mouse is on it', await page.locator('.queue.small').count(), 0)
    // Somewhere else in a long list: it stays there, until the next song.
    await page.getByRole('button', { name: 'Everything I like' }).click(); await must(page, () => document.querySelectorAll('.list .row').length === 500)
    await page.mouse.move(150, 500); await page.mouse.wheel(0, 9000); await sleep(500)
    const place = () => page.evaluate(() => Math.round(document.querySelector('.queue .list').scrollTop))
    const at = await place()
    is('only the songs on the screen are set to float', await page.locator('.queue [data-near]').count(), (n) => n > 5 && n < 16)
    await page.mouse.move(720, 700); await must(page, () => document.querySelector('.queue.small')); await sleep(900)
    is('scrolled away from the playing song: the list stays where you were', [await place(), (await seen()).length], [at, 7])
    is('and only what you see moves', await page.evaluate(() => document.querySelector('.queue .list').getAnimations({ subtree: true }).filter((a) => a.animationName === 'drift').length), 7)
    // The keyboard.
    for (let k = 0; k < 60; k++) { await page.keyboard.press('Tab'); if (await page.evaluate(() => document.activeElement.closest('.queue'))) break }
    is('Tab brings the list back too', await big())
    await page.evaluate(() => document.activeElement.blur())
    // Gone, and back.
    await page.keyboard.press('h')
    is('H takes the songs away completely', await until(page, () => !document.querySelector('.queue'), null, 2000))
    await sleep(600)
    is('the album and the lyrics move into the room', await page.evaluate(() => { const c = document.querySelector('.stage').getBoundingClientRect(), l = document.querySelector('.lyrics').getBoundingClientRect(); return c.x + c.width / 2 < 600 && l.x < 900 && l.x > c.right }))
    await page.reload(); await page.waitForSelector('.card b'); await sleep(400)
    is('they stay away after a restart', await page.locator('.queue').count(), 0)
    await page.getByRole('button', { name: 'Songs', exact: true }).click(); await ready(page); await sleep(900)
    is('the Songs button brings them back, big', [await page.locator('.queue:not(.small)').count(), await page.getByRole('button', { name: 'Songs', exact: true }).count()], [1, 0])
    await page.getByLabel('Hide the songs').click(); await sleep(150); await page.keyboard.press('h'); await sleep(1500)
    is('changing your mind halfway leaves them on the screen', (await seen()).length, (n) => n > 5)
    // Always big, if you prefer that.
    await page.getByRole('button', { name: 'Style' }).click(); await page.getByLabel("Make them small when I'm not using them").click(); await page.getByRole('button', { name: 'Done' }).click()
    await page.mouse.move(720, 700); await sleep(7500)
    is('they stay big if you switch that off', await page.locator('.queue.small').count(), 0)
    is('no errors at the side', errors, [])
    await close()
  },
  // The buttons at the top: there for a moment, then only with the mouse at the top.
  async topButtons() {
    const { page, errors, close } = await open()
    await ready(page); await page.mouse.move(720, 500)
    const look = () => page.evaluate(() => +getComputedStyle(document.querySelector('.toolbar')).opacity)
    is('the top buttons show when you open the app', await look(), 1)
    await sleep(5000)
    is('and are gone a few seconds later', await look(), 0)
    is('the clock stays', await page.locator('.clock b').isVisible())
    await page.mouse.move(400, 8); await sleep(400)
    is('they come back with the mouse at the top of the screen', await look(), 1)
    const b = await page.getByRole('button', { name: 'Lyrics', exact: true }).boundingBox()
    await page.mouse.move(b.x + 20, b.y + b.height - 2); await sleep(900)
    is('and stay while the mouse is on them', await look(), 1)
    await page.mouse.move(720, 400); await sleep(1200)
    is('and go when it leaves', await look(), 0)
    await page.keyboard.press('Tab'); await page.getByRole('button', { name: 'Style' }).focus(); await sleep(400)
    is('the Tab key finds them too', await look(), 1)
    await page.evaluate(() => document.activeElement.blur()); await sleep(1200)
    await page.keyboard.press('h'); await sleep(900)
    is('hiding the songs shows for a moment how to get them back', [await look(), await page.getByRole('button', { name: 'Songs', exact: true }).count()], [1, 1])
    await sleep(4500)
    is('then nothing is left at the top but the clock', await look(), 0)
    await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.mouse.up()
    is('they work at the first click', await until(page, () => document.querySelector('#lyr'), null, 2000))
    is('no errors at the top', errors, [])
    await close()
  },
  // The lyrics screen has the same buttons at the top, and they hide the same way.
  async lyricsTopButtons() {
    const { page, errors, close } = await open({ position: 33300, settings: { mode: 'lyr', video: false } })
    await page.waitForSelector('#lyr .ls .wd', { state: 'attached' })
    const bar = () => page.evaluate(() => +getComputedStyle(document.querySelector('#lyr .toolbar')).opacity)
    // (a mouse that keeps moving: once it rests, everything fades)
    const stir = async (ms, x = 720, y = 400) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) await page.mouse.move(x + (Date.now() % 9), y) }
    await stir(600)
    is('the buttons at the top of the lyrics screen show when it opens', await bar(), 1)
    await stir(4600)
    is('and are gone a few seconds later, also while the mouse moves', [await bar(), await page.locator('#lyr:not(.idle)').count()], [0, 1])
    await stir(500, 500, 40)
    is('they come back with the mouse at the top', await bar(), 1)
    is('nothing lies over the words up there', await page.evaluate(() => Boolean(document.elementFromPoint(560, 60).closest('.lytop'))), false)
    await stir(1200)
    is('and go when it leaves', await bar(), 0)
    await page.getByRole('button', { name: 'Lyric style' }).focus(); await page.keyboard.press('Tab'); await sleep(300)
    is('the Tab key finds them', await bar(), 1)
    await page.evaluate(() => document.activeElement.blur()); await stir(1200)
    // A finger far from a mouse: the first tap on a hidden button only shows them, the second presses it.
    const cdp = await page.context().newCDPSession(page), b = await page.getByRole('button', { name: 'Lyric style' }).boundingBox()
    const tap = async () => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] }); await sleep(60); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(600) }
    const jumps = () => page.evaluate(() => window.fake.sdk.filter((x) => x === 'seek').length), n = await jumps()
    const hidden = await bar(); await tap()
    is('a tap on a hidden one only shows them', [hidden, await bar(), await page.locator('.lypanel').count(), await jumps() - n], [0, 1, 0, 0])
    await tap()
    is('the next tap presses it', await page.locator('.lypanel').count(), 1)
    await page.keyboard.press('s'); await stir(5000)
    const a = await page.getByRole('button', { name: 'Aesthetic' }).boundingBox(), was = await bar()
    await page.mouse.move(a.x + 20, a.y + 20); await page.mouse.down(); await page.mouse.up()
    is('with the mouse they work at the first click', [was, await until(page, () => document.querySelector('#aes'), null, 2000)], [0, true])
    await page.keyboard.press('k'); await page.setViewportSize({ width: 390, height: 800 }); await sleep(400)
    is('they fit in a phone-size window', await page.evaluate(() => { const t = document.querySelector('#lyr .toolbar').getBoundingClientRect(), x = document.querySelector('.lytop .x').getBoundingClientRect(); return x.right < t.right && t.right <= innerWidth && t.left > 0 }))
    is('no errors at the top of the lyrics screen', errors, [])
    await close()
  },
  // The little style tag above the lyrics is only there while you use it.
  async lyricsTag() {
    const { page, errors, close } = await open()
    await ready(page); await page.mouse.move(720, 700); await page.waitForSelector('.vt'); await sleep(1200)
    const look = () => page.evaluate(() => +getComputedStyle(document.querySelector('.vt')).opacity)
    is('no style tag above the lyrics while the mouse is elsewhere', await look(), 0)
    await page.locator('.lyrics').hover(); await sleep(400)
    is('it comes with the mouse on the lyrics', await look(), (x) => x > 0.7)
    await page.locator('.vt').click(); await sleep(300)
    is('and opens the styles', await page.locator('.vtpick button').count(), (x) => x > 5)
    await page.mouse.move(720, 700); await sleep(500)
    is('a short slip off the lyrics keeps them open', await page.locator('.vtpick').count(), 1)
    await page.locator('.lyrics').hover(); await sleep(1800)
    is('also after coming back', await page.locator('.vtpick').count(), 1)
    await page.mouse.move(720, 700); await sleep(2600)
    is('and all of it goes when you leave', [await page.locator('.vtpick').count(), await look()], [0, 0])
    await page.keyboard.press('Tab'); await page.locator('.vt').focus(); await sleep(400)
    is('the Tab key finds the tag too', await look(), 1)
    is('no errors with the style tag', errors, [])
    await close()
  },
  // Liked Songs is one of the playlists in the bar.
  async likedSongs() {
    const { page, errors, close } = await open({ liked: 130 })
    await ready(page)
    const bar = () => page.locator('.pls button').allInnerTexts()
    is('Liked Songs comes first in the playlist bar', (await bar()).slice(0, 2), ['Liked Songs', 'Late night drive'])
    is('and does not take the place of the playlist you had open', await page.locator('.pls button.on').innerText(), 'Late night drive')
    await page.getByRole('button', { name: 'Liked Songs' }).click()
    is('it shows all your liked songs', await until(page, () => document.querySelectorAll('.list .row').length === 130))
    await page.locator('.list .row').nth(20).click(); await sleep(500)
    is('a song from it plays, with the ones around it lined up', await page.evaluate(() => [window.fake.cur(), window.fake.st.uris.length]), ['spotify:track:t60', 100])
    // Liking and unliking while it's open.
    const asked = () => apiCalls(page, 'GET', '/me/tracks')
    let n = await asked()
    await page.evaluate(() => { const f = window.fetch; window.__liked = ['spotify:track:t60']; window.fake.respond = (u, m) => { if (u.pathname === '/v1/me/tracks' && m === 'GET') { const off = +u.searchParams.get('offset') || 0; const all = [1, ...Array.from({ length: 130 }, (_, k) => k * 3)].map((x) => ({ track: window.fake.track(x) })); return new Response(JSON.stringify({ items: all.slice(off, off + 50), total: all.length, limit: 50, offset: off, next: off + 50 < all.length ? 'more' : null }), { status: 200 }) } } })
    await page.getByLabel('Like', { exact: true }).click()
    is('a song you like comes on top right away', await until(page, () => document.querySelectorAll('.list .row').length === 131 && document.querySelector('.list .row b').textContent === 'Night Swim', null, 3000))
    is('which costs one request', (await asked()) - n, 1)
    await page.reload(); await ready(page)
    is('it is still open after a restart', await page.locator('.pls button.on').innerText(), 'Liked Songs')
    // The editor.
    await page.getByLabel('Edit the playlist bar').click()
    await page.getByLabel('Move Liked Songs down').click(); await page.getByRole('button', { name: 'Save' }).click(); await sleep(200)
    is('you can move it', (await bar()).slice(0, 2), ['Late night drive', 'Liked Songs'])
    await page.getByLabel('Edit the playlist bar').click()
    await page.locator('.barlist li', { hasText: 'Liked Songs' }).locator('input').click(); await page.getByRole('button', { name: 'Save' }).click(); await sleep(200)
    is('and take it out', (await bar()).includes('Liked Songs'), false)
    is('no errors with Liked Songs', errors, [])
    await close()
    // Nothing played yet, and Spotify has nothing to carry on with.
    const idle = await open({ liked: 130, playing: false, settings: { playlist: 'liked' } })
    await ready(idle.page)
    await must(idle.page, () => document.querySelectorAll('.list .row').length === 130)
    await idle.page.evaluate(() => { window.fake.respond = (u, m) => (u.pathname === '/v1/me/player' && m === 'PUT' ? new Response(JSON.stringify({ error: { status: 404, message: 'Device not found' } }), { status: 404, headers: { 'content-type': 'application/json' } }) : null) })
    await idle.page.keyboard.press('Space')
    is('play starts Liked Songs when nothing was playing', await until(idle.page, () => window.fake.st.uris.length === 100 && !window.fake.st.paused, null, 8000))
    is('and the whole list is still there', await idle.page.locator('.list .row').count(), 130)
    is('without errors', idle.errors, [])
    await idle.close()
  },
  // Aesthetic mode's background: colour everywhere, also with a black cover.
  // The ring of light around Aesthetic mode, and its setting.
  async ring() {
    const { page, close, errors } = await open({ settings: { video: false } })
    await ready(page)
    const ring = page.locator('.ringlight'), pick = async (name) => { await page.evaluate(() => [...document.querySelectorAll('.tool')].at(-1).click()); await page.locator('.dlg').getByRole('button', { name, exact: true }).click(); await page.getByRole('button', { name: 'Done' }).click() }
    const line = () => ring.evaluate((x) => getComputedStyle(x).boxShadow)
    is('ring: there from the start, also with older settings', await ring.count(), 1)
    is('ring: goes around the whole screen and lets clicks through', await ring.evaluate((x) => { const r = x.getBoundingClientRect(); return [r.x, r.y, r.width === innerWidth, r.height === innerHeight, getComputedStyle(x).pointerEvents] }), [0, 0, true, true, 'none'])
    const white = await line()
    await pick("Song's colour"); await sleep(1000)
    is('ring: takes the song’s colour', (await line()) !== white)
    await pick('Off')
    is('ring: can be turned off', await ring.count(), 0)
    await page.reload(); await ready(page)
    is('ring: and stays off', await ring.count(), 0)
    await pick('White')
    is('ring: and back on', await ring.count(), 1)
    await page.keyboard.press('f'); await sleep(300)
    is('ring: not in Focus mode', await ring.count(), 0)
    is('ring: no errors', errors, [])
    await close()
  },

  async colours() {
    // A cover of one colour, with a mark of another one in the middle.
    const cover = (all, mark) => { const d = new Uint8ClampedArray(N * N * 4); for (let i = 0; i < N * N; i++) d.set([...(mark && Math.hypot((i % N) - N / 2, Math.floor(i / N) - N / 2) < 1.5 ? mark : all), 255], i * 4); return d }
    const dot = (data, u, v) => { const o = (Math.floor(v * H) * W + Math.floor(u * W)) * 4, [L, a, b] = toLab(data[o], data[o + 1], data[o + 2]); return { L, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360, hex: `#${[...data.slice(o, o + 3)].map((x) => x.toString(16).padStart(2, '0')).join('')}` } }
    const BLUE = '#5b9bff', PINK = '#ff6b9a'
    const covers = { black: cover([0, 0, 0]), 'nearly black': cover([9, 9, 11]), grey: cover([120, 121, 120]), white: cover([255, 255, 255]), 'black with a red mark': cover([10, 10, 10], [200, 25, 30]), yellow: cover([250, 215, 40]), brown: cover([90, 60, 40]), blue: cover([20, 50, 200]), lime: cover([198, 255, 58]), 'yellow on blue': cover([30, 60, 180], [250, 215, 40]), 'pink on green': cover([40, 130, 60], [240, 120, 180]), 'red on teal': cover([20, 120, 120], [220, 50, 50]), 'no cover': null }
    const all = Object.entries(covers).map(([name, d]) => [name, backdrop(d, BLUE)])
    is('the middle has colour with every cover', all.filter(([, x]) => dot(x.data, 0.5, 0.5).C < 0.03).map(([n]) => n), [])
    is('but it stays subtle, also at the edge', all.filter(([, x]) => { for (let u = 0.01; u < 1; u += 0.07) for (let v = 0.01; v < 1; v += 0.07) if (dot(x.data, u, v).C > 0.1) return true; return dot(x.data, 0.5, 0.5).C > 0.07 }).map(([n]) => n), [])
    is('and is a softer shade of the edge', all.filter(([, x]) => { const m = dot(x.data, 0.5, 0.5).L; return m < 0.25 || m > dot(x.data, 0.02, 0.5).L - 0.03 }).map(([n]) => n), [])
    is('white words can be read everywhere', all.filter(([, x]) => { for (let u = 0.01; u < 1; u += 0.07) for (let v = 0.01; v < 1; v += 0.07) if (contrast('#ffffff', dot(x.data, u, v).hex) < 4.5) return true; return false }).map(([n]) => n), [])
    is('a black cover with a red mark turns red', dot(backdrop(covers['black with a red mark'], BLUE).data, 0.5, 0.5).h, (h) => h < 45 || h > 345)
    is('lime stays green instead of brown', dot(backdrop(covers.lime, BLUE).data, 0.5, 0.5).h, (h) => h > 120 && h < 150)
    is('black with a tint nobody sees counts as black', backdrop(cover([0, 2, 1]), BLUE).own, false)
    is('a black and white cover takes the clock colour', [BLUE, PINK].map((c) => dot(backdrop(covers.black, c).data, 0.5, 0.5).h), ([b, p]) => b > 230 && b < 290 && (p > 340 || p < 30))
    is('also when that is white', dot(backdrop(covers.black, '#f2f2f2').data, 0.5, 0.5).C, (c) => c > 0.03)

    const hexOf = (rgb) => `#${rgb.match(/\d+/g).map((x) => (+x).toString(16).padStart(2, '0')).join('')}`
    const hueOf = (rgb) => { const [, a, b] = toLab(...rgb.match(/\d+/g).map(Number)); return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 }
    is('the clock can be read on every cover’s colours', all.filter(([, x]) => [0.46, 0.5, 0.54].some((u) => [0.06, 0.12, 0.18].some((v) => contrast(hexOf(x.clock), dot(x.data, u, v).hex) < 4.2))).map(([n]) => n), [])
    is('and has the same colour as the light at the edge', all.filter(([, x]) => Math.abs(((hueOf(x.clock) - hueOf(x.glow) + 540) % 360) - 180) > 12).map(([n]) => n), [])

    // In the app: one black cover, one red, one green.
    const { page, ctx, errors, close } = await open({ settings: { video: false } })
    const flat = { 0: '#050505', 1: '#c01820', 2: '#18a040' }
    await ctx.route('https://i.scdn.co/**', (r) => { const n = +r.request().url().split('/').pop().split('-')[0]; return n === 3 ? r.abort() : r.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${flat[n] || '#777'}"/></svg>` }) })
    await page.reload(); await ready(page)
    const middle = () => page.evaluate(() => { const c = document.querySelector('.cbg'); return [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data].slice(0, 3) })
    const settled = async (test) => { for (let i = 0; i < 60; i++) { const c = await middle(); if (test(c)) return true; await sleep(100) } return middle() }
    const blue = ([r, g, b]) => b > r + 25 && b > g + 15, red = ([r, g, b]) => r > g + 25 && r > b + 25, green = ([r, g, b]) => g > r + 25 && g > b + 15
    is('in the app a black cover gives the clock colour', await settled(blue))
    const clock = () => page.evaluate(() => getComputedStyle(document.querySelector('.clock b')).color.match(/[\d.]+/g).map(Number))
    const clockTurns = async (test) => { for (let i = 0; i < 40; i++) { if (test(await clock())) return true; await sleep(100) } return clock() }
    is('and the clock is a light shade of it', await clockTurns(([r, g, b]) => b > 240 && r > 120 && r < 190))
    is('and so do the glow and the song that is playing', await page.evaluate(() => { const v = (x) => getComputedStyle(document.querySelector(x)).getPropertyValue('--acc'); return [v('.glow') === v('.row.on'), v('.glow') !== v('body')] }), [true, true])
    await page.getByLabel('Shuffle').click(); await page.waitForSelector('.mode.on')
    const seen = await page.evaluate(() => { const cx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d'); cx.fillStyle = getComputedStyle(document.querySelector('.mode.on')).color; cx.fillRect(0, 0, 1, 1); const c = document.querySelector('.cbg'), hex = (d) => `#${[...d].slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('')}`; return [hex(cx.getImageData(0, 0, 1, 1).data), hex(c.getContext('2d').getImageData(c.width * 0.22, c.height * 0.93, 1, 1).data)] })
    is('shuffle that is on stands out from a background of its own colour', contrast(...seen), (c) => c > 3.5)
    await page.getByLabel('Shuffle').click()
    await page.evaluate(() => window.fake.skip(1))
    is('the next song brings its own colour', await settled(red))
    is('also to the clock', await clockTurns(([r, g, b]) => r > 240 && g < 190 && b < 190))
    const first = await page.evaluate(async () => {
      const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k })), next = (sel) => new Promise((r) => { const f = () => (document.querySelector(sel) ? r() : requestAnimationFrame(f)); f() })
      key('f'); await next('#foc'); key('f'); await next('#aes')
      return getComputedStyle(document.querySelector('.clock b')).color.match(/[\d.]+/g).map(Number)
    })
    is('which is there at once when you come back from Focus', first, ([r, g, b]) => r > 240 && g < 190 && b < 190)
    await page.getByLabel('Style').click()
    is('no colours to pick while the clock follows the song', await page.locator('.dlg .lysw').count(), 0)
    await page.getByLabel('Clock colour matches the song').click()
    await page.getByLabel('Clock colour #c6ff3a').click()
    is('a picked colour stays the same', await clockTurns((c) => c.join() === '198,255,58'))
    await page.getByLabel('Clock colour: pick any colour').fill('#12ab9f')
    is('it can be any colour', await clockTurns((c) => c.join() === '18,171,159'))
    is('and is remembered', await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('player-settings')); return [s.clockSong, s.clock] }), [false, '#12ab9f'])
    await page.getByLabel('Clock colour matches the song').click()
    is('and back to the song’s colour', await clockTurns(([r, g, b]) => r > 240 && g < 190 && b < 190))
    await page.getByLabel('Clock colour matches the song').click(); await page.getByLabel('Clock colour #5b9bff').click(); await page.getByLabel('Clock colour matches the song').click()
    await page.getByRole('button', { name: 'Done' }).click()
    await page.evaluate(() => { window.fake.skip(1); setTimeout(() => window.fake.skip(-1), 120); setTimeout(() => window.fake.skip(1), 260) })
    await sleep(1600)
    is('skipping quickly ends with the last one', green(await middle()))
    await page.evaluate(() => window.fake.skip(1))
    is('a cover that does not load gives the clock colour', await settled(blue))
    await page.evaluate(() => localStorage.setItem('player-settings', JSON.stringify({ video: false, clock: '#ff6b9a' })))
    await page.reload(); await ready(page)
    is('settings saved before this existed follow the song too', await page.evaluate(() => document.querySelector('.clock').style.getPropertyValue('--clock') !== ''))
    is('it fills the whole screen', await page.evaluate(() => { const r = document.querySelector('.cbg').getBoundingClientRect(); return [r.x, r.y, r.width === innerWidth, r.height === innerHeight] }), [0, 0, true, true])
    is('no errors with the colours', errors, [])
    await close()
  },
  // The cover grows into a wide window with black around it, and back into the card.
  async bigCover() {
    const { page, errors, close } = await open()
    await ready(page)
    const art = () => page.evaluate(() => { const a = document.querySelector('.bigart .art')?.getBoundingClientRect(); return a ? [a.x, a.y, a.width, a.height].map(Math.round) : null })
    const inside = (a) => a && a[2] > 900 && a[2] < 1200 && Math.abs(a[0] * 2 + a[2] - 1440) < 3 && Math.abs(a[1] * 2 + a[3] - 900) < 3
    const card = await page.evaluate(() => { const i = document.querySelector('.card img'); return i.offsetWidth })
    // How wide it is the first time it can be seen.
    const start = page.evaluate(() => new Promise((done) => { const look = () => { const a = document.querySelector('.bigart .art'); if (a) done(Math.round(a.getBoundingClientRect().width)); else requestAnimationFrame(look) }; look() }))
    await page.locator('.card').click()
    is('the cover starts from the card', await start, (w) => w >= card && w < 1100)
    await sleep(800)
    is('and ends up in the middle, with room around it', await art(), inside)
    is('what is around it is black', await page.evaluate(() => { const d = document.querySelector('.bigart .dark'), r = d.getBoundingClientRect(), c = getComputedStyle(d); return [r.width === innerWidth, r.height === innerHeight, c.backgroundColor, c.opacity] }), [true, true, 'rgb(0, 0, 0)', '1'])
    is('title and buttons are over the picture', await page.evaluate(() => { const a = document.querySelector('.bigart .art').getBoundingClientRect(), b = document.querySelector('.bar').getBoundingClientRect(); return b.top > a.top && b.bottom < a.bottom && b.left > a.left && b.right < a.right }))
    const ring = page.getByRole('button', { name: 'Ring of light' }), rings = []
    for (let i = 0; i < 3; i++) { await ring.click(); rings.push(await page.evaluate(() => document.querySelector('.ringlight')?.className || 'off')) }
    is('its button goes through the rings of light', rings, ['ringlight song', 'off', 'ringlight warm'])
    is('the songs at the side are gone, also with the mouse there and after H', [await page.locator('.queue').count(), await (async () => { await page.mouse.move(60, 450); await page.keyboard.press('h'); await sleep(700); return page.locator('.queue').count() })()], [0, 0])
    is('the clock, lyrics and buttons stay', await page.evaluate(() => ['.clock b', '.lyrics', '.bar'].every((x) => { const r = document.querySelector(x).getBoundingClientRect(); return document.querySelector('#aes').contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })))
    const before = await page.evaluate(() => document.querySelector('.bigart img').src)
    await page.keyboard.press('ArrowRight'); await sleep(1500)
    is('the next song brings its own cover', await page.evaluate((was) => { const f = window.fake; const src = document.querySelector('.bigart .sharp').src; return [document.querySelectorAll('.bigart .cover1').length, src === f.track(f.st.i).album.images[0].url, src !== was] }, before), [1, true, true])
    await page.reload(); await ready(page); await sleep(1100)
    is('it stays big after a restart', await art(), inside)
    await page.getByLabel('Make the cover small again').click(); await sleep(900)
    is('one more click and it is the card again', [await art(), await page.evaluate(() => getComputedStyle(document.querySelector('.card')).visibility)], [null, 'visible'])
    await page.locator('.card').click(); await sleep(150); await page.keyboard.press('Escape'); await sleep(900)
    is('Esc works too, also halfway', await art(), null)
    is('and the songs are back', await page.locator('.queue:not(.leaving)').count(), 1)
    is('no errors with the big cover', errors, [])
    await close()
  },
  async sideSongsElsewhere() {
    const jobs = [
      async () => {
        const { page, close } = await open({ playing: false })
        await ready(page); await page.mouse.move(720, 700); await sleep(8000)
        is('the songs stay big while nothing plays', await page.locator('.queue.small').count(), 0)
        await close()
      },
      async () => {
        const { page, close } = await open({ width: 420, height: 900 })
        await ready(page); await sleep(8000)
        is('and on a narrow window, where they are below the lyrics', await page.locator('.queue.small').count(), 0)
        await close()
      },
      async () => {
        const { page, errors, close } = await open({ index: 2 })
        await ready(page); await page.mouse.move(720, 700); await page.waitForSelector('.queue.small', { timeout: 12000 })
        await page.keyboard.press('f'); await page.waitForSelector('#foc'); await sleep(300)
        is('Focus mode has no floating songs', await page.locator('#foc .small, #foc .qhide, #foc [data-near], #foc [data-away]').count(), 0)
        await page.keyboard.press('f'); await page.waitForSelector('#aes'); await sleep(200)
        is('back from Focus mode they are still small', await page.locator('.queue.small').count(), 1)
        // Up next, small: what comes next is on top and biggest.
        await page.mouse.move(30, 480); await page.getByRole('tab', { name: /Up next/ }).click(); await page.waitForSelector('.upn .row'); await page.mouse.move(720, 700)
        await page.waitForSelector('.queue.small'); await sleep(900)
        const h = () => page.evaluate(() => [...document.querySelectorAll('.upn .row')].filter((r) => +getComputedStyle(r).opacity > 0.05).map((r) => r.getBoundingClientRect()).map((b) => [Math.round(b.width), Math.round(b.height)]))
        const four = await h()
        is('Up next gets small too, the next song first', four.length === 4 && four.every(([w, x], i) => Math.abs(w - x) < 2 && (!i || x < four[i - 1][1])))
        is('no errors going back and forth', errors, [])
        await close()
      },
      async () => {
        const { page, close } = await open({ index: 5 })
        const small = () => page.locator('.queue.small').count(), left = async (ms = 2600) => { await page.mouse.move(720, 500, { steps: 3 }); await sleep(ms); return small() }
        await ready(page); await page.mouse.move(720, 500); await page.waitForSelector('.queue.small', { timeout: 12000 })
        await page.mouse.move(40, 480, { steps: 3 }); await sleep(300); await page.keyboard.press('l'); await page.mouse.move(42, 482); await sleep(2200); await page.keyboard.press('Escape'); await sleep(200); await page.mouse.move(44, 484, { steps: 3 }); await sleep(300)
        is('the mouse was on them when the library closed: they grow', await small(), 0)
        // Another window gives the song you clicked its focus back, as if you were using the keyboard.
        await page.mouse.move(150, 500); await page.mouse.down(); await page.mouse.up(); await page.keyboard.press(' ')
        await page.evaluate(() => { const b = document.activeElement; b.blur(); b.focus({ focusVisible: true }) })
        is('coming back from another window does not keep them big', await left(), 1)
        // Playing a song in Up next with the keyboard takes that song out of the list.
        await page.mouse.move(40, 480); await sleep(200); await page.getByRole('tab', { name: /Up next/ }).click(); await page.waitForSelector('.upn button.row'); await page.mouse.move(720, 500)
        for (let k = 0; k < 9 && !(await page.evaluate(() => document.activeElement.matches('.upn .row'))); k++) await page.keyboard.press('Tab')
        is('Tab reaches a song in Up next and keeps the list big', [await page.evaluate(() => document.activeElement.matches('.upn .row')), await left()], [true, 0])
        await page.keyboard.press('Enter'); await sleep(600)
        is('playing it with Enter lets the list get small again', await left(), 1)
        // Nothing comes next: there is nothing to show small.
        await page.getByLabel(/Repeat/).click(); await page.getByLabel(/Repeat/).click(); await sleep(600)
        is('Up next without songs is big, so you can read why', [await small(), await page.getByText('This song is on repeat').isVisible()], [0, true])
        await page.getByLabel(/Repeat/).click(); await left()
        await page.mouse.move(40, 480); await sleep(200); await page.mouse.move(720, 500); await sleep(1150); await page.keyboard.press('h'); await sleep(1500); await page.keyboard.press('h'); await sleep(400)
        is('hidden just before they got small: they come back big', await small(), 0)
        await close()
      },
      async () => {
        // Minimized, and the music comes from another playlist than the one on the screen.
        const { page, close } = await open({ context: 'spotify:playlist:p2', settings: { playlist: 'p0' } })
        await ready(page); await page.mouse.move(720, 700); await page.waitForSelector('.queue.small', { timeout: 12000 })
        const vis = (v) => page.evaluate((x) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')) }, v)
        await vis('hidden'); await must(page, () => document.querySelector('.view').hidden, null, 20000)
        await page.evaluate(() => window.fake.skip(1)); await sleep(500); await vis('visible'); await sleep(900)
        is('and with music from somewhere else the small covers are still there', await page.evaluate(() => [...document.querySelectorAll('.list .row')].filter((r) => +getComputedStyle(r).opacity > 0.05).length), 7)
        await close()
      },
      async () => {
        // Minimized for a while, and another song far down the list plays meanwhile.
        const { page, close } = await open({ context: 'spotify:playlist:p2', settings: { playlist: 'p2' } })
        await must(page, () => document.querySelectorAll('.list .row').length === 500); await page.mouse.move(720, 700); await page.waitForSelector('.queue.small', { timeout: 12000 })
        const vis = (v) => page.evaluate((x) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')) }, v)
        await vis('hidden'); await must(page, () => document.querySelector('.view').hidden, null, 20000)
        await page.evaluate(() => window.fake.start(window.fake.st.uris, 300, window.fake.st.context)); await sleep(800); await vis('visible'); await sleep(900)
        is('back from being minimized, the playing song is in sight', await page.evaluate(() => { const r = document.querySelector('.row.on').getBoundingClientRect(), l = document.querySelector('.list').getBoundingClientRect(); return r.top > l.top && r.bottom < l.bottom }))
        await close()
      },
    ]
    await Promise.all(jobs.map((f) => f()))
  },
  // The lyrics-only screen: getting there and back, and its settings.
  async lyricsScreen() {
    const { page, errors, close } = await open({ position: 33300, settings: { mode: 'foc' } })
    await ready(page)
    await page.keyboard.press('k'); await page.waitForSelector('#lyr .ls .wd.on')
    is('K opens a screen with only the lyrics', await page.evaluate(() => ['.queue', '.clock', '.card', '.ring', '.task'].filter((x) => document.querySelector(x))), [])
    is('the buttons fade when the mouse rests', await until(page, () => document.querySelector('#lyr.idle') && getComputedStyle(document.querySelector('.lybar')).opacity === '0'))
    const seen = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((x) => { for (let e = x; e; e = e.parentElement) if (getComputedStyle(e).opacity === '0') return false; return x.offsetWidth }).map((x) => x.getAttribute('aria-label')), sel)
    is('except back, pause and skip', await seen('#lyr button'), ['Previous', 'Pause', 'Next'])
    const spot = () => page.evaluate(() => [...document.querySelectorAll('.lykeep button')].map((b) => { const r = b.getBoundingClientRect(); return [r.x, r.y, r.width] }))
    const still = await spot()
    await page.mouse.move(400, 300); await page.mouse.move(420, 320)
    is('and come back when it moves', await until(page, () => !document.querySelector('#lyr.idle') && getComputedStyle(document.querySelector('.lybar')).opacity === '1'))
    is('while the three bubbles stay where they were', await spot(), still)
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
    is('timing can be moved here too', await page.locator('.lybody .by').innerText(), '0.1 s earlier')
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
  // Every style, with an ordinary line and with awkward ones: at the last word of
  // each, exactly the words sung so far are lit, whole, inside the window.
  async lyricStyles() {
    const LINES = ['The lamps along the river start to glow', 'Supercalifragilisticexpialidocious', 'I keep on driving through the night until the city lights are nothing but a memory in the mirror and I think of you again', 'Oh', '', '', '', 'Hey',
      '夜の川沿いに灯りがともり始めて君を思い出す', 'אני הולך הביתה עכשיו לבד', 'Dis moi que tu m’aimes !', 'Na-na-na-na-na-na-na-na-na-na-na-na']
    const look = (many) => {
      const box = document.querySelector('.lystage .ls').getBoundingClientRect(), css = getComputedStyle
      const is = (w, id) => w.closest(`.ls-${id}`)
      const now = [...document.querySelectorAll('.lystage .ls .wd.on')].filter((w) => !w.closest('.out') && (!is(w, 'wall') || w.closest('.now'))).slice(-many)
      const seen = (w, j) => {
        let o = 1
        for (let e = w; !e.classList.contains('ls'); e = e.parentElement) o *= +css(e).opacity
        if (is(w, 'neon')) o *= +css(w, '::after').opacity
        if (is(w, 'type')) o *= Math.min(...[...w.children].map((x) => +css(x).opacity))
        // A word is uncovered from one side; the last one may still be on its way.
        if (j < now.length - 1 && is(w, 'sing') && !/^inset\(0[^1-9]*\)$/.test(css(w, '::after').clipPath)) o = 0
        return o > 0.6
      }
      const fits = (w) => { const b = (w.querySelector('span') || w).getBoundingClientRect(); return b.width > 1 && b.left > box.left - 2 && b.right < box.right + 2 && b.top > box.top - 2 && b.bottom < box.bottom + 2 }
      // Wall and Messages scroll: only the word being sung has to be there.
      const whole = document.querySelector('.lystage .ls-wall, .lystage .ls-chat') ? now.slice(-1) : now
      const x = now.slice(0, 2).map((w) => w.getBoundingClientRect().left)
      return [now.map((w) => w.textContent), whole.filter((w) => !fits(w)).map((w) => w.textContent), now.filter((w, j) => !seen(w, j)).map((w) => w.textContent), x.length < 2 ? 0 : Math.sign(x[1] - x[0])]
    }
    const looks = async (styles, width, height, extra) => {
      const { page, errors, close } = await open({ width, height, lines: LINES, paused: true, position: 3100, settings: { mode: 'lyr', video: false, ...extra } })
      await page.waitForSelector('#lyr .ls .wd'); await page.evaluate(() => document.fonts.ready)
      const file = await page.evaluate(() => fetch('https://lrclib.net/api/get?track_name=a&artist_name=b').then((r) => r.json()).then((x) => x.lyricsfile))
      const song = buildSong(wordLines(readLyricsfile(file)))
      const bad = []
      for (const st of styles) {
        await page.keyboard.press('s'); await page.getByRole('button', { name: st.name, exact: true }).click(); await page.keyboard.press('s')
        const parts = st.max ? splitLines(song, st.max) : song
        for (const [n, text] of LINES.entries()) {
          if (!text) continue
          // (The third line is still going when the next one starts.)
          const l = song.findIndex((x) => x.text === text)
          const at = Math.round(Math.min(song[l].words.at(-1).t + 60, (song[l + 1]?.time ?? Infinity) - 500))
          const { i, k } = placeAt(parts, at + st.lead, st.early)
          let want = parts[i].words.slice(0, k).map((w) => w.text)
          if (st.id === 'deep') want = want.slice(-1)
          await page.evaluate((ms) => { window.fake.setPos(ms); window.fake.emit() }, at)
          // Words need a moment to come in. Give them more only when it isn't right yet.
          let got, cut, faint, order
          for (let wait = 300, end = Date.now() + 2500; ; wait = 150) {
            await sleep(wait)
            ;[got, cut, faint, order] = await page.evaluate(look, want.length)
            if (Date.now() > end || (JSON.stringify(got) === JSON.stringify(want) && !cut.length && !faint.length)) break
          }
          if (JSON.stringify(got) !== JSON.stringify(want) || cut.length || faint.length) bad.push([st.id, at, { want, got, cut, faint }])
          if (order && n === 9 && order !== -1) bad.push([st.id, 'Hebrew runs the wrong way'])
        }
      }
      is(`${styles[0].name} to ${styles.at(-1).name}, ${width}×${height}${extra ? ', large text in a wide font' : ''}: all sung words are there, lit and whole`, bad, [])
      is('and no errors', errors, [])
      await close()
    }
    const jobs = [[1440, 900], [700, 900], [1440, 900, { lySize: 150, lyFont: 'Unbounded', lyCase: 'uppercase' }]].flatMap((x) => [0, 5].map((n) => () => looks(STYLES.slice(n, n + 5), ...x)))
    await few(3, jobs)
  },
  // Every choice of colour and size does something in every style.
  async lyricChoices() {
    const { page, errors, close } = await open({ position: 8600, paused: true, settings: { mode: 'lyr', video: false } })
    await page.emulateMedia({ reducedMotion: 'reduce' }) // nothing moves, so any difference is the choice's
    await page.waitForSelector('#lyr .ls .wd.on'); await page.evaluate(() => document.fonts.ready); await page.keyboard.press('s')
    const tab = (name) => page.getByRole('tab', { name }).click()
    const shot = async () => { await sleep(120); return (await page.locator('.lystage').screenshot()).toString('base64') }
    const dead = []
    for (const st of STYLES) {
      await tab('Style'); await page.getByRole('button', { name: st.name, exact: true }).click(); await tab('Colours')
      // Tunnel shows the highlight on its strong words, like the last one of a line.
      await page.evaluate((ms) => { window.fake.setPos(ms); window.fake.emit() }, st.id === 'deep' ? 3300 : 8600); await sleep(300)
      const plain = await shot()
      if (await shot() !== plain) dead.push([st.id, 'is never still'])
      for (const what of ['Words', 'Highlight']) {
        await page.getByRole('button', { name: `${what} colour #ff7ac6` }).click()
        if (await shot() === plain) dead.push([st.id, what])
        await page.getByRole('group', { name: `${what} colour` }).getByRole('button', { name: 'Auto' }).click()
      }
      await tab('Text')
      for (const size of st.full ? ['70'] : ['70', '140']) { await page.getByLabel('Lyrics size').fill(size); if (await shot() === plain) dead.push([st.id, `size ${size}`]) }
      if (st.full) { await page.getByLabel('Lyrics size').fill('150'); if (!(await page.locator('.lybody').innerText()).includes('already fills the screen')) dead.push([st.id, 'no word about its size']) }
      await page.getByLabel('Lyrics size').fill('100')
    }
    is('every colour and size changes something in every style', dead, [])
    is('no errors while choosing', errors, [])
    await close()
  },
  // The keyboard and the mouse on the lyrics screen.
  async lyricKeys() {
    const { page, errors, close } = await open({ position: 33300, latency: 600, settings: { mode: 'lyr', lyStyle: 'wall', video: false } })
    await must(page, () => window.fake.st.listed); await page.waitForSelector('#lyr .lr.now') // (no song list on this screen)
    const click = async (sel, x) => { const b = await page.locator(sel).boundingBox(); await page.mouse.click(b.x + b.width * x, b.y + b.height / 2) }
    const paused = () => page.evaluate(() => window.fake.st.paused)
    const panel = () => page.locator('.lypanel').count()
    is('screen readers get the line being sung', await until(page, () => document.querySelector('#lyr .sr').textContent && document.querySelector('.lr.now').textContent === document.querySelector('#lyr .sr').textContent))
    await page.keyboard.press('s'); await page.getByRole('tab', { name: 'Text' }).click(); await click('.lysize input', 0.7)
    is('the size slider moves', await page.locator('.lysize b').innerText(), (x) => x !== '100%')
    await page.keyboard.press('s')
    is('S still closes the settings after using a slider', await panel(), 0)
    await click('.lybar .prog input', 0.3); await page.keyboard.press(' '); await sleep(700)
    is('the space bar still pauses after using the seek bar', await paused())
    await page.keyboard.press(' '); await sleep(700)
    await page.keyboard.press('s'); await page.getByRole('tab', { name: 'Style' }).click(); await page.getByRole('button', { name: 'Wall', exact: true }).click()
    await page.keyboard.press(' '); await sleep(700)
    is('and after clicking a button', await paused())
    await page.keyboard.press(' '); await sleep(700)
    await page.keyboard.press('Tab')
    is('Tab moves on to the next style', await page.evaluate(() => document.activeElement.matches('.lytile:focus-visible')))
    await page.keyboard.press('ArrowRight'); await sleep(300)
    is('the arrow keys leave the song alone there', await page.evaluate(() => window.fake.st.i), 0)
    await page.keyboard.press(' '); await sleep(300)
    is('and the space bar picks it', [await paused(), await page.evaluate(() => Boolean(document.querySelector('.lystage .ls-chat')))], [false, true])
    await page.getByRole('button', { name: 'Wall', exact: true }).click(); await page.keyboard.press('Escape')
    is('Esc closes the settings', await panel(), 0)
    // The mouse rests on a line until the buttons fade; a click then only wakes them.
    await sleep(900) // (until the wall has scrolled into place)
    const row = await page.locator('.lr.now + .lr').boundingBox()
    await page.mouse.move(row.x + 60, row.y + row.height / 2)
    await must(page, () => document.querySelector('#lyr.idle'))
    const jumps = () => page.evaluate(() => window.fake.sdk.filter((x) => x === 'seek').length)
    const before = await jumps()
    await page.mouse.down(); await page.mouse.up(); await sleep(300)
    is('a click that wakes the buttons does not move the song', [await jumps() - before, await page.locator('#lyr.idle').count()], [0, 0])
    await page.mouse.down(); await page.mouse.up(); await sleep(300)
    is('the next click does', await jumps() - before, 1)
    // Space, right after a click on a button and held a little too long: it only pauses.
    const saved = () => page.evaluate(() => [...window.fake.st.saved].sort().join())
    await page.getByRole('button', { name: 'Like' }).click(); await sleep(900) // (saving takes a moment)
    const was = await saved()
    await page.keyboard.down(' '); await page.keyboard.down(' '); await page.keyboard.down(' '); await page.keyboard.up(' '); await sleep(900)
    is('holding the space bar only pauses', [await paused(), await saved() === was], [true, true])
    await page.keyboard.press(' '); await sleep(700)
    // A button reached with Tab is let go when it fades.
    await page.keyboard.press('Tab'); await must(page, () => document.querySelector('#lyr.idle')); await page.keyboard.press(' '); await sleep(700)
    is('once the buttons have faded the space bar pauses again', [await paused(), await panel()], [true, 0])
    await page.keyboard.press(' '); await sleep(700)
    // A finger wakes the buttons without pressing the one that was under it.
    const cdp = await page.context().newCDPSession(page)
    const tap = async (sel) => { const b = await page.locator(sel).boundingBox(); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] }); await sleep(60); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(700) }
    for (const sel of ['.lybar .like', '.lybar .prog input', '.lytop .x']) {
      await must(page, () => document.querySelector('#lyr.idle'))
      const n = await jumps(); await tap(sel)
      is(`a tap on the hidden ${sel} only wakes the buttons`, [await paused(), await jumps() - n, await page.locator('#lyr:not(.idle)').count()], [false, 0, 1])
    }
    // The three bubbles that stay work at the first tap.
    await must(page, () => document.querySelector('#lyr.idle')); await tap('.lykeep .pp')
    is('a tap on the pause bubble pauses at once', await paused())
    await tap('.lykeep .pp'); await must(page, () => document.querySelector('#lyr.idle')); await tap('.lykeep button:last-child')
    is('and one on the skip bubble skips', [await paused(), await page.evaluate(() => window.fake.st.i)], [false, 1])
    await must(page, () => document.querySelector('#lyr.idle')); await tap('.lykeep button:first-child'); await sleep(700)
    is('and one on the back bubble goes back', await page.evaluate(() => window.fake.st.i), 0)
    // The title of the next song stays put while its lyrics come in.
    await page.keyboard.press('s'); await page.getByRole('button', { name: 'Edit', exact: true }).click(); await page.keyboard.press('s')
    await page.evaluate(() => { window.fake.sdk.length = 0; const seen = new Set(); window.titles = seen; const t = setInterval(() => { const e = document.querySelector('.intro'); if (e?.innerText.includes('Night Swim')) seen.add(e); if (document.querySelector('.ls-edit .wd.on') && seen.size) clearInterval(t) }, 8) })
    await page.keyboard.press('ArrowRight'); await must(page, () => window.titles.size && document.querySelector('.ls-edit .wd.on'))
    is('a new song shows its title once', await page.evaluate(() => window.titles.size), 1)
    await page.mouse.move(300, 300); await page.getByRole('button', { name: 'Full screen' }).click()
    const full = () => page.evaluate(() => Boolean(document.fullscreenElement))
    is('the button makes it full screen', await until(page, () => document.fullscreenElement))
    await page.keyboard.press('k'); await until(page, () => !document.fullscreenElement && document.querySelector('#aes'))
    is('leaving the lyrics leaves full screen', [await full(), await page.locator('#aes').count()], [false, 1])
    is('no errors with keys and mouse', errors, [])
    await close()
  },
  // Windows of awkward sizes.
  async layout() {
    const small = await open({ width: 800, height: 560, position: 33300, settings: { mode: 'lyr', lyStyle: 'neon', video: false } })
    await small.page.waitForSelector('#lyr .ls .wd'); await small.page.keyboard.press('s'); await sleep(400)
    const top = []
    for (const name of ['Text', 'Style', 'Colours', 'Style', 'Timing']) { await small.page.getByRole('tab', { name }).click(); await sleep(80); if (name !== 'Style') top.push(await small.page.evaluate(() => document.querySelector('.lybody').scrollTop)) }
    is('settings tabs open at their first setting', top, [0, 0, 0])
    await small.page.keyboard.press('Escape'); await small.page.setViewportSize({ width: 390, height: 800 }); await sleep(300)
    is('the seek bar can be used in a phone-size window', await small.page.evaluate(() => document.querySelector('.lybar .prog input').offsetWidth), (x) => x > 150)
    await small.close()
    const { page, close } = await open({ sdkDown: true, width: 1000, settings: { video: false } })
    await page.waitForSelector('.conn'); await page.evaluate(() => document.fonts.ready)
    const over = []
    for (const width of [780, 900, 1000, 1100, 1200, 1300, 1440]) {
      await page.setViewportSize({ width, height: 800 }); await sleep(150)
      const gap = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.tools > *')].map((x) => x.getBoundingClientRect().left)) - document.querySelector('.clock b').getBoundingClientRect().right)
      if (gap < 0) over.push([width, Math.round(gap)])
    }
    is('the buttons never cover the clock', over, [])
    const calm = await open({ width: 800, height: 560, settings: { video: false } })
    await ready(calm.page); await calm.page.evaluate(() => document.fonts.ready); await must(calm.page, () => !document.querySelector('.conn'))
    is('and stay on one row in the smallest window', await calm.page.evaluate(() => document.querySelector('.tools').offsetHeight), (x) => x < 60)
    await calm.close()
    // Lines in two directions, as in plain text: the English part from left to right, the Hebrew one from right to left.
    const two = await open({ lines: ['אני אומר I love you baby היום', 'Oh yes שלום לכם yes'], paused: true, position: 3800, settings: { mode: 'lyr', video: false } })
    await two.page.waitForSelector('#lyr .ls .wd')
    const mixed = []
    const order = (sel, pairs) => two.page.evaluate(([sel, pairs]) => {
      const at = new Map([...document.querySelectorAll(sel)].map((w) => [w.textContent.trim(), w.getBoundingClientRect()]))
      return pairs.filter(([a, b]) => { const x = at.get(a), y = at.get(b); return !x || !y || (Math.abs(x.bottom - y.bottom) < x.height * 0.6 && x.left > y.left) }).map((p) => p.join(' '))
    }, [sel, pairs])
    // [left one, right one]
    const A = [['אומר', 'אני'], ['I', 'love'], ['love', 'you'], ['you', 'baby']], B = [['Oh', 'yes'], ['לכם', 'שלום']]
    for (const id of ['edit', 'poster', 'sing', 'chat', 'type', 'neon']) {
      const st = STYLES.find((x) => x.id === id)
      await two.page.keyboard.press('s'); await two.page.getByRole('button', { name: st.name, exact: true }).click(); await two.page.keyboard.press('s')
      for (const [ms, pairs] of [[2950, A], [5200, B]]) {
        await two.page.evaluate((x) => { window.fake.setPos(x); window.fake.emit() }, ms); await sleep(500)
        const bad = await order(id === 'chat' ? '.lystage .bub:last-child .wd' : id === 'type' ? `.lystage .page .lr:nth-child(${ms > 4000 ? 2 : 1}) .wd` : '.lystage .line:not(.out) .wd', pairs)
        if (bad.length) mixed.push([id, ms, bad])
      }
    }
    await two.page.keyboard.press('k'); await two.page.waitForSelector('.sung'); await two.page.evaluate(() => { window.fake.setPos(2950); window.fake.emit() }); await sleep(600)
    const aes = await order('.sung .w', A)
    if (aes.length) mixed.push(['aesthetic', aes])
    is('Hebrew and English in one line both read the right way', mixed, [])
    await two.close()
    await close()
  },
  // Words light up when they're sung, in a style that waits for the first word
  // and in one that shows the line early.
  async lyricTiming() {
    await Promise.all(['edit', 'sing'].map(async (id) => {
      const { page, close } = await open({ position: 500, settings: { mode: 'lyr', lyStyle: id, video: false } })
      await page.waitForSelector('.ls .wd')
      const off = await litOff(page, 9000, styleOf(id).lead)
      is(`${id}: ${off.length} words lit on time (middle ${off[off.length >> 1]} ms, worst ${off.at(-1)} ms)`, off, (x) => x.length > 15 && x[0] > -60 && x[x.length >> 1] < 60 && x.at(-1) < 200)
      await page.keyboard.press(' '); await sleep(300)
      // (not those of the line before, which is taken away once it has faded)
      const count = () => page.evaluate(() => document.querySelectorAll('.ls .line:not(.out) .wd.on').length)
      const a = await count(); await sleep(900)
      is(`${id}: words wait while the music is paused`, await count(), a)
      await close()
    }))
  },
  // A song that only has a time for each line: its words still come one after the
  // other, spread over the time the line is sung. Never the whole line at once.
  async lyricLineTimes() {
    await few(3, STYLES.map((st) => async () => {
      const { page, errors, close } = await open({ position: 2500, words: false, settings: { mode: 'lyr', lyStyle: st.id, video: false } })
      await page.waitForSelector('.ls .wd', { state: 'attached' })
      // When each word of each line lights up.
      const seen = await page.evaluate(async (id) => {
        const out = new Map(), end = performance.now() + 7200
        const now = { chat: '.bub:last-child', type: '.lr:has(.cursor)', wall: '.lr.now', deep: '.grp:last-child' }[id] || (id === 'stars' ? '.sky:not(.out)' : '.line:not(.out)')
        while (performance.now() < end) {
          const all = [...document.querySelectorAll(`.ls ${now} .wd`)], on = all.filter((w) => w.classList.contains('on')).length
          const text = all.map((w) => w.textContent.replace(/\W/g, '')).join(''), o = out.get(text) || {}
          o.on ||= []
          while (o.on.length < on) o.on.push(window.fake.position())
          o.all = o.on.length === all.length
          out.set(text, o)
          await new Promise((r) => setTimeout(r, 8))
        }
        return [...out.values()].filter((o) => o.all && o.on.length > 1).slice(1).map((o) => o.on) // (not the one it started in)
      }, st.id)
      // Those of one picture: how long it takes from the first to the last, and how many come at the same moment.
      const took = seen.map((on) => [on.length, Math.round(on.at(-1) - on[0]), on.filter((t, k) => k && t - on[k - 1] < 60).length])
      is(`${st.name}: without word times the words still come one by one (${took.map(([n, ms]) => `${n} in ${ms} ms`).join(', ')})`, took, (x) => x.length >= 1 && x.every(([n, ms, same]) => ms > (n - 1) * 110 && ms < 2900 && !same))
      if (errors.length) is(`${st.name}: no errors`, errors, [])
      await close()
    }))
  },
  // Every timing setting is back at zero when the app starts.
  async timingStartsAtZero() {
    const { page, errors, close } = await open({ position: 4500, settings: { mode: 'lyr', lyricsDelay: 0.6, videoOffset: -2, lySize: 80, video: false } })
    await page.waitForSelector('#lyr .ls .wd.on')
    const kept = () => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('player-settings')); return [s.lyricsDelay, s.videoOffset, s.lySize, localStorage.getItem('lyrics-nudge')] })
    const shown = async () => { await page.keyboard.press('s'); await page.getByRole('tab', { name: 'Timing' }).click(); return page.locator('.lybody .step b').allInnerTexts() }
    is('timing kept by an older version is set back to zero', await shown(), ['On time', '0s'])
    await page.getByRole('button', { name: 'Later', exact: true }).click(); await page.getByLabel('Lyrics later').click(); await sleep(200)
    is('it can be changed', await page.locator('.lybody .step b').allInnerTexts(), ['0.1 s later', '+0.1s'])
    is('but isn’t saved, and the rest is', await kept(), [null, null, 80, null])
    await page.evaluate(() => localStorage.setItem('lyrics-nudge', '{"spotify:track:t0":400}'))
    await page.reload(); await page.waitForSelector('#lyr .ls .wd.on')
    is('the next time the app starts it is zero again', [await shown(), await kept()], [['On time', '0s'], [null, null, 80, null]])
    is('no errors with timing', errors, [])
    await close()
  },
  // The lyrics follow the sound, not the player's state, which is up to a quarter
  // of a second behind it and counts on when the sound gets stuck.
  async lyricsFollowSound() {
    const onTime = (x) => x.length > 5 && x[0] > -60 && x[x.length >> 1] < 50 && x.at(-1) < 150
    const start = async (o) => { const w = await open({ position: 19000, settings: { mode: 'lyr', lyStyle: 'edit', video: false }, ...o }); await w.page.waitForSelector('.ls .wd'); await sleep(600); return w } // (by then the sound has reported in)
    await Promise.all([
      async () => {
        const { page, errors, close } = await start({ behind: 250 })
        is('words follow the sound, not the state that is a quarter second behind', await litOff(page, 5000, EDIT), onTime)
        await page.evaluate(() => { window.stuck = window.fake.hang(2500) }); await sleep(1100)
        const lit = () => page.evaluate(() => document.querySelector('.ls').innerText + document.querySelectorAll('.ls .wd.on').length)
        const was = await lit(); await sleep(1300)
        is('they wait while the sound is stuck', await lit(), was)
        await page.evaluate(() => window.stuck); await sleep(900)
        is('and are on time again after that', await litOff(page, 5000, EDIT), onTime)
        // Two jumps in a row from another device, the first never heard.
        await page.evaluate(() => { const f = window.fake; f.st.stuck = Date.now(); f.setPos(120000); f.emit() }); await sleep(600)
        await page.evaluate(() => { const f = window.fake; f.setPos(60000); f.st.stuck = 0; f.emit() }); await sleep(600)
        is('and after two jumps, one right after the other', await litOff(page, 4000, EDIT), onTime)
        is('no errors while following the sound', errors, [])
        await close()
      },
      async () => {
        const { page, close } = await start({ behind: 250 })
        await page.evaluate(() => { window.fake.setPos(90000); window.fake.emit() }); await sleep(700)
        is('on time after a jump made on another device', await litOff(page, 5000, EDIT), onTime)
        await page.keyboard.press(' '); await sleep(700); await page.keyboard.press(' '); await sleep(500)
        is('and after a pause', await litOff(page, 5000, EDIT), onTime)
        await close()
      },
      // A player that doesn't send those messages: its state has to do.
      async () => {
        const { page, close } = await start({ progress: false, behind: 100 })
        await sleep(900) // (the first time it waits a second for them)
        is('without its messages the state is followed', await litOff(page, 5000, EDIT), (x) => x.length > 5 && x[0] > -60 && x.at(-1) < 150)
        await close()
      },
      // A song that takes a while to load says that it plays all that time.
      async () => {
        const { page, close } = await start({ load: 900, behind: 200 })
        await page.evaluate(() => { window.first = null; const n = document.querySelector('.ls'); const id = setInterval(() => { if (document.querySelector('.ls .wd.on') && window.fake.cur().endsWith('t1')) { window.first = [window.fake.st.loading, window.fake.position()]; clearInterval(id) } }, 8) })
        await page.keyboard.press('ArrowRight'); await must(page, () => window.first)
        is('lyrics wait for a song that is still loading', await page.evaluate(() => window.first), ([loading, at]) => !loading && Math.abs(at - (1000 - EDIT)) < 90)
        is('and are on time after that', await litOff(page, 5000, EDIT), onTime)
        await close()
      },
      // Moved to a phone, and nobody tells the in-app player.
      async () => {
        const { page, close } = await start({})
        await page.evaluate(() => { const f = window.fake, was = f.Player.prototype.state; f.Player.prototype.state = function () { const r = f.st.remote; f.st.remote = null; const s = was.call(this); f.st.remote = r; return s }; f.st.remote = { id: 'phone', name: 'Phone', type: 'Smartphone' } })
        await sleep(11000)
        is('lyrics go on when the music moves to another device', await litOff(page, 5000, EDIT), onTime)
        await close()
      },
      // Playing on another device: Spotify's answer is as old as the way back takes.
      async () => {
        const { page, close } = await start({ remote: { id: 'phone', name: 'Phone', type: 'Smartphone' }, settings: { mode: 'lyr', lyStyle: 'edit', video: false, output: 'spotify' }, latency: 40 })
        await sleep(1500)
        is('on another device too', await litOff(page, 5000, EDIT), onTime)
        // An answer that was on its way when you moved to another place in the song.
        await page.evaluate(() => {
          const f = window.fake, real = window.fetch; let once = true
          window.fetch = async (...a) => { const r = await real(...a); if (once && String(a[0]).includes('/me/player?')) { once = false; window.asked = true; await new Promise((x) => setTimeout(x, 1500)) } return r }
          window.back = 0
          window.watch = () => { let top = 0; const id = setInterval(() => { const v = +document.querySelector('.prog input').value; if (v < top - 2) window.back++; top = Math.max(top, v) }, 20); setTimeout(() => clearInterval(id), 4000) }
        })
        await must(page, () => window.asked)
        await page.mouse.move(500, 500); await page.evaluate(() => { const i = document.querySelector('.prog input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, i.max * 0.6); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })) })
        await sleep(200); await page.evaluate(() => window.watch()); await sleep(4200)
        is('an old answer does not undo a seek', await page.evaluate(() => window.back), 0)
        // The next song starts by itself: its lyrics were fetched before, and start on time.
        await page.evaluate(() => { window.fake.setPos(window.fake.track(0).duration_ms - 11000) }); await sleep(8500 + 2200)
        await sleep(1500)
        is('the next song is on time on another device', await litOff(page, 5000, EDIT), onTime)
        await close()
      },
    ].map((f) => f()))
  },
  // What some words set off in Messages, the light in Neon, the hits in Tunnel.
  async lyricEffects() {
    const song = (...lines) => buildSong(lines.map((text, i) => ({ time: i * 3000, text })))
    const ids = (...lines) => effectsFor(song(...lines)).map((e) => e && `${e.id} ${e.at}`)
    is('words set off the effect they stand for', ids('I got money on my mind', 'The table and the chair', 'She was burnin’ up', 'Call me in the morning', 'Ice, ice'), ['money 2', null, 'fire 2', 'phone 0', 'cold 0'])
    is('but not words that only look like them', ids('He leaves at eight', 'She is a starter', 'In a minor key', 'He’ll be there', 'She was here'), Array(5).fill(null))
    is('the rest of the line counts too', ids('You broke my heart', 'My heart is yours', 'You drive me crazy', 'I drive all day').map((x) => x.split(' ')[0]), ['broken', 'love', 'crazy', 'car'])
    const spanish = ['Que te quiero ver una vez', 'Lo que sea por la calle', 'Yo no se si te quiero', 'Me gusta el dinero']
    is('everyday words of other languages are left alone', [effectsFor(song(...spanish)).map((e) => e?.id || null), effectsFor(song('J’ai été dans la rue', 'Sous le pont', 'C’est pas grave pour toi', 'L’été est là')).map((e) => e?.id || null), strengths(song('Ich seh die Leute und die Welt'), 'de')[0]], [[null, null, 'love', 'money'], [null, null, null, 'sun'], [0, 0, 0, 0, 0, 0, 2]])
    const french = ['Je veux de l’argent pour toi et moi', 'Tu es dans mon cœur', 'Il pleut sur la ville', 'On va danser']
    is('it knows them in the song’s own language', [languageOf(song(...french)), ids(...french).map((x) => x?.split(' ')[0])], ['fr', ['money', 'love', 'rain', 'dance']])
    const many = (...lines) => effectsFor(song(...lines)).map((e) => (e?.big ? 2 : e?.shows ? 1 : 0))
    is('reactions are 12 seconds apart, things that drift by 30', many('money', 'fire', 'party', 'love', 'rain', 'stars', 'home', 'fire', 'dance', 'home', 'party'), [2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 2])
    is('money goes before the words around it', many('Fire tonight', 'the moon', 'I got money', 'party', 'home'), [0, 0, 2, 0, 0])
    const power = strengths(buildSong([{ time: 0, text: 'I will never go back home' }, { time: 9000, text: 'and that is what I said' }, { time: 12000, text: '' }, { time: 22000, text: 'so here we (never) are' }]))
    is('Tunnel knows strong words and ends of verses', power, [[0, 0, 1, 0, 0, 0], [0, 0, 0, 0, 0, 2], [], [0, 0, 0, 0, 2]])
    // A song full of strong words: only some of them hit, never two close together.
    const loud = buildSong(Array.from({ length: 40 }, (_, k) => ({ time: k * 3000, text: ['Love is a fire burning forever', 'Oh yeah yeah', 'I will never cry alone', 'Dream of heaven tonight'][k % 4] })))
    const hits = strengths(loud).flatMap((l, i) => l.flatMap((x, k) => (x ? [[loud[i].words[k].t, loud[i].words[k].text]] : [])))
    is('but not too many of them', [hits.length, Math.min(...hits.slice(1).map((h, n) => h[0] - hits[n][0]))], ([n, gap]) => n >= 6 && n <= 24 && gap >= 5000)
    // The same plain words, once sung evenly and once with a small breath after "table".
    const sung = (breath) => buildSong(Array.from({ length: 12 }, (_, i) => ({ time: i * 4000, end: i * 4000 + 2900 + breath * (i === 6), at: [0, 400, 850, 1200, 1700, 2150, 2550].map((t, k) => t + (i === 6 && k > 1 ? breath : 0)), text: 'put table round and green lamps there' })))
    const table = (breath) => strengths(sung(breath))[6][1]
    is('a word hits right before a small pause that is long for the song', [table(0), table(450)], [0, 1])
    is('and never a yeah', hits.filter((h) => /^(oh|yeah)$/i.test(h[1])), [])
    const against = (...lines) => { const x = song(...lines); return opposites(x, languageOf(x)).map(({ a, b }) => [a, b].map(({ i, k }) => bare(x[i].words[k].text)).join(' ')) }
    is('opposites that answer each other are found', [
      against('It felt so wrong and then so right'), against('You were hot, then you were cold'), against('I waited all day', 'I waited all night'), against('Up and down the stairs'),
      against('I am tired but I am happy'), against('The lamp is not broken, just sleeping'),
    ], [['wrong right'], ['hot cold'], ['day night'], ['up down'], ['tired happy'], ['broken sleeping']])
    is('in the other languages too', [
      against('Yo te quiero en la calle', 'De día y de noche', 'pero no me ves'), against('Je suis dans la rue', 'le jour et la nuit', 'avec toi'), against('Você não me vê', 'de dia e de noite', 'na minha rua'),
      against('Non lo so perché', 'di giorno e di notte', 'sei con me'), against('Ich bin auf der Straße', 'bei Tag und bei Nacht', 'und du bist nicht da'),
    ], [['dia noche'], ['jour nuit'], ['dia noite'], ['giorno notte'], ['tag nacht']])
    is('but not words that only happen to be near each other', [
      against('You were wrong and I need you right now'), against('Come on, the table is where I go'), against('Nothing but a table'), against('The day we met', 'the chairs were blue', 'and the lamp was green', 'and so was the night'),
    ], [[], [], [], []])
    is('nor words that only look like one', [
      against('I’ll stay healthy and strong'), against('Oh baby, not tonight'), against('I’m not sure, but yeah'), against('You’re wrong, I’m right here'), against('She fell asleep beside a rose'),
      against('Je suis dans la rue', 'et je ne veux pas mourir', 'avec toi'), against('Come and stay with me (go away)'),
    ], Array(7).fill([]))
    is('small words stuck to them don’t matter', [against('I’m right and you’re wrong'), against('Je suis dans la rue', 'l’amour et la haine', 'avec toi')], [['right wrong'], ['lamour haine']])
    const list = song('Hot and cold, yes and no, in and out, up and down', 'The table and the chair')
    is('a list of them doesn’t hit all the time', strengths(list, 'en', opposites(list))[0].filter(Boolean).length, 4)
    const pair = song('It felt so wrong and then so right', 'The table and the chair', 'It felt so wrong and then so right', 'The lamp', 'The door', 'It felt so wrong and then so right')
    is('the same two not again right away', opposites(pair).map(({ a, b }) => [a.i, a.k, b.i, b.k]), [[0, 3, 0, 7], [5, 3, 5, 7]])
    const calm = song('It felt so wrong and then so right', 'And I will never go home')
    is('both hit, and the next strong word waits', [strengths(calm, 'en', opposites(calm)), strengths(calm)], ([a, b]) => a[0].join('') === '00010001' && !a[1].includes(1) && b[0].join('') !== '00010001')
    is('the two have colours that are clearly different', Array.from({ length: 24 }, (_, k) => k * 15).flatMap((h) => [0, 20, 90, 180].flatMap((d) => [null, 'colour', 'black'].flatMap((lyBg) => [null, '#ffd23f', '#5b9bff'].map((lyKey) => [h, d, lyBg, lyKey])))).filter(([h, d, lyBg, lyKey]) => {
      const l = lookFor(STYLES.find((x) => x.id === 'deep'), { lyBg, lyKey }, { colors: [{ h: h + d, s: 0.6, l: 0.5 }, { h, s: 0.6, l: 0.5 }] })
      const [a, b] = [l.key, l.versus].map((c) => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255] })
      return Math.hypot(...a.map((x, k) => x - b[k])) < 80 || contrast(l.versus, l.colour || '#1b1c22') < 3
    }), [])
    is('Constellation has a nearly black sky', luminance(lookFor(STYLES.find((x) => x.id === 'stars'), {}, null).colour), (x) => x < 0.002)

    const lines = ['I got money on my mind', 'The table and the chair', 'Nothing on the wall', 'We walk along', '', 'Under the lamp']
    const go = (page, ms) => page.evaluate((x) => { window.fake.setPos(x); window.fake.emit() }, ms)
    const chat = async () => {
      const { page, errors, close } = await open({ lines, paused: true, position: 1150, settings: { mode: 'lyr', lyStyle: 'chat', video: false } })
      await page.waitForSelector('#lyr .bub')
      await page.evaluate(() => document.fonts.ready) // (a font that comes in later changes the bubble's width)
      const n = () => page.evaluate(() => [document.querySelectorAll('.lystage .stick').length, document.querySelectorAll('.lystage .bits i').length])
      is('Messages: nothing happens before the word', await n(), [0, 0])
      // A message arrives whole and keeps its size while its words light up.
      const box = () => page.evaluate(() => { const b = [...document.querySelectorAll('.lystage .bub')].at(-1); return [b.textContent, b.offsetWidth, b.querySelectorAll('.wd.on').length] })
      const before = await box()
      await go(page, 1900); await sleep(200)
      const after = await box()
      is('a message is there whole and its words light up', [before[0], before[1] === after[1], after[2] > before[2]], ['I got money on my mind', true, true])
      await go(page, 3000)
      is('dollars fall when money is sung', await until(page, () => document.querySelector('.lystage .stick')?.textContent === '🤑' && document.querySelectorAll('.lystage .bits i').length > 5))
      is('all over the screen', await page.evaluate(() => { const x = [...document.querySelectorAll('.lystage .bits i')].map((e) => e.getBoundingClientRect().left / innerWidth); return Math.max(...x) - Math.min(...x) }), (x) => x > 0.8)
      is('until the last one is down', await until(page, () => [...document.querySelectorAll('.lystage .bits i')].every((e) => getComputedStyle(e).opacity === '0')))
      is('words without a colour of their own leave the text as it was', await page.evaluate(() => [...document.querySelectorAll('.lystage .bub')].filter((b) => {
        b.className = b.className.replace(/ t-\w+/, ''); const was = getComputedStyle(b).color
        b.classList.add('t-home'); return getComputedStyle(b).color !== was
      }).length), 0)
      is('no errors in Messages', errors, [])
      await close()
    }
    const neon = async () => {
      const { page, errors, close } = await open({ position: 4000, settings: { mode: 'lyr', lyStyle: 'neon', video: false } })
      await page.waitForSelector('#lyr .edge canvas')
      const at = () => page.evaluate(() => [...document.querySelectorAll('.lystage .edge canvas')].map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top)] }).join(' '))
      const a = await at(); await sleep(300)
      is('Neon: the light moves around the screen', await at(), (x) => x !== a)
      // Its strips reach from corner to corner at every moment, and each goes on where the one before it stops.
      const ring = await page.evaluate(async () => {
        let gaps = 0, breaks = 0
        const w = innerWidth, h = innerHeight, way = 2 * (w + h)
        for (let k = 0; k < 40; k++) {
          const [t, r, b, l] = [...document.querySelectorAll('.lystage .edge canvas')].map((e) => e.getBoundingClientRect())
          if (t.left > 0 || t.right < w || r.top > 0 || r.bottom < h || b.left > 0 || b.right < w || l.top > 0 || l.bottom < h) gaps++
          const ends = [[w - t.left, -r.top], [h - r.top, b.right - w], [b.right, l.bottom - h], [l.bottom, -t.left]]
          if (ends.some(([x, y]) => { const d = Math.abs(x - y) % way; return Math.min(d, way - d) > 2 })) breaks++
          await new Promise((f) => setTimeout(f, 100))
        }
        return [gaps, breaks]
      })
      is('it goes all the way around, without a gap or a break', ring, [0, 0])
      is('its colours come from the song, and no spot stands out', await page.evaluate(() => {
        const l = document.querySelector('.lystage .ls'), cv = document.querySelector('.lystage .edge canvas'), cx = cv.getContext('2d')
        const at = (x) => [...cx.getImageData(cv.width * x, 14, 1, 1).data].slice(0, 3)
        const want = (v) => { const n = parseInt(l.style.getPropertyValue(v).slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255] }
        const far = (a, b) => Math.max(...a.map((x, k) => Math.abs(x - b[k])))
        const row = [...cx.getImageData(0, 3, cv.width, 1).data].filter((_, k) => k % 4 === 3)
        return [far(at(0.5), want('--k')) < 40, far(at(0.25), want('--a')) < 40, Math.min(...row) > Math.max(...row) * 0.35]
      }), [true, true, true])
      await page.keyboard.press(' '); await must(page, () => document.querySelector('.lystage .edge.still')); await sleep(1000)
      const b = await at(); await sleep(400)
      is('it waits while the music is paused', await at(), b)
      is('no errors in Neon', errors, [])
      await close()
    }
    const deep = async () => {
      const { page, errors, close } = await open({ lines, paused: true, position: 3000, settings: { mode: 'lyr', lyStyle: 'deep', video: false } })
      const size = async (ms) => { await go(page, ms); await sleep(500); return page.evaluate(() => { const w = document.querySelector('.lystage .grp:last-child'), on = [...w.querySelectorAll('.wd.on')].at(-1); return [on.textContent, w.className, Math.round(parseFloat(getComputedStyle(w).fontSize)), getComputedStyle(w).color] }) }
      await page.waitForSelector('#lyr .wd')
      const plain = await size(4300), verse = await size(12810)
      is('Tunnel: the last word of a verse is far bigger, in the highlight colour', [plain, verse], ([a, b]) => a[0] === 'table' && a[1] === 'grp' && b[0] === 'along' && b[1] === 'grp hit h2' && b[2] > a[2] * 1.7 && a[3] !== b[3])
      // Nothing jumps around: the words being sung are always in the middle.
      const mid = []
      for (let ms = 600; ms < 13000; ms += 900) { await go(page, ms); await sleep(60); mid.push(await page.evaluate(() => { const b = document.querySelector('.lystage .grp:last-child')?.style.transform; return !b || b.includes('* 0),calc(var(--u) * 0),') || b.replace(/\s/g, '').includes('*0.0),calc(var(--u)*0.0)') })) }
      is('the words being sung stay in the middle', mid.filter((x) => !x), [])
      is('no errors in Tunnel', errors, [])
      await close()
    }
    const versus = async () => {
      const { page, errors, close } = await open({ lines: ['It felt so wrong and then so right', 'The table and the chair', 'Nothing on the wall'], paused: true, position: 900, width: 1440, height: 900, settings: { mode: 'lyr', lyStyle: 'deep', lySize: 150, video: false } })
      await page.waitForSelector('#lyr .wd')
      const see = async (ms) => {
        await go(page, ms); await sleep(900)
        return page.evaluate(() => {
          const l = document.querySelector('.lystage .ls').style, rgb = (v) => { const n = parseInt(l.getPropertyValue(v).slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})` }
          const of = (c) => { const p = document.querySelector(`.lystage .${c}`); if (!p) return null; const s = getComputedStyle(p), b = p.getBoundingClientRect(); return { text: p.textContent, seen: +s.opacity, size: parseFloat(s.fontSize), own: s.color === rgb(c === 'v0' ? '--v' : '--k'), color: s.color, top: b.top, bottom: b.bottom, mid: (b.top + b.bottom) / 2 / innerHeight } }
          return { a: of('v0'), b: of('v1'), now: document.querySelector('.lystage .grp:last-child').textContent.replace(/\u00a0/g, ' ') }
        })
      }
      const first = await see(1810), wait = await see(2410), both = await see(2910), after = await see(4210)
      is('Tunnel: the first of two opposites hits by itself, in the other colour', [first.a, first.b], ([a, b]) => a?.text === 'wrong' && a.seen === 1 && a.own && !b)
      is('it waits, dimmed, while the words between are sung', wait, ({ a, b, now }) => now === 'and then so' && a.seen > 0.35 && a.seen < 0.5 && a.mid < 0.45 && !b)
      is('the second one hits, and the first lights up right above it', both, ({ a, b }) => b?.text === 'right' && b.seen === 1 && b.own && a.seen > 0.9 && a.color !== b.color && a.size === b.size && a.mid < b.mid && b.top - a.bottom < a.size * 0.3 && b.mid < 0.62)
      is('then they sink away together', after, ({ a, b, now }) => now.startsWith('The') && a.seen === b.seen && a.seen < 0.5 && a.mid < b.mid && b.mid < 0.45 && a.top > 0)
      is('no errors with opposites', errors, [])
      await close()
    }
    const gone = async () => {
      const { page, errors, close } = await open({ position: 8600, settings: { mode: 'lyr', lyStyle: 'wheel', video: false } })
      await page.waitForSelector('#lyr .ls-edit .wd.on'); await page.keyboard.press('s')
      is('a style that was removed becomes Edit', await page.evaluate(() => [...document.querySelectorAll('.lytile.on b')].map((x) => x.textContent)), ['Edit'])
      is('and nothing breaks', errors, [])
      await close()
    }
    await few(2, [chat, neon, deep, versus, gone])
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
  // The sound's own clock (src/clock.js), with a made-up time.
  async clock() {
    let t = 0
    const run = (c, from, ms, late = () => 0) => { const out = []; for (let k = 0; k < ms; k += 10) { t += 10; const d = late(k); if (k % 250 === d) c.heard(from + k - d); out.push((c.now() ?? NaN) - (from + k)) } return out }
    const worst = (a) => Math.round(Math.max(...a.map(Math.abs)))
    const c = soundClock(() => t)
    is('clock: knows nothing before the first message', c.now(), null)
    c.jump(0); run(c, 0, 1000)
    is('clock: right after a second', worst(run(c, 1000, 3000)), 0)
    is('clock: messages that are held up change nothing', worst(run(c, 4000, 3000, (k) => (k % 500 < 250 ? 0 : 120))), 0)
    c.jump(60000)
    is('clock: waits at a new place until it is heard', (t += 300, c.now()), 60000)
    c.heard(7000)
    is('clock: a message from before that is ignored', c.now(), 60000)
    run(c, 60000, 800)
    is('clock: right again there', worst(run(c, 60800, 2000)), 0)
    t += 200 // the sound was gone for a moment
    is('clock: a short stutter is made up for within a second', worst(run(c, 62800, 3000).slice(100)), 0)
    is('clock: stays put when the sound is stuck', (t += 3000, c.now() - 65800), (x) => x < 950)
    is('clock: and doesn’t run on however long that takes', (t += 20000, c.now() - 65800), (x) => x < 950)
    run(c, 66000, 1000)
    is('clock: right again when it comes back', worst(run(c, 67000, 2000)), 0)
    c.jump(120000); t += 600
    is('clock: moved again before it was heard: right within a second', worst(run(c, 60000, 3000).slice(100)), 0)
    c.jump(0, true, true)
    is('clock: the end of the song before says nothing about this one', (run(c, 63000, 1500), c.now()), 0)
    run(c, 0, 600)
    is('clock: which is right as soon as it starts', worst(run(c, 600, 2000)), 0)
    is('clock: started again without telling: right at once', worst(run(c, 0, 2000).slice(10)), 0)
    c.heard(2000); t += 260; c.heard(2000); t += 200
    is('clock: messages with the same place mean the sound stands still', c.now(), 2000)
    const mute = soundClock(() => t)
    mute.jump(5000); mute.loaded(); t += 700
    is('clock: waits a moment for the first message ever', mute.now(), 5000)
    t += 1000
    is('clock: and gives up when this player sends none', [mute.now(), (mute.jump(9000), mute.now())], [null, null])
    is('clock: knows whether there is sound', [mute.alive(), c.alive()], [false, false])

    // The Web API's answers: [ms since the start, position, way there and back].
    const far = pollClock(), at = (x) => x && Math.round(x.position - x.at)
    const say = (when, off, trip = 100, o) => at(far.heard({ key: 'a', playing: true, pos: when + trip / 2 + off, asked: when, came: when + trip, stamp: 1, ...o }))
    is('poll: the quickest answer is the one to go by', [say(0, 40, 400), say(2500, 5, 60), say(5000, -80, 300), say(7500, 90, 300)], [40, 5, 5, 5])
    is('poll: one old answer changes nothing', [say(10000, -1400), say(12500, 10)], [5, 5])
    is('poll: moved forward: at once', say(15000, 20000), 20000)
    is('poll: moved back: when Spotify says something changed', say(17500, 3000, 100, { stamp: 2 }), 3000)
    is('poll: or after three answers that agree', [say(20000, 0, 100, { stamp: 2 }), say(20700, 20, 100, { stamp: 2 }), say(21400, 10, 100, { stamp: 2 })], [3000, 3000, 10])
    far.jump(60000, 22000) // (38 s further than it was)
    is('poll: an answer from before a seek is not used', far.heard({ key: 'a', playing: true, pos: 22000, asked: 21950, came: 22100 }), null)
    is('poll: one that doesn’t know about it yet neither', [say(22400, 10), say(23100, 38010)], [38000, 38010])
    is('poll: a new song after a seek starts where it says', (far.jump(90000, 24000), at(far.heard({ key: 'b', playing: true, pos: 500, asked: 24900, came: 25000 }))), 500 - 24950)
    const shut = pollClock(); shut.heard({ key: 'a', playing: false, pos: 5000, asked: 0, came: 100 }); shut.jump(90000, 1000)
    is('poll: also after a seek while paused', [shut.heard({ key: 'a', playing: false, pos: 5000, asked: 1100, came: 1200 }).position, shut.heard({ key: 'b', playing: true, pos: 500, asked: 1900, came: 2000 }).position], [90000, 500])
    is('poll: something without a name doesn’t break it', pollClock().heard({ key: undefined, playing: true, pos: 5000, asked: 1000, came: 1200 }).position, 5000)
    const slow = pollClock(), slowly = (when, off, stamp) => at(slow.heard({ key: 'a', playing: true, pos: when + 200 + off, asked: when, came: when + 400, stamp }))
    is('poll: a short pause is followed on a slow network too', [slowly(0, 0, 1), slowly(2500, 0, 1), slowly(5000, -300, 2), slowly(7500, -300, 2)], [0, 0, -300, -300])
    is('poll: one that says it plays but stands still is believed', [9000, 11500, 14000].map((t) => { const x = slow.heard({ key: 'a', playing: true, pos: 9000, asked: t, came: t + 100, stamp: 2 }); return [Math.round(x.position), x.unsure] }).slice(1), [[9000, false], [9000, false]])
    is('poll: paused is where it says', far.heard({ key: 'a', playing: false, pos: 61000, asked: 26000, came: 26100 }).position, 61000)
  },
  async pieces() {
    const lrc = buildSong([{ time: 0, text: 'one two three' }, { time: 3000, text: '' }, { time: 9000, text: '♪' }, { time: 12000, text: 'four' }])
    const gaps = (l) => l.words.slice(1).map((w, k) => w.t - l.words[k].t)
    is('no word timing: the words come one after the other, at the pace of singing', [lrc[0].timed, lrc[0].words[0].t, gaps(lrc[0]).every((x) => x > 200 && x < 700)], [false, 0, true])
    // Its translation at the same moment, in every line.
    const verse = Array.from({ length: 8 }, (_, k) => ({ time: k * 3000, text: 'I remember all the beautiful things you said' })), doubled = buildSong(verse.flatMap((l) => [{ time: l.time, text: 'and the same words again in another language here' }, l]))
    is('a second line at the same moment doesn’t make the words go faster', doubled.filter((_, k) => k % 2).map((l) => gaps(l).map(Math.round)), buildSong(verse).map((l) => gaps(l).map(Math.round)))
    const fast = (at) => buildSong([{ time: 0, text: 'one two three four five', at, end: 200 }, { time: 3000, text: 'six' }])[0]
    is('words that come impossibly fast are timed like ones without a time', [fast([0, 30, 60, 90, 120]), fast([0, 400, 700, 1100, 1300])].map((l) => [l.timed, l.words.at(-1).t > 1000, gaps(l).every((x) => x > 150)]), [[false, true, true], [true, true, true]])
    // (Only the first of them is right.)
    const part = buildSong([{ time: 0, text: 'one two three four five six seven', bits: [0, 400, 430, 460, 490, 520, 2400] }, { time: 3000, text: 'eight' }])[0]
    is('also when it is only a part of the line', [part.words[1].t, part.words[6].t, gaps(part).slice(1).every((x) => x > 250)], [400, 2400, true])
    is('and quick words with no time to spare stay', buildSong([{ time: 0, text: 'one two three four five', at: [0, 80, 160, 240, 320] }, { time: 550, text: 'six' }])[0].words.map((w) => w.t), [0, 80, 160, 240, 320])
    is('a line of one word has its moment, but the song no word times', [lrc[3].timed, lrc[3].words[0].t], [false, 12000])
    const text = 'I remember all the beautiful things you said', inTime = (ms) => buildSong([{ time: 0, text }, { time: ms, text }, { time: 2 * ms, text }])[0]
    is('a line with little time is sung faster, and is done before the next one', [1500, 2500].map((ms) => inTime(ms).words.at(-1).t), ([a, b]) => a > 900 && a < 1400 && b > a + 300 && b < 2400)
    is('with a long pause after it the words don’t wait for the next line', inTime(20000).words.at(-1).t, (x) => x > 2000 && x < 5500)
    is('a long word takes longer than a short one', gaps(inTime(4000)), (g) => g[4] > g[3] * 1.5 && g[1] > g[0])
    // Some known: the others come between those.
    const some = buildSong([{ time: 1000, text: 'one two three four five', bits: [0, null, 1500, null, null] }, { time: 5000, text: 'end' }])[0]
    is('known words are on their moment and the others in between', [some.words[2].t, some.words[1].t > 1200 && some.words[1].t < 2300, some.words[3].t > 2600 && some.words[4].t < 4900, some.timed], [2500, true, true, false])
    const twin = buildSong([{ time: 1000, text: 'one two' }, { time: 4000, text: 'the same twice' }, { time: 4000, text: 'le même deux fois' }])
    is('of two lines at the same moment only the last one shows', [3700, 3800, 3999, 4000].map((t) => placeAt(twin, t, true).i), [0, 0, 0, 2])
    // What people sent in for one song: [id, seconds, how much later its lines come, word times?]
    const sent = (id, duration, off, words) => {
      const lines = Array.from({ length: 12 }, (_, k) => ({ at: 5000 + k * 3100 + off + (k * id) % 9, text: `line number ${'abcdefghijkl'[k]} of song` }))
      const lrcOf = (ms) => `[${String(Math.floor(ms / 60000)).padStart(2, '0')}:${((ms % 60000) / 1000).toFixed(2).padStart(5, '0')}]`
      return { id, duration, syncedLyrics: lines.map((l) => `${lrcOf(l.at)}${l.text}`).join('\n'), plainLyrics: 'plain', hasWordSync: Boolean(words),
        lyricsfile: words ? `lines:\n${lines.map((l) => `- text: "${l.text}"\n  start_ms: ${l.at}\n  end_ms: ${l.at + 2000}\n  words:\n${l.text.split(' ').map((w, j) => `  - text: "${w} "\n    start_ms: ${l.at + j * 300}\n    end_ms: ${l.at + j * 300 + 280}\n`).join('')}`).join('')}` : null }
    }
    const got = (own, ...found) => { const x = pickLyrics(own, found, 200); return [x.lines[0] && Math.round((x.lines[0].time - 5000) / 100) / 10, Boolean(x.lines[0]?.at), x.plain] }
    is('lyrics: the song’s own when nobody disagrees', [got(sent(1, 200, 0)), got(sent(1, 200, 0), sent(2, 200, 600))], [[0, false, null], [0, false, null]])
    is('lyrics: what the others agree on when its own is off', got(sent(1, 200, 700), sent(2, 200, 0), sent(3, 200.4, 80)), ([x, w]) => Math.abs(x) <= 0.1 && !w)
    is('lyrics: word times from an entry that comes at the same time', [got(sent(1, 200, 0), sent(2, 200, 40, true)), got(sent(1, 200, 0), sent(2, 200, 900, true))], [[0, true, null], [0, false, null]])
    const both = (id, wordsOff, linesOff) => ({ ...sent(id, 200, linesOff), hasWordSync: true, lyricsfile: sent(id, 200, wordsOff, true).lyricsfile })
    is('lyrics: a good word file stays when its own line times are the wrong ones', [got(both(1, 0, -1200), sent(2, 200, 30)), got(both(1, 9000, 0), sent(2, 200, 30))], [[0, true, null], [0, false, null]])
    const inOther = (x, words) => ({ ...x, syncedLyrics: x.syncedLyrics.split('\n').map((l, k) => (k % 2 ? l.replace(/line number . of song/, words) : l)).join('\n') })
    is('lyrics: a translation never replaces the song’s own words', pickLyrics(sent(1, 200, 700), [inOther(sent(2, 200, 0), 'la même chose en français'), inOther(sent(3, 200, 80), 'la même chose en français')], 200).lines.filter((l) => /français/.test(l.text)).length, 0)
    const half = (x) => ({ ...x, syncedLyrics: x.syncedLyrics.split('\n').slice(0, 7).join('\n') })
    is('lyrics: nor one that stops halfway', pickLyrics(sent(1, 200, 700), [half(sent(2, 200, 0)), half(sent(3, 200, 80))], 200).lines.length, 12)
    is('lyrics: nor another recording of the same length', got(sent(1, 200, 12000), sent(2, 200, 0), sent(3, 200, 80)), ([x]) => x === 12)
    is('lyrics: another version’s times are not used', [got(null, sent(1, 212, 0)), got(null, sent(1, 201.5, 0))], [[undefined, false, 'plain'], [0, false, null]])
    is('♪ and empty lines count as a break', lrc.map((l) => l.rest), [false, true, true, false])
    const long = buildSong([{ time: 0, text: Array.from({ length: 23 }, (_, k) => `w${k}`).join(' ') }, { time: 9000, text: 'end' }])
    const parts = splitLines(long, 9)
    is('long lines are split without losing a word', [parts.map((l) => l.words.length), parts.flatMap((l) => l.words.map((w) => w.text)).length, parts.map((l) => l.from)], [[8, 7, 8, 1], 24, [0, 8, 15, 23]])
    is('and the other parts wait their turn', parts.slice(1, 3).map((l) => l.time), ([a, b]) => a > 1500 && a < 4000 && b > a + 1200 && b < 7000)
    const sung23 = buildSong([{ time: 0, end: 8000, at: Array.from({ length: 23 }, (_, k) => k * 340), text: long[0].text }, { time: 9000, text: 'end' }]), nines = splitLines(sung23, 9)
    is('with word times as well', [nines.map((l) => l.words.length), nines.map((l) => l.from)], [[8, 7, 8, 1], [0, 8, 15, 23]])
    let wrong = 0
    for (let t = 0; t < 10000; t += 37) { const a = placeAt(sung23, t), b = placeAt(nines, t); if (sung23[a.i].from + a.k !== nines[b.i].from + b.k) wrong++ }
    is('and stay on time', wrong, 0)
    const marks = (t) => sungWords(t).map((w) => w.text.replaceAll('\u00a0', ' '))
    is('marks that stand alone stay with their word', [marks("Dis moi que tu m'aimes !"), marks('« Bonjour » - toi'), marks('love you ❤️'), marks('- ...')], [['Dis', 'moi', 'que', 'tu', "m'aimes !"], ['« Bonjour » -', 'toi'], ['love', 'you ❤️'], []])
    is('Japanese is split into words, English is not', [marks('君とのラブストーリー'), marks('Na-na-na')], [['君との', 'ラブストーリー'], ['Na-na-na']])
    const jp = buildSong([{ time: 1000, end: 5000, at: [0], text: '夢ならばどれほどよかったでしょう' }, { time: 9000, text: 'x', at: [0] }])[0]
    is('and its words share the time of their line', [jp.words[0].t, jp.words.every((w, k) => !k || w.t > jp.words[k - 1].t + 200), jp.words.at(-1).t < 4800, jp.timed], [1000, true, true, false])
    const two = splitLines(buildSong([{ time: 0, end: 6000, at: Array.from({ length: 12 }, (_, k) => k * 500), text: 'a b c d e f g h i j k l' }, { time: 2000, end: 4000, at: [0, 400], text: 'ooh yeah' }]), 9)
    const same = buildSong([{ time: 1000, end: 1000, at: [0, 0, 0, 0, 0, 0, 0], text: "It's levels to it, you and I" }, { time: 2600, end: 2600, at: [0, 0], text: 'know be' }, { time: 6000, text: '' }])
    is('words that all have the same moment still get their turn before the next line', same[0].words.map((w) => w.t), (t) => t.every((x, k) => !k || x > t[k - 1]) && t.at(-1) + 100 < same[1].show)
    is('two voices at once stay in order', two.map((l) => l.time), (t) => t.every((x, k) => !k || x >= t[k - 1]))
    const gone = []
    for (const lyText of ['#ffffff', '#14120e', '#ffe45c', '#ff9f43', '#ff4d4d', '#ff7ac6', '#b18cff', '#5b9bff', '#4be3c1', '#c6ff3a']) for (let h = 0; h < 360; h += 20) for (const st of STYLES) for (const lyBg of [null, 'colour']) {
      const l = lookFor(st, { lyText, lyBg }, { colors: [{ h, s: 0.7, l: 0.5 }, { h: h + 60, s: 0.7, l: 0.5 }] })
      if (contrast(lyText, l.colour || '#1b1c22') < 3) gone.push([st.id, lyText, h, lyBg])
    }
    const own = ['#ffffff', '#14120e', '#ffe45c', '#ff9f43', '#ff4d4d', '#ff7ac6', '#b18cff', '#5b9bff', '#4be3c1', '#c6ff3a'], clash = []
    for (const lyText of own) for (const lyKey of own) for (let h = 0; h < 360; h += 40) for (const st of STYLES) {
      if (lyText === lyKey) continue
      const l = lookFor(st, { lyText, lyKey }, { colors: [{ h, s: 0.7, l: 0.5 }, { h: h + 60, s: 0.7, l: 0.5 }] }), on = l.colour || '#1b1c22'
      if (contrast(lyText, on) < 2 || contrast(lyKey, on) < 1.9) clash.push([st.id, lyText, lyKey, h])
    }
    is('nor do your two colours together', clash, [])
    is('your own word colour never vanishes in an automatic background', gone, [])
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

// More groups live in dev/checks/, one file per part of the app. Each file gives a
// function that takes the tools above and returns its groups, written like the ones here.
const tools = { open, sleep, is, until, must, ready, apiCalls, few, drag, litOff }
const dir = new URL('checks/', import.meta.url)
for (const file of readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort()) {
  for (const [name, group] of Object.entries((await import(new URL(file, dir))).default(tools))) {
    if (CHECKS[name]) throw new Error(`two groups of checks are called ${name}`)
    CHECKS[name] = group
  }
}

const only = process.argv.slice(2)
// A name that matches no group would otherwise be skipped without a word.
const unknown = only.filter((k) => !CHECKS[k])
if (unknown.length) {
  console.log(`no group of checks is called ${unknown.join(', ')}. The groups are: ${Object.keys(CHECKS).join(', ')}`)
  process.exit(1)
}
// A group can throw while something it has not awaited yet is still going on, and
// closing its browser then fails that. It must not end the whole run. (is() says
// nothing for a group that is over.)
process.on('unhandledRejection', (e) => is('nothing fails while no check waits for it', String(e?.message ?? e).split('\n')[0], ''))
await few(3, Object.entries(CHECKS).filter(([k]) => !only.length || only.includes(k)).map(([k, f]) => () => closing(f).catch((e) => is(`${k} ran to the end`, e.message.split('\n')[0], 'yes'))))
console.log(`${results.filter(Boolean).length} of ${results.length} passed`)
process.exit(results.length && results.every(Boolean) ? 0 : 1)
