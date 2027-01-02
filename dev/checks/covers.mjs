// Checks for one part of the app: see the end of dev/check.mjs.
import { createHash } from 'node:crypto'
import { N, backdrop } from '../../src/backdrop.js'
import { isFiller } from '../../src/strong.js'

export default ({ open, sleep, is, until, ready, apiCalls }) => ({
  // A very long held sound must not freeze the lyrics screen.
  async heldsounds() {
    // the answers are the ones this pattern gives, which takes forever on some long words
    const same = /^(?:(?:ye+a*h*|yea+|o+h*|a+h*|u+h*|e+[hy]*|a+y*|he+y*|ho+|wh?o+a*h*|wo+|mm+|hm+|huh|na+h*|la+|da+|du+|do+h*|ba+|ya+h*|yo+|ooh|ouais|hein|oye|gonna|wanna|gotta)+)$/
    const letters = [...'abdeghilmnostuwy'], sounds = 'yeah yea ooh oh aah uh eey ay hey ho woah whoa wo mm hmm huh nah la da du doh ba yah yo ouais hein oye gonna wanna gotta love and sh'.split(' ')
    // (a letter held three times or more counts as held, whatever the word: gonnna)
    const wrong = [], try1 = (w) => { if (!/(.)\1\1/.test(w) && isFiller(w) !== same.test(w)) wrong.push(w) }
    const all = (w, n) => { try1(w); if (n) for (const c of letters) all(w + c, n - 1) }
    all('', 4)
    let r = 1
    const any = (list) => list[(r = (r * 48271) % 2147483647) % list.length]
    for (let i = 0; i < 20000; i++) {
      let w = any(sounds) + any(sounds) + (i % 2 ? any(sounds) : '')
      if (i % 3 === 0) { const k = any(Array.from(w, (_, j) => j)); w = w.slice(0, k) + any([...letters, '', w[k] + w[k]]) + w.slice(k + 1) }
      try1(w.slice(0, 12))
    }
    is('filler words are told apart as before', wrong.slice(0, 8), [])
    for (const [lyStyle, word] of [['neon', 'aaaaaaaaaaaaaaaand'], ['deep', 'wooooooooooooooooooooooow']]) {
      const { page, close } = await open({ words: false, lines: [`and I say ${word} tonight`, 'the end'], paused: true, position: 2000, settings: { mode: 'aes', lyStyle, video: false } })
      await ready(page); await sleep(600)
      await page.evaluate(() => { let last = performance.now(); window.gap = 0; setInterval(() => { const now = performance.now(); window.gap = Math.max(window.gap, now - last); last = now }, 10) })
      await page.keyboard.press('k')
      const shown = await until(page, (w) => document.querySelector('.ls')?.textContent.replace(/\s/g, '').includes(w), word)
      await sleep(300)
      is(`a very long held sound doesn’t freeze the ${lyStyle} style`, [shown, Math.round(await page.evaluate(() => window.gap))], ([s, gap]) => s && gap < 1500)
      await close()
    }
  },

  // MusicBrainz or Spotify not answering about an artist must not leave the song without its vibe.
  async silentgenres() {
    const start = async (silent) => {
      const h = await open({ settings: { mode: 'aes', video: false }, songMs: 60000 })
      await h.page.addInitScript((silent) => {
        // the app's limits ten times shorter for the long one, so the check needn't sit it out
        const timeout = AbortSignal.timeout.bind(AbortSignal)
        AbortSignal.timeout = (ms) => timeout(ms / 10)
        window.fake.respond = (u, method, init) => {
          if (!(u.hostname + u.pathname).includes(silent)) return
          return new Promise((_, no) => init.signal?.addEventListener('abort', () => no(init.signal.reason)))
        }
      }, silent)
      await h.page.reload()
      return h
    }
    const vibe = (page) => until(page, () => document.querySelector('.lyrics[class*=" v-"]'), null, 7000)
    const asked = (page) => page.evaluate(() => window.fake.calls.filter((c) => c.host === 'musicbrainz.org').map((c) => c.q))
    await Promise.all([
      (async () => {
        const { page, close } = await start('musicbrainz.org')
        is('the song gets its vibe when MusicBrainz never answers', await vibe(page), true)
        const [first] = await asked(page)
        await page.keyboard.press('ArrowRight'); await until(page, () => window.fake.calls.filter((c) => c.host === 'musicbrainz.org').length > 1)
        await page.keyboard.press('ArrowLeft')
        is('an artist MusicBrainz didn’t answer about is asked again', await until(page, (q) => window.fake.calls.filter((c) => c.host === 'musicbrainz.org' && c.q === q).length > 1, first, 7000), true)
        await close()
      })(),
      (async () => {
        const { page, close } = await start('/artists/')
        is('the song gets its vibe when Spotify never says the artist’s genres', await vibe(page), true)
        await close()
      })(),
    ])
  },

  // An artist lookup that failed is tried again; an answer with no genres is kept.
  async lostgenres() {
    const start = async (how) => {
      const h = await open({ settings: { mode: 'aes', video: false }, songMs: 60000 })
      await h.page.addInitScript((how) => {
        window.failing = true
        window.fake.respond = (u) => {
          const mb = u.hostname === 'musicbrainz.org', artist = u.pathname.startsWith('/v1/artists/')
          if (how === 'offline' && window.failing && (mb || artist)) return Promise.reject(new TypeError('Failed to fetch'))
          if (how === 'busy' && window.failing && mb) return new Response('{}', { status: 503 })
          if (how === 'refused' && artist) return new Response('{}', { status: 403 })
          if (!mb) return
          const name = u.searchParams.get('query').slice(8, -1)
          return new Response(JSON.stringify({ artists: [{ score: 100, name, tags: how === 'refused' ? [] : [{ count: 1, name: 'ambient' }] }] }))
        }
      }, how)
      await h.page.reload()
      return h
    }
    // the first song’s artist is asked about, then another song plays and the first one comes back
    const again = async (page) => {
      await until(page, () => window.fake.calls.some((c) => c.host === 'musicbrainz.org'), null, 7000)
      const first = await page.evaluate(() => window.fake.calls.find((c) => c.host === 'musicbrainz.org').q)
      await sleep(300)
      await page.evaluate(() => { window.failing = false })
      await page.keyboard.press('ArrowRight'); await until(page, () => window.fake.calls.filter((c) => c.host === 'musicbrainz.org').length > 1, null, 7000)
      await page.keyboard.press('ArrowLeft'); await sleep(1500)
      return page.evaluate((q) => ({ asked: window.fake.calls.filter((c) => c.host === 'musicbrainz.org' && c.q === q).length, kept: JSON.parse(localStorage.getItem('artist-genres') || '{}').a0 || null }), first)
    }
    await Promise.all([['offline', 'an artist looked up while offline is asked again'], ['busy', 'an artist MusicBrainz was too busy for is asked again'], ['refused', 'an artist with no genres anywhere is asked about only once']].map(async ([how, name]) => {
      const { page, close } = await start(how)
      is(name, await again(page), how === 'refused' ? { asked: 1, kept: null } : { asked: 2, kept: ['ambient'] })
      await close()
    }))
  },

  // A song with no cover, or whose cover fails to load, gets the same accent colour whatever played before.
  async nocoveraccent() {
    const { page, ctx, errors, close } = await open({ coverless: [1], settings: { video: false }, songMs: 600000 })
    let fail = false
    await ctx.route(/i\.scdn\.co/, (r) => (fail ? r.fulfill({ status: 404, body: '' }) : r.fallback()))
    const acc = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--acc'))
    const skip = async (d) => { await page.evaluate((d) => window.fake.skip(d), d); await sleep(900) }
    await ready(page); await sleep(600)
    await skip(1)
    const after0 = await acc()
    await skip(1); await skip(-1)
    const after2 = await acc()
    is('a song without a cover gets the same colour after any song', [after0, after2], ([a, b]) => a === b && a === '#c6ff3a')
    fail = true
    await skip(1)
    is('a cover that fails to load gets the same colour too', await until(page, () => document.documentElement.style.getPropertyValue('--acc') === '#c6ff3a', null, 3000))
    is('no errors with songs without a cover or with a failed one', errors, [])
    await close()
  },

  // A big cover closed during a song without a picture stays closed.
  async coverlessbig() {
    const { page, errors, close } = await open({ coverless: [1, 3], settings: { bigArt: true } })
    await ready(page)
    const skip = async (name) => { await page.keyboard.press('ArrowRight'); await until(page, (n) => document.querySelector('.card b')?.textContent === n, name); await sleep(900) }
    const big = () => page.evaluate(() => [document.querySelectorAll('.bigart').length, document.querySelector('#aes').classList.contains('big')])
    await skip('Night Swim')
    await skip('Copper Sky')
    is('the cover is big again after a song without one', await big(), [1, true])
    await skip('Slow Elevator')
    await page.keyboard.press('Escape'); await sleep(200)
    await skip('Glass Garden')
    is('closed during a song without a cover, it stays closed', await big(), [0, false])
    is('no errors with songs without a cover', errors, [])
    await close()
  },

  // The words on the big cover: a click on them closes it too, and a light cover gets darker behind them.
  async bigcoverwords() {
    const { page, ctx, errors, close } = await open({ settings: { mode: 'aes', bigArt: true, video: false, ring: 'song' }, paused: true, position: 9000 })
    let fill = '#fff'
    await ctx.route(/i\.scdn\.co/, (r) => r.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="${fill}"/></svg>` }))
    const behind = async (colour) => { fill = colour; await page.reload(); await ready(page); await until(page, () => document.querySelector('.bigart') && document.querySelector('.lyrics .cur')); await sleep(1500); return page.evaluate(() => +getComputedStyle(document.querySelector('.bigart .shade'), '::after').opacity) }
    is('a dark cover stays as it is', await behind('#223'), 0)
    is('a white one is darker behind the words', await behind('#fff'), 1)
    is('the ring of light reaches into the corners', await page.evaluate(() => getComputedStyle(document.querySelector('.ringlight.song')).borderRadius), '0px')
    const words = await page.locator('.lyrics .cur:not(.ghost):not(.out)').first().boundingBox()
    await page.mouse.move(words.x + words.width / 2, words.y + words.height / 2)
    await page.waitForSelector('.lyrics .vt'); await page.locator('.lyrics .vt').click(); await sleep(200)
    is('the style menu opens without closing the cover', await page.evaluate(() => [Boolean(document.querySelector('.vibetag.open')), Boolean(document.querySelector('.bigart'))]), [true, true])
    const now = await page.locator('.lyrics .cur:not(.ghost):not(.out)').first().boundingBox()
    await page.mouse.click(now.x + now.width / 2, now.y + now.height / 2); await sleep(200)
    is('while it is open, a click beside its buttons does nothing', await page.evaluate(() => Boolean(document.querySelector('.bigart'))))
    await page.locator('.lyrics .vt').click(); await sleep(200)
    is('the next line fades in there as it does elsewhere', await page.evaluate(() => {
      const e = document.createElement('p'); e.className = 'cur ghost'; document.querySelector('.lyrics .curwrap').append(e)
      const s = getComputedStyle(e), seen = [s.animationName !== 'none', +s.opacity < 0.1]; e.remove(); return seen
    }), [true, true])
    await page.mouse.click(words.x + words.width / 2, words.y + words.height / 2)
    is('a click on the words makes the cover small again', await until(page, () => !document.querySelector('.bigart'), null, 3000))
    is('no errors with the words on the cover', errors, [])
    await close()
  },

  // The words on the big cover have a switch of their own.
  async bigcovernowords() {
    const { page, errors, close } = await open({ settings: { mode: 'aes', bigArt: true, video: false } })
    await ready(page); await until(page, () => document.querySelector('.bigart') && document.querySelector('.lyrics .cur'))
    const words = async () => { await sleep(700); return page.locator('.lyrics .curwrap').count() }
    const style = async () => { await page.evaluate(() => [...document.querySelectorAll('.tool')].at(-1).click()); await page.locator('.dlg').waitFor() }
    const done = () => page.getByRole('button', { name: 'Done' }).click()
    is('the big cover has the words from the start', await words(), 1)
    await page.getByLabel('Show or hide lyrics').click()
    is('its lyrics button takes them away', await words(), 0)
    await page.reload(); await ready(page); await until(page, () => document.querySelector('.bigart')); await sleep(1500)
    is('and they stay away after a restart', await words(), 0)
    await page.keyboard.press('Escape')
    is('with the small cover the words are there as always', await words(), 1)
    await style(); await page.locator('.dlg').getByLabel('Lyrics on the big cover').click(); await done()
    await page.locator('.card').click()
    is('the switch under Style brings them back on the big cover', await words(), 1)
    await style(); await page.locator('.dlg').getByLabel('Lyrics', { exact: true }).click(); await done()
    is('turned off everywhere else, the big cover keeps them', await words(), 1)
    is('no errors with the words on and off', errors, [])
    await close()
  },

  // The songs at the side are gone while the cover is big, also when they are set to stay
  // big, and nothing lies over the buttons in a narrower window.
  async bigcoversongs() {
    const { page, close } = await open({ width: 960, height: 1040, settings: { mode: 'aes', bigArt: true, video: false, songsShrink: false } })
    await until(page, () => window.fake.st.listed && document.querySelector('.bigart')); await sleep(1200)
    const inTheWay = () => page.evaluate(() => [...document.querySelectorAll('.bar button, .bar input')].filter((b) => { const r = b.getBoundingClientRect(); return [0.02, 0.5].some((x) => !document.elementFromPoint(r.x + Math.max(2, r.width * x), r.y + r.height / 2)?.closest('.bar')) }).map((b) => b.ariaLabel || b.title))
    for (const [width, height] of [[960, 1040], [1000, 700], [1100, 800], [1280, 720]]) {
      await page.setViewportSize({ width, height }); await page.mouse.move(40, 300); await sleep(700)
      is(`no songs beside the big cover, and its buttons are free (${width}x${height})`, [await page.locator('.queue').count(), await inTheWay()], [0, []])
    }
    await close()
  },

  // The buttons and the play bar glide to their new place as the cover gets big or small, they don't jump.
  async bigcoverglide() {
    const { page, errors, close } = await open({ settings: { mode: 'aes', video: false }, songMs: 60000 })
    await ready(page); await sleep(600)
    const parts = ['.pp', '.prog input', '.like', '.bar [aria-label=Volume]']
    const at = () => page.evaluate((parts) => parts.map((x) => { const r = document.querySelector(x).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width].map(Math.round) }), parts)
    // Every frame of a change: the furthest anything moved at once, as a part of its whole way.
    const film = (act) => page.evaluate(async ([parts, act]) => {
      const look = () => parts.map((x) => { const r = document.querySelector(x).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })
      const all = [look()], frame = () => new Promise(requestAnimationFrame)
      act === 'big' ? document.querySelector('.card').click() : document.querySelector('.unbig').click()
      for (const end = performance.now() + 800; performance.now() < end;) { await frame(); all.push(look()) }
      const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
      return parts.map((_, i) => { const way = far(all[0][i], all.at(-1)[i]), between = new Set(all.map((f) => f[i]).filter((a) => far(a, all[0][i]) > 2 && far(a, all.at(-1)[i]) > 2).map(String)); return [way > 50, between.size > 4] })
    }, [parts, act])
    const small = await at()
    is('the buttons and the play bar glide to the big cover', await film('big'), parts.map(() => [true, true]))
    const big = await at()
    is('and back', await film('small'), parts.map(() => [true, true]))
    is('ending where they were', await at(), small)
    // Turned around halfway: on from where they are, not from either end.
    const jump = await page.evaluate(async () => {
      const y = () => document.querySelector('.pp').getBoundingClientRect().y, wait = (ms) => new Promise((r) => setTimeout(r, ms))
      document.querySelector('.card').click(); await wait(90)
      const before = y(); document.querySelector('.unbig').click()
      await new Promise((r) => queueMicrotask(r)); const after = y()
      return [document.querySelector('#aes.big') === null, Math.abs(after - before)]
    })
    is('a click halfway turns them around without a jump', jump, ([turned, px]) => turned && px < 40)
    await sleep(700)
    is('also ending where they were, with nothing left moving', [await at(), await page.evaluate(() => document.querySelector('.bar').getAnimations({ subtree: true }).length)], [small, 0])
    await page.emulateMedia({ reducedMotion: 'reduce' }); await page.locator('.card').click()
    is('and with less motion asked for, they are there at once', await at(), big)
    is('no errors while they glide', errors, [])
    await close()
  },

  // With the cover as the background, the last one stays up until the next has loaded and faded in.
  async bigcoverchange() {
    const { page, ctx, errors, close } = await open({ settings: { mode: 'aes', bigArt: true, video: false }, songMs: 60000 })
    let hold = false, fail = false
    const held = []
    await ctx.route(/i\.scdn\.co\/image\/\d+-640/, async (route) => {
      if (fail) return route.fulfill({ status: 404, body: '' })
      if (hold) await new Promise((go) => held.push(go))
      await route.fallback().catch(() => {})
    })
    const slow = () => { hold = true }
    const arrive = () => { hold = false; held.splice(0).forEach((go) => go()) }
    await ready(page)
    // Every frame: is one whole cover there at full strength, and how strong is the newest.
    await page.evaluate(() => {
      const look = () => {
        const all = [...document.querySelectorAll('.bigart .sharp')], last = all.at(-1)
        const whole = (i) => i.complete && i.naturalWidth > 0, seen = (i) => getComputedStyle(i.closest('.cover1')).opacity
        if (window.seen && document.querySelector('.bigart')) {
          if (!all.some((i) => whole(i) && seen(i) === '1')) window.seen.bare++
          if (last && whole(last)) window.seen.faint = Math.min(window.seen.faint, +seen(last))
        }
        requestAnimationFrame(look)
      }
      look()
    })
    const watch = () => page.evaluate(() => { window.seen = { bare: 0, faint: 1 } })
    const seen = () => page.evaluate(() => window.seen)
    const covers = () => page.evaluate(() => [...document.querySelectorAll('.bigart .sharp')].map((i) => +i.src.match(/(\d+)-640/)[1]))
    const alone = (n) => until(page, (n) => { const all = document.querySelectorAll('.bigart .sharp'); return all.length === 1 && all[0].src.endsWith(`/${n}-640`) && all[0].complete && getComputedStyle(all[0].closest('.cover1')).opacity === '1' }, n, 4000)
    const skip = async (d, n) => { await page.keyboard.press(d > 0 ? 'ArrowRight' : 'ArrowLeft'); await until(page, (n) => document.querySelector('.card img')?.src.endsWith(`/${n}-300`), n) }
    await alone(0); await sleep(300)

    await page.evaluate(() => { document.querySelector('.bigart .sharp').kept = true })
    await watch(); slow(); await skip(1, 1); await sleep(1200)
    is('the last cover stays while the next one is slow to load', [(await seen()).bare, await covers()], [0, [0, 1]])
    is('and it is the same picture, not loaded again', await page.evaluate(() => document.querySelector('.bigart .sharp').kept === true))
    await watch(); arrive()
    is('the new one is soon left on its own', await alone(1))
    is('after fading in over the old one', await seen(), (s) => s.bare === 0 && s.faint < 0.5)

    await watch(); slow(); await skip(1, 2); await skip(1, 3); await sleep(1100)
    is('skipping twice keeps the last cover that loaded', await covers(), [1, 3])
    arrive(); await alone(3)
    slow(); await skip(1, 4); await skip(-1, 3); await sleep(200); arrive()
    is('going back before the next one loads keeps the cover up', [await alone(3), (await seen()).bare], [true, 0])

    await watch(); await skip(1, 4); await until(page, () => document.querySelector('.bigart .cover1.in')); await skip(-1, 3)
    is('going back in the middle of a fade ends on the right cover', [await alone(3), (await seen()).bare], [true, 0])

    fail = true; await skip(1, 4)
    is('a cover that does not load takes the old one away', await until(page, () => document.querySelectorAll('.bigart .cover1').length === 1, null, 4000))
    fail = false; await skip(1, 5)
    is('and the one after it shows', await alone(5))

    await page.keyboard.press('Escape'); await until(page, () => !document.querySelector('.bigart'))
    await skip(1, 6); slow(); await page.locator('.card').click(); await sleep(200)
    is('opened again after a song change, only the new cover is there', await covers(), [6])
    arrive()
    is('no errors changing the big cover', errors.filter((e) => !e.includes('404')), [])
    await close()
  },

  // The music video hides the card, so the big cover can't shrink back into it.
  async bigcovervideo() {
    const { page, errors, close } = await open({ settings: { mode: 'aes', bigArt: true }, songMs: 60000 })
    await page.addInitScript(() => {
      localStorage.setItem('own-youtube-key', 'fake')
      window.YT = { Player: class {
        constructor(el, o) { this.o = o; this.state = -1; setTimeout(() => o.events.onReady({ target: this }), 30) }
        loadVideoById() { setTimeout(() => { this.state = 1; this.o.events.onStateChange({ target: this, data: 1 }) }, 600) }
        getPlayerState() { return this.state }
        getCurrentTime() { return 0 }
        getDuration() { return 200 }
        mute() {} seekTo() {} playVideo() {} pauseVideo() {} destroy() {}
      } }
      window.fake.respond = (u) => u.hostname === 'www.googleapis.com' ? new Response(JSON.stringify({ items: [{ id: { videoId: 'v' }, snippet: { title: 'x', channelTitle: '' } }] })) : undefined
      // while the video layout is on: the narrowest and the faintest the big cover gets
      window.seen = { width: 1e9, faint: 1 }
      const look = () => {
        const art = document.querySelector('#aes.mvon') && document.querySelector('.bigart .art')
        if (art) { window.seen.width = Math.min(window.seen.width, art.getBoundingClientRect().width); window.seen.faint = Math.min(window.seen.faint, +getComputedStyle(art).opacity) }
        requestAnimationFrame(look)
      }
      look()
    })
    await page.reload()
    is('the video starts and the big cover goes', await until(page, () => document.querySelector('#aes.mvon') && !document.querySelector('.bigart')))
    is('fading out where it is, not flying into the corner', await page.evaluate(() => window.seen), (s) => s.width > 1000 && s.faint < 0.5)
    is('no errors as the video takes over', errors, [])
    await close()
  },
  // A cover that didn't load is asked for again, so a short network hiccup doesn't stay for the whole album.
  async lostcovers() {
    const start = async (settings, init) => {
      const h = await open({ settings: { video: false, ...settings }, songMs: 600000 })
      h.down = false
      h.gone = false
      h.asked = {}
      await h.ctx.route(/i\.scdn\.co/, (r) => {
        // the pictures on the page and the ones that are read are asked for separately
        const name = `${r.request().url().split('/').pop()}${r.request().headers().origin ? ' read' : ''}`
        h.asked[name] = (h.asked[name] || 0) + 1
        return h.down ? r.abort('internetdisconnected') : h.gone ? r.fulfill({ status: 404, body: '' }) : r.fallback()
      })
      if (init) { await h.page.addInitScript(init); await h.page.reload() }
      await until(h.page, () => window.fake.st.listed && document.querySelector('.list .row, .ls')) // (the lyrics screen has no list)
      // songs whose covers were not loaded yet
      await h.page.evaluate(() => { window.fake.st.uris = [0, 30, 31].map((n) => `spotify:track:t${n}`) })
      return h
    }
    const skip = (page) => page.evaluate(() => window.fake.skip(1))
    await Promise.all([
      (async () => {
        const h = await start({ mode: 'aes' })
        const { page } = h
        const look = () => page.evaluate(() => {
          const c = document.querySelector('.cbg')
          const imgs = ['.card img', '.mid img'].map((x) => document.querySelector(x))
          return { acc: document.documentElement.style.getPropertyValue('--acc'), middle: c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data.slice(0, 3).join(), shown: imgs.map((i) => i.naturalWidth > 0) }
        })
        const back = (old, timeout) => until(page, (old) => {
          const c = document.querySelector('.cbg')
          return ['.card img', '.mid img'].every((x) => document.querySelector(x).naturalWidth > 0) &&
            document.documentElement.style.getPropertyValue('--acc') !== old.acc && c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data.slice(0, 3).join() !== old.middle
        }, old, timeout)
        await sleep(1100)
        h.down = true; await skip(page); await sleep(1200)
        const out = await look()
        is('with the network gone the next cover is missing', out.shown, [false, false])
        h.down = false
        is('a cover that did not load is asked for again a little later', await back(out, 8000))
        await sleep(1100)
        h.down = true; await skip(page); await sleep(3000)
        const gone = await look()
        h.down = false; await page.evaluate(() => window.dispatchEvent(new Event('online')))
        // (the next try by itself would be more than 2 s away)
        is('and at once when the network is back', await back(gone, 2000))
        is('no errors with covers that did not load', h.errors, [])
        await h.close()
      })(),
      (async () => {
        const h = await start({ mode: 'lyr', lyStyle: 'sing' })
        const { page } = h
        const look = () => page.evaluate(() => [document.querySelector('.bg').style.getPropertyValue('--art'), document.querySelector('.ls').getAttribute('style')])
        await sleep(800)
        h.down = true; await skip(page); await sleep(1200)
        const [flat, plain] = await look()
        h.down = false; await page.evaluate(() => window.dispatchEvent(new Event('online')))
        is('the lyrics screen gets its background and colours back too', await until(page, ([flat, plain]) => document.querySelector('.bg').style.getPropertyValue('--art') !== flat && document.querySelector('.ls').getAttribute('style') !== plain, [flat, plain], 4000))
        await h.close()
      })(),
      (async () => {
        // the waits between tries twenty times shorter, so the check needn't sit them out
        const h = await start({ mode: 'aes' }, () => {
          const later = window.setTimeout
          window.setTimeout = (f, ms, ...a) => later(f, [2000, 4000, 8000, 16000, 30000].includes(ms) ? ms / 20 : ms, ...a)
        })
        // (the last song, so the only requests are for the missing one, none for a song after it)
        await h.page.evaluate(() => { window.fake.st.uris.length = 2 })
        h.gone = true; h.asked = {}; await skip(h.page); await sleep(5000)
        // Only the new song's: the first screen may still be loading its own. The background and the
        // accent both read the small one, which is one request or two, depending on the moment.
        const tries = () => Object.entries(h.asked).filter(([name]) => name.startsWith('30-')).map(([name, n]) => [name, n, name.endsWith(' read') ? 12 : 6])
        const first = tries()
        await sleep(1500)
        is('a cover that is not there is asked for a few times and then left alone', [first, tries()], ([a, b]) => a.length > 0 && a.every(([, n, most]) => n > 1 && n <= most) && a.join() === b.join())
        await h.close()
      })(),
    ])
  },
  // Aesthetic mode's background is worked out with arrays that are used again and
  // again, and in sums that are easy to get wrong: these are its exact dots.
  async backdropdots() {
    const paint = (colour) => Uint8ClampedArray.from({ length: N * N * 4 }, (_, i) => (i % 4 === 3 ? 255 : colour((i >> 2) % N, Math.floor((i >> 2) / N))[i % 4]))
    const covers = [null, paint((x, y) => [x * 20, x * 20, y * 20]), paint((x, y) => (x < 5 ? [220, 40 + y * 9, 40] : y < 6 ? [30, 90 + x * 8, 210] : [240, 200, 30 + x * 6]))]
    const print = (d) => { const x = backdrop(d, '#5b9bff'); return createHash('sha1').update(x.data).update(x.glow + x.clock).digest('hex').slice(0, 12) }
    // (to change only when the background is meant to look different)
    const dots = ['104d57165d30', '9e0694df47e6', '85f8993d7a5b']
    is('the background comes out dot for dot as designed', covers.map(print), dots)
    is('whatever cover came before', [2, 0, 1, 1].map((i) => print(covers[i])), [2, 0, 1, 1].map((i) => dots[i]))
  },

  // Dragging the clock colour picker leaves a cover with colour alone; one without is
  // painted in the picked colour, without being read again.
  async pickedcolour() {
    const { page, ctx, errors, close } = await open({ settings: { video: false, clockSong: false }, songMs: 600000 })
    await ctx.route(/i\.scdn\.co\/image\/1-/, (r) => r.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#050505"/></svg>' }))
    await page.reload(); await ready(page)
    await page.evaluate(() => {
      window.reads = 0
      const get = CanvasRenderingContext2D.prototype.getImageData
      CanvasRenderingContext2D.prototype.getImageData = function (...a) { if (a[2] === 12) window.reads++; return get.apply(this, a) }
    })
    const reads = () => page.evaluate(() => window.reads)
    const picture = () => page.evaluate(() => { const c = document.querySelector('.cbg'); return [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data].join() })
    const drag = () => page.evaluate(async () => {
      const el = document.querySelector('input[type=color]'), set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      for (const c of ['#20c040', '#c04020', '#e0e030', '#123456', '#ff6b9a']) { set.call(el, c); el.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(requestAnimationFrame) }
    })
    const skip = (d) => page.evaluate((d) => window.fake.skip(d), d)
    await page.getByLabel('Style').click(); await sleep(1200)
    const first = await picture()
    await drag(); await sleep(1100)
    is('picking a colour does not read a colourful cover again', await reads(), 0)
    is('or change its background', await picture() === first)
    await skip(1); await sleep(1400)
    const read = await reads()
    await drag(); await sleep(1200)
    const black = Uint8ClampedArray.from({ length: N * N * 4 }, (_, i) => (i % 4 === 3 ? 255 : 5))
    is('a black cover takes the colour picked last', await picture() === backdrop(black, '#ff6b9a').data.join())
    is('without being read again', await reads(), read)
    await skip(-1); await sleep(350)
    await drag(); await sleep(1400)
    is('a colour picked while the background fades lets the fade finish', await picture() === first)
    is('no errors picking colours', errors, [])
    await close()
  },
  // The next song's cover is there with its name, and isn't asked for while you skip.
  async aheadart() {
    const { page, errors, close } = await open({ songMs: 200000, settings: { mode: 'aes', video: false } })
    const asked = []
    page.on('request', (r) => { const m = r.url().match(/i\.scdn\.co\/image\/(\d+-300)/); if (m) asked.push(m[1]) })
    await ready(page); await sleep(1500)
    await page.evaluate(() => window.fake.skip(1)); await sleep(1500)
    is('nothing is fetched ahead while you may still be skipping', asked.filter((c) => c !== '0-300'), ['1-300'])
    await sleep(4300)
    is('the next cover is fetched while this song plays', asked.at(-1), '2-300')
    const n = asked.length
    const there = await page.evaluate(() => new Promise((done) => {
      const name = () => document.querySelector('.card b').textContent, old = name()
      const look = () => { const img = document.querySelector('.card img'); if (name() === old) requestAnimationFrame(look); else done([img.src.split('/').pop(), img.complete && img.naturalWidth > 0]) }
      requestAnimationFrame(look)
      window.fake.skip(1)
    }))
    await sleep(500)
    is('the new cover is there with the new name', there, ['2-300', true])
    is('and is not asked for again', asked.length, n)
    is('no errors fetching ahead', errors, [])
    await close()
  },
  // The songs and the line drifting behind the Library's dark sheet wait until it closes.
  async coveredrest() {
    const { page, errors, close } = await open({ songMs: 200000, position: 10000, settings: { mode: 'aes', video: false } })
    await ready(page)
    // a chill song's line drifts too
    await page.locator('.vibetag > button').first().click({ force: true })
    await page.locator('.vibetag').getByRole('button', { name: /Chill/ }).click({ force: true })
    const drifting = () => page.evaluate(() => {
      const all = document.querySelector('.view').getAnimations({ subtree: true }).filter((a) => a.animationName === 'drift' || a.animationName === 'vDrift')
      return ['drift', 'vDrift'].map((n) => all.some((a) => a.animationName === n && a.playState === 'running'))
    })
    const both = () => until(page, () => ['drift', 'vDrift'].every((n) => document.getAnimations().some((a) => a.animationName === n && a.playState === 'running')))
    is('the side songs and a chill line drift', await both())
    await page.keyboard.press('l'); await page.waitForSelector('.lib'); await sleep(200)
    is('they hold still behind the open Library', await drifting(), [false, false])
    await page.keyboard.press('Escape'); await page.waitForSelector('.lib', { state: 'detached' })
    is('and drift again once it is closed', await both())
    is('no errors opening and closing it', errors, [])
    await close()
  },

  // The night sky is worked out when it is first shown, not at every start, and it is always the same one.
  async nightsky() {
    const { page, errors, close } = await open({ paused: true, position: 10000, settings: { mode: 'lyr', lyStyle: 'neon', video: false } })
    // the search for a star's place hands Math.min every star before it
    await page.addInitScript(() => { const min = Math.min; window.searched = 0; Math.min = (...n) => { if (n.length > 30) window.searched++; return min(...n) } })
    await page.reload(); await page.waitForSelector('#lyr .ls .wd')
    is('no night sky is worked out for a start without one', await page.evaluate(() => window.searched), 0)
    const sky = () => page.locator('.lybg > .night').evaluate((n) => [...n.querySelectorAll('path, i')].map((x) => x.getAttribute('d') || x.getAttribute('style')).join('|'))
    const pick = async (name) => { await page.getByRole('button', { name, exact: true }).click() }
    await page.keyboard.press('s'); await pick('Constellation')
    const first = await sky()
    is('the night sky is the same as ever', createHash('sha1').update(first).digest('hex'), '5c5ada9cb5ed2cf24289c768b458df822fdde95b')
    const n = await page.evaluate(() => window.searched)
    await pick('Neon'); await page.waitForSelector('.lybg > .night', { state: 'detached' }); await pick('Constellation')
    is('and is not worked out again when it comes back', [await sky() === first, await page.evaluate(() => window.searched)], [true, n])
    is('no errors showing it', errors, [])
    await close()
  },
})
