// Checks for one part of the app: see the end of dev/check.mjs.
import { readFileSync } from 'node:fs'
const FAKE = readFileSync(new URL('../fake-spotify.js', import.meta.url), 'utf8')

export default ({ open, sleep, is, until, ready }) => ({
  // Someone the shared Spotify app doesn't list: they can log in, then every request is turned down.
  async notAllowed() {
    const { page, errors, close } = await open()
    // Loads the app again with /me (and with `all`, everything else) answering `status`.
    await page.addInitScript(() => {
      const [status, all] = JSON.parse(sessionStorage.getItem('turned-down') || '[0]')
      if (status) window.fake.respond = (u) => u.hostname === 'api.spotify.com' && (all || u.pathname === '/v1/me')
        ? new Response(JSON.stringify({ error: { status, message: 'User not registered in the Developer Dashboard' } }), { status }) : undefined
    })
    const load = async (...how) => { await page.evaluate((how) => sessionStorage.setItem('turned-down', JSON.stringify(how)), how); await page.reload() }
    const notes = () => page.evaluate(() => [...document.querySelectorAll('.toast span')].map((x) => x.textContent))
    const help = "Spotify says you're not allowed. Ask the person who shared the app to add your Spotify email in their Spotify developer dashboard."
    await load(403, true)
    await until(page, () => document.querySelector('.toast'), null, 4000)
    is('someone not allowed on the Spotify app is told what to do', await notes(), [help])
    await page.evaluate(() => window.fake.fire('account_error', { message: 'not allowed' }))
    await sleep(300)
    is('and no note about Premium takes its place', await notes(), [help])
    const dismiss = page.getByLabel('Dismiss')
    if (await dismiss.count()) await dismiss.click()
    is('the note can be closed', (await notes()).includes(help), false)
    await load(503)
    const tries = () => window.fake.calls.filter((c) => c.path === '/me').length > 1
    is('when Spotify is only down, the app asks again', await until(page, tries, null, 6000))
    is('and says nothing about being allowed', await notes(), [])
    is('no page errors when turned down', errors.filter((e) => !/User not registered|status of 50?3/.test(e)), [])
    await close()
  },
  // The heart, while Spotify is slow to answer or says no.
  async heart() {
    const { page, errors, close } = await open()
    await ready(page)
    // t1 and t3 are saved. `slow` holds one kind of request back: how long
    // (null: until `letGo`), and the status it ends with (a PUT that ends well still saves the song).
    await page.evaluate(() => {
      window.slow = {}
      window.held = []
      window.fake.respond = (u, m) => {
        const key = u.pathname === '/v1/me/library/contains' ? 'ask' : u.pathname === '/v1/me/library' ? m : null, how = window.slow[key]
        if (!how) return
        const [ms, status = 200] = how, uri = u.searchParams.get('uris'), id = uri.split(':').pop()
        const then = JSON.stringify([window.fake.st.saved.has(id)]) // the answer is as of when it was asked
        if (status === 429) delete window.slow[key]
        return new Promise((r) => { const end = () => {
          window.done++
          if (key === 'PUT' && status === 200) window.fake.st.saved.add(id)
          r(new Response(key === 'ask' ? then : '{}', { status, headers: status === 429 ? { 'Retry-After': '1' } : {} }))
        }; if (ms === null) window.held.push(end); else setTimeout(end, ms) })
      }
    })
    const slow = (x) => page.evaluate((x) => { window.slow = x; window.done = 0 }, x)
    // Until `n` requests held back are answered, and the app has had a moment with it.
    const answered = async (n) => { await until(page, (n) => window.done >= n, n); await sleep(300) }
    const held = (n) => until(page, (n) => window.held.length >= n, n)
    const letGo = (n) => page.evaluate((n) => { for (const end of window.held.splice(0, n)) end() }, n)
    const writes = () => page.evaluate(() => window.fake.calls.filter((c) => c.path === '/me/library').length)
    const press = () => page.getByLabel('Like').click()
    const heart = () => page.evaluate(() => [document.querySelector('.like').classList.contains('on'), window.fake.st.saved.has(window.fake.cur().split(':').pop())])
    const note = () => page.evaluate(() => document.querySelector('.upnote')?.textContent.replace('✕', '') || '')
    const go = async (d, name) => {
      await page.evaluate((d) => window.fake.skip(d), d)
      await until(page, (n) => document.querySelector('.mid b').textContent.startsWith(n), name)
    }
    await slow({ PUT: [700, 500] })
    await press(); await go(1, 'Night Swim'); await answered(1)
    is('a like that fails leaves the next song’s heart alone', await heart(), [true, true])
    is('and a note says which song was not saved', await note(), "Couldn't add “Paper Lanterns” to Liked Songs.")
    await slow({ ask: [700] })
    await go(1, 'Copper Sky'); await press(); await answered(1)
    is('a late answer does not undo a press', await heart(), [true, true])
    await slow({ ask: [null], PUT: [null, 500] })
    await go(1, 'Slow Elevator'); await held(1); await press(); await held(2)
    await letGo(1); await answered(1); await letGo(1); await answered(2)
    is('nor does a press that fails lose what the answer said', await heart(), [true, true])
    await slow({ PUT: [100, 429] })
    await go(1, 'Glass Garden'); await sleep(200)
    const before = await writes()
    await press(); await sleep(60); await press()
    // (the save, the same again after the wait Spotify asked for, and the removal)
    await until(page, (n) => window.fake.calls.filter((c) => c.path === '/me/library').length >= n, before + 3); await sleep(300)
    is('of two quick presses the second is what Spotify keeps', await heart(), [false, false])
    await slow({ PUT: [800] })
    await press(); await go(1, 'Radio Silence'); await go(-1, 'Glass Garden'); await answered(1)
    is('back on a song whose like is still on its way, the heart is on', await heart(), [true, true])
    // The first answer, from before the press, comes in on the second visit.
    await slow({ ask: [null] })
    await go(1, 'Radio Silence'); await held(1); await press()
    await until(page, () => window.fake.st.saved.has(window.fake.cur().split(':').pop()))
    await go(1, 'Soft Collision'); await go(-1, 'Radio Silence'); await held(3)
    await letGo(1); await answered(1); await letGo(2); await answered(3)
    is('an answer from an earlier visit to the song does not count', await heart(), [true, true])
    await slow({})
    await go(-1, 'Glass Garden'); await sleep(200)
    await page.evaluate(() => { window.fake.offline = true })
    await press(); await sleep(300)
    is('a press without a network puts the heart back', await heart(), [true, true])
    is('and says why', await note(), "Couldn't remove “Glass Garden” from Liked Songs. Check your internet connection.")
    await go(-1, 'Slow Elevator'); await sleep(200)
    await page.evaluate(() => { window.fake.offline = false; window.fake.st.saved.add('t5') })
    await slow({ ask: [50, 502] })
    await go(1, 'Glass Garden'); await go(1, 'Radio Silence'); await answered(2); await slow({})
    is('a heart Spotify could not tell about is asked for again', await until(page, () => document.querySelector('.like').classList.contains('on'), null, 8000))
    is('no errors from the heart', errors, [])
    await close()
  },
  // Something on screen breaks: only that part is rebuilt, and the music plays on.
  async screenCrash() {
    const { page, close } = await open()
    await ready(page)
    // (it is the song and its lyrics that a translator breaks, and the lyrics'
    // style tag has to be there first: its text is what React trips over)
    await until(page, () => document.querySelector('.card:not(.empty)') && document.querySelector('.lyrics .next')?.innerText.length > 3 && document.querySelector('.vt small')); await sleep(500)
    await page.evaluate(() => {
      // As with the real player, disconnecting stops the sound.
      const P = window.fake.Player.prototype, off = P.disconnect
      window.drops = 0
      P.disconnect = function () { window.drops++; this.pause(); off.call(this) }
      // To break one part: making this kind of element fails.
      const make = document.createElement
      document.createElement = function (tag, o) { if (tag === window.broken) throw new Error('broken on purpose'); return make.call(this, tag, o) }
      // What a browser's page translator does. React then trips over its own text.
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), texts = []
      while (walk.nextNode()) texts.push(walk.currentNode)
      for (const t of texts) { const f = make.call(document, 'font'); t.replaceWith(f); f.append(t) }
    })
    const broke = () => until(page, () => document.querySelector('.oops'), null, 3000)
    const back = () => until(page, () => !document.querySelector('.oops') && document.querySelector('#aes') && !document.querySelector('.lib, .dlg'), null, 3000)
    const playing = () => page.evaluate(() => [window.drops, window.fake.st.paused])
    await page.evaluate(() => window.fake.skip(1)) // the next song starts
    is('a page translator can break the screen', await broke())
    is('the screen comes back', await back())
    is('and the music played on', await playing(), [0, false])
    for (const [name, tag, show] of [
      ['the library', 'input', () => page.keyboard.press('l')],
      ['the settings', 'h3', () => page.getByRole('button', { name: 'Style', exact: true }).click()],
      ['the playlist bar editor', 'h3', () => page.getByLabel('Edit the playlist bar').click()],
      ['the Up next list', 'h3', () => page.getByRole('tab', { name: 'Up next' }).click()],
    ]) {
      await page.evaluate((t) => { window.broken = t }, tag)
      await show()
      const seen = await broke()
      is(`if ${name} breaks, it closes and the music plays on`, [seen, await back(), ...(await playing())], [true, true, 0, false])
      await page.evaluate(() => { window.broken = null })
    }
    await close()
  },
  // Google Fonts takes its time, or never answers: the app doesn't wait for it.
  async slowFonts() {
    const { page, close } = await open({ paused: true, position: 3100, settings: { mode: 'lyr', lyStyle: 'poster', video: false } })
    // Loads the app again. The stylesheet arrives after `ms`, or never. Its Anton
    // is a much wider font of this computer's, so a late one changes every size.
    const load = async (ms) => {
      await page.unrouteAll({ behavior: 'ignoreErrors' })
      await page.route('https://fonts.googleapis.com/**', async (route) => {
        if (ms === null) return
        await sleep(ms)
        await route.fulfill({ contentType: 'text/css', body: '@font-face{font-family:Anton;src:local("DejaVu Sans Mono"),local("Courier New");font-display:swap}' }).catch(() => {})
      })
      await page.reload({ waitUntil: 'commit' })
      return until(page, () => document.querySelector('.ls-poster .line .wd'), null, 4000)
    }
    const sizes = () => page.evaluate(() => [...document.querySelectorAll('.ls-poster .line:not(.out) .lr')].map((r) => Math.round(parseFloat(r.style.fontSize))))
    const arrived = () => until(page, () => [...document.fonts].some((f) => f.family.includes('Anton') && f.status === 'loaded'), null, 6000)
    is('the app starts while Google Fonts does not answer', await load(null))
    await load(0); await arrived(); await sleep(200)
    const want = await sizes()
    await load(1200)
    const early = await sizes()
    await arrived(); await sleep(200)
    is('a late font changes the lyric sizes', JSON.stringify(early) !== JSON.stringify(want))
    is('and they end up as if it had been there from the start', await sizes(), want)
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await close()
  },
  // A timer left running while the app was closed, or the computer asleep: it
  // doesn't start the music by itself.
  async staleTimer() {
    const { page, errors, close } = await open({ paused: true })
    // Opens the app again with a running timer whose phase ends `ms` from now.
    const load = async (p, phase, ms) => {
      await ready(p)
      await p.evaluate(([phase, ms]) => localStorage.setItem('focus-timer', JSON.stringify({ preset: 0, phase, running: true, endAt: Date.now() + ms, left: 300000, done: 1, pauseOnBreak: true })), [phase, ms])
      await p.reload(); await ready(p)
    }
    const timer = () => page.evaluate(() => { const t = JSON.parse(localStorage.getItem('focus-timer')); return [t.phase, t.running, t.done] })
    const music = (p) => p.evaluate(() => [window.fake.st.paused, window.fake.sdk.includes('resume'), window.fake.calls.filter((c) => c.method === 'PUT' && c.path.startsWith('/me/player')).length])
    const quiet = [true, false, 0]
    await load(page, 'short', -3600e3); await sleep(2000)
    is('a break that ran out an hour ago starts no music', await music(page), quiet)
    is('and the timer is stopped', await timer(), ['focus', false, 1])
    await load(page, 'focus', -14 * 3600e3); await sleep(1500)
    is('a focus session left from yesterday is not counted or carried on', await timer(), ['focus', false, 1])
    await load(page, 'short', -1000); await sleep(2000)
    is('a break that ended during a reload moves on to focus', await timer(), ['focus', true, 1])
    is('without starting the music', await music(page), quiet)
    await load(page, 'short', 4000)
    is('a break that ends while the app is open starts it again', await until(page, () => !window.fake.st.paused, null, 7000))
    // The computer sleeps through a break.
    await load(page, 'short', 60000)
    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 3600e3 }); await sleep(1500)
    is('nor does waking up long after a break', [...(await music(page)), ...(await timer())], [...quiet, 'focus', false, 1])
    is('no errors with an old timer', errors, [])
    await close()
    const far = await open({ remote: { id: 'phone', name: 'Phone', type: 'Smartphone' }, latency: 1500 })
    await load(far.page, 'short', -3600e3); await sleep(3000)
    is('music on your phone stays on your phone', await far.page.evaluate(() => [window.fake.st.remote?.id, window.fake.calls.filter((c) => c.method === 'PUT').length]), ['phone', 0])
    await far.close()
  },
  // The note that the app can't play inside itself: it is for those who chose the app.
  async inAppNote() {
    const { page, close } = await open({ settings: { output: 'spotify' } })
    await ready(page)
    const cannot = () => { for (let i = 0; i < 3; i++) window.fake.fire('initialization_error', { message: 'no Widevine' }) } // (it tries again twice)
    await page.evaluate(cannot)
    await sleep(500)
    is('no note about the in-app player when the Spotify app is the output', await page.locator('.toast').count(), 0)
    await close()
    const app = await open({ settings: { output: 'app' }, paused: true })
    await ready(app.page)
    // (with no song in the in-app player, as where it can't play)
    await app.page.evaluate(() => { window.fake.st.active = false; window.fake.emit() })
    await app.page.evaluate(cannot)
    await until(app.page, () => document.querySelector('.toast')?.textContent.includes("Music can't play inside the app here"))
    is('the note stays when the app is the output, with a way out', await app.page.locator('.toast button.link').count(), 1)
    // Play pressed: it tries once more, which goes wrong again, and there is no other
    // device to play on. That note takes the first one's place.
    await app.page.clock.install()
    await app.page.evaluate(() => {
      window.fake.respond = (u) => (u.pathname === '/v1/me/player/devices' ? new Response('{"devices":[]}') : undefined)
      const { connect } = window.fake.Player.prototype
      window.fake.Player.prototype.connect = function () { setTimeout(() => this.fire('initialization_error', { message: 'no Widevine' }), 50); return connect.call(this) }
    })
    await app.page.keyboard.press(' ')
    await app.page.clock.runFor(1500)
    const later = () => document.querySelector('.toast')?.textContent.includes('or open the Spotify app')
    is('play with no device to play on says so', await until(app.page, later, null, 4000))
    await app.page.clock.fastForward(10000); await sleep(150)
    is('and that note stays too, with the way out', [await app.page.evaluate(later), await app.page.locator('.toast button.link').count()], [true, 1])
    await app.close()
  },
  // The saved login has run out and the login server is slow: the window isn't left empty.
  async slowLogin() {
    const { page, url, errors, close } = await open()
    await ready(page)
    // From the next load on, the login server answers after `ms` with `status`, or never.
    await page.addInitScript(() => {
      const how = JSON.parse(sessionStorage.getItem('login-server') || 'null')
      if (!how) return
      const [ms, status] = how
      window.seen = {}
      new MutationObserver(() => { for (const x of ['#aes', '.login']) if (document.querySelector(x)) window.seen[x] = true }).observe(document, { childList: true, subtree: true })
      window.fake.respond = (u) => u.hostname !== 'accounts.spotify.com' ? undefined : new Promise((r) => {
        if (ms !== null) setTimeout(() => r(new Response(JSON.stringify(status === 200 ? { access_token: 'new', expires_in: 3600 } : { error: 'invalid_grant' }), { status })), ms)
      })
    })
    const server = (ms, status) => page.evaluate((how) => {
      sessionStorage.setItem('login-server', how)
      localStorage.setItem('sp-token', JSON.stringify({ access_token: 'old', refresh_token: 'r', expires_at: 0 }))
    }, JSON.stringify([ms, status]))
    const load = async (ms, status = 200) => { await server(ms, status); await page.reload() }
    const shows = (sel) => until(page, (sel) => document.querySelector(sel), sel, 5000)
    const seen = () => page.evaluate(() => Object.keys(window.seen))
    await load(null)
    is('the player is on screen although the login server never answers', await shows('#aes'))
    await load(2500)
    await shows('#aes')
    is('when the answer comes after all, the songs follow', await ready(page))
    await load(100, 400)
    await shows('.login'); await sleep(1500)
    is('a login refused at once goes straight to the login screen', await seen(), ['.login'])
    await load(2500, 400)
    is('one refused late ends on the login screen too', await shows('.login'))
    // Back from Spotify's login page: it waits for the new login, however long that takes.
    await server(1800, 200)
    await page.evaluate(() => { localStorage.removeItem('sp-token'); sessionStorage.setItem('sp-state', 'x'); sessionStorage.setItem('sp-verifier', 'v') })
    await page.goto(`${url}/callback?code=c&state=x`)
    await shows('#aes')
    is('logging in with a slow answer goes straight to the player', await seen(), ['#aes'])
    // (the request that was refused late has no one left to tell)
    is('no errors with a slow login server', errors.filter((e) => !/Not logged in/.test(e)), [])
    await close()
  },
  // The web page open in two tabs: a change in one keeps what was changed in the other.
  async twoTabsSettings() {
    const { page: a, ctx, url, errors, close } = await open({ settings: { mode: 'aes' } })
    await ready(a)
    const b = await ctx.newPage()
    b.on('pageerror', (e) => errors.push(e.message))
    await b.addInitScript({ content: FAKE })
    await b.goto(url); await ready(b)
    const stored = (key, ...names) => a.evaluate(([key, names]) => { const o = JSON.parse(localStorage.getItem(key) || '{}'); return names.map((n) => o[n]) }, [key, names])
    const press = async (p, k) => { await p.keyboard.press(k); await sleep(200) }
    await press(a, 'f'); await press(b, 'h')
    is('hiding the songs in one tab keeps the mode chosen in the other', await stored('player-settings', 'mode', 'songs'), ['foc', false])
    await press(a, 't'); await press(b, 'f')
    await b.fill('#focus-task', 'read'); await sleep(200)
    is('a task typed in one tab keeps the timer started in the other', await stored('focus-timer', 'running', 'task'), [true, 'read'])
    await b.getByLabel('Skip to next phase').click(); await sleep(200)
    is('and a timer button leaves one tab’s whole timer, not a mix of both', await stored('focus-timer', 'phase', 'running', 'left', 'task'), ['short', false, 300000, 'read'])
    is('no errors with two tabs', errors, [])
    await close()
  },
  // The next start shows the playlists and songs of last time while Spotify is asked.
  async nextStart() {
    const { page, errors, close } = await open({ settings: { playlist: 'p1' } })
    // On the next loads: requests whose path has `hold` in it wait for letGo(), and
    // `change` runs in the pretend Spotify. Everything the song list shows is noted.
    await page.addInitScript(() => {
      const { hold, change } = JSON.parse(sessionStorage.getItem('next') || '{}'), f = window.fetch
      const go = new Promise((r) => { window.letGo = r })
      window.fetch = async (...a) => { if (hold && String(a[0]).includes(hold)) await go; return f(...a) }
      if (change) new Function(change)()
      window.seen = []
      // Is the playing song in sight? `inSight`: how many songs were drawn when it first was.
      window.sees = () => { const [l, on] = ['.list', '.list .row.on'].map((x) => document.querySelector(x)?.getBoundingClientRect()); return Boolean(on) && on.top >= l.top && on.bottom <= l.bottom }
      new MutationObserver(() => {
        const l = document.querySelector('.list'), now = l && (l.innerText.includes('Loading') ? 'Loading' : l.querySelectorAll('.row').length)
        if (now !== null && now !== window.seen.at(-1)) window.seen.push(now)
        if (!window.inSight && window.sees()) window.inSight = now
      }).observe(document, { childList: true, subtree: true })
    })
    const kept = () => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('kept-songs')); return [JSON.parse(localStorage.getItem('kept-playlists'))?.length, s?.id, s?.version, s?.songs.length] })
    const saved = (...want) => until(page, (w) => { const s = JSON.parse(localStorage.getItem('kept-songs')); return s && w.every(([k, v]) => (k === 'n' ? s.songs.length : s[k]) === v) }, want, 4000)
    const again = async (next = {}) => { await page.evaluate((x) => sessionStorage.setItem('next', JSON.stringify(x)), next); await page.reload() }
    const rows = (n) => until(page, (n) => document.querySelectorAll('.list .row').length === n, n, 4000)
    const asked = () => page.evaluate(() => window.fake.calls.filter((c) => /\/items$|^\/me\/tracks$/.test(c.path)).length)
    const seen = () => page.evaluate(() => window.seen)

    await ready(page); await saved(['id', 'p1'], ['n', 60])
    // Looking into another playlist doesn't change which one is open.
    await page.keyboard.press('l'); await page.getByLabel('Open Gym').click()
    await until(page, () => document.querySelectorAll('.songs .song').length === 30); await sleep(1300)
    is('the playlists and the songs of the open one are kept', await kept(), [8, 'p1', 's1', 60])

    await again({ hold: '/me/playlists' })
    is('the next start shows them before Spotify has answered', [await rows(60), await page.locator('.pls button').count(), await page.locator('.pls button.on').innerText()], [true, 9, 'Morning coffee'])
    await page.evaluate(() => window.letGo()); await sleep(400)
    is('without “Loading songs…” or asking for the songs again', [(await seen()).includes('Loading'), await asked()], [false, 0])

    // The playing song is far down the list, and the in-app player takes its time.
    await again({ change: `(${() => {
      const { start, Player } = window.fake, { connect } = Player.prototype
      start(Array.from({ length: 60 }, (_, k) => `spotify:track:t${k + 7}`), 30, 'spotify:playlist:p1')
      Player.prototype.connect = async function () { await new Promise((r) => { window.connectNow = r }); return connect.call(this) }
    }})()` })
    await until(page, () => window.connectNow && window.inSight)
    is('a playing song far down the list is in sight before the rest is drawn', await page.evaluate(() => window.inSight), (n) => n > 30 && n < 60)
    await page.evaluate(() => window.connectNow())
    is('and is still there when the rest follows', [await rows(60), await page.evaluate(() => window.sees())], [true, true])

    await again({ hold: '/items', change: "Object.assign(window.fake.playlists[1], { snapshot_id: 'new', n: 80, first: 100 })" })
    await rows(60); await sleep(500)
    is('a playlist that changed shows the old songs until the new ones are there', await page.locator('.list .row').count(), 60)
    await page.evaluate(() => window.letGo())
    is('and then all of the new ones at once', [await rows(80), (await seen()).slice(-2)], [true, [60, 80]])
    is('which are kept from then on', await saved(['version', 'new'], ['n', 80]))

    await again({ change: "Object.assign(window.fake.playlists[1], { snapshot_id: 'newer' }); window.fake.respond = (u) => (/p1.items/.test(u.pathname) ? new Response('{}', { status: 403 }) : undefined)" })
    is('songs Spotify no longer shares go away', await until(page, () => document.querySelector('.blocked'), null, 4000))
    await sleep(200)
    is('and are not kept', await page.evaluate(() => localStorage.getItem('kept-songs')), null)
    await again({ change: 'window.fake.playlists.splice(1, 1)' })
    is('a playlist you deleted makes way for the first one', [await rows(12), await page.locator('.pls button.on').innerText()], [true, 'Late night drive'])
    await saved(['id', 'p0'])

    const odd = []
    for (const bad of ['{"id":"p0","version":"s0","songs":[{"uri":"x"}]}', '{"id":"p0","songs":7}', '[', 'null']) {
      await page.evaluate((bad) => { localStorage.setItem('kept-songs', bad); localStorage.setItem('kept-playlists', bad) }, bad)
      await again(); odd.push(await rows(12))
    }
    is('kept data that makes no sense does no harm', odd, [true, true, true, true])
    is('no errors at the next start', errors, [])
    await close()
  },
  // The same for Liked Songs, which have no version: their first page tells.
  async nextStartLiked() {
    const { page, errors, close } = await open({ liked: 130, settings: { playlist: 'liked' } })
    await page.addInitScript(() => {
      const f = window.fetch
      window.loading = 0
      window.fetch = async (...a) => { if (sessionStorage.hold && String(a[0]).includes('/me/tracks')) await new Promise((r) => { window.letGo = r }); return f(...a) }
      new MutationObserver(() => { if (document.querySelector('.list')?.innerText.includes('Loading')) window.loading++ }).observe(document, { childList: true, subtree: true })
    })
    const rows = (n) => until(page, (n) => document.querySelectorAll('.list .row').length === n, n, 4000)
    await ready(page); await rows(130)
    await until(page, () => localStorage.getItem('kept-songs'), null, 4000)
    await page.evaluate(() => { sessionStorage.hold = '1' })
    await page.reload()
    is('Liked Songs are there before Spotify has answered', [await rows(130), await page.evaluate(() => window.loading)], [true, 0])
    await page.evaluate(() => { delete sessionStorage.hold; window.letGo() }); await sleep(300)
    is('and only their first page is asked for', await page.evaluate(() => window.fake.calls.filter((c) => c.path === '/me/tracks').length), 1)
    // From Aesthetic to Focus and back.
    await page.evaluate(() => { sessionStorage.hold = '1' })
    await page.keyboard.press('f'); const focus = await page.locator('#foc .list .row').count() >= 60 && await rows(130)
    await page.keyboard.press('f'); const back = await page.locator('#aes .list .row').count() >= 60 && await rows(130)
    is('nor do they load again when you change screens', [focus, back, await page.evaluate(() => window.loading)], [true, true, 0])
    await page.keyboard.press('l'); await page.getByLabel('Open Liked Songs').click()
    is('or open them in the library', await until(page, () => document.querySelectorAll('.songs .song').length === 130, null, 4000))
    is('no errors with kept Liked Songs', errors, [])
    await close()
  },
  // What is kept belongs to one login, and must never get in the way of the login itself.
  async keptLogin() {
    const { page, url, errors, close } = await open()
    const kept = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('kept-')))
    const wait = () => until(page, () => localStorage.getItem('kept-songs') && localStorage.getItem('kept-playlists'), null, 5000)
    await page.addInitScript(() => {
      if (sessionStorage.refuse) window.fake.respond = (u) => (u.hostname === 'accounts.spotify.com' ? new Response('{"error":"invalid_grant"}', { status: 400 }) : undefined)
    })
    await ready(page); await wait()
    await page.getByRole('button', { name: 'Style', exact: true }).click()
    // Another playlist is still on its way when you log out.
    await page.evaluate(() => [...document.querySelectorAll('.pls button')].find((b) => b.textContent === 'Gym').click())
    await page.getByRole('button', { name: 'Log out' }).click()
    await sleep(1500)
    is('logging out leaves nothing of your playlists behind', await kept(), [])
    const token = (expires_at) => page.evaluate((expires_at) => localStorage.setItem('sp-token', JSON.stringify({ access_token: 'x', refresh_token: 'r', expires_at })), expires_at)
    await token(Date.now() + 3600e3)
    await page.reload(); await ready(page); await wait()
    await page.evaluate(() => { sessionStorage.refuse = '1' }); await token(0)
    await page.reload(); await until(page, () => document.querySelector('.login'))
    is('nor does a login that Spotify refuses', await kept(), [])
    // Someone else logs in here, without a logout before.
    await page.evaluate(() => {
      delete sessionStorage.refuse
      sessionStorage.setItem('sp-state', 'x'); sessionStorage.setItem('sp-verifier', 'v')
      localStorage.setItem('kept-playlists', JSON.stringify([{ id: 'theirs', uri: 'x', name: 'Not yours' }]))
    })
    await page.addInitScript(() => new MutationObserver(() => { if (document.querySelector('.pls')?.textContent.includes('Not yours')) window.wrong = true }).observe(document, { childList: true, subtree: true }))
    await page.goto(`${url}/callback?code=c&state=x`); await ready(page)
    is('a new login starts without what the last one had', await page.evaluate(() => Boolean(window.wrong)), false)
    // No room left: the login is still saved, and nothing breaks.
    await wait()
    await page.evaluate(() => {
      for (const k of ['kept-songs', 'kept-playlists']) localStorage.removeItem(k)
      let s = 'x'.repeat(1 << 22), n = 0
      while (s.length > 500) { try { localStorage.setItem(`full${n++}`, s) } catch { s = s.slice(s.length >> 1) } }
    })
    await token(0)
    await page.reload(); await ready(page); await sleep(1500)
    is('with the storage full the login still renews, and nothing is kept', [await page.evaluate(() => JSON.parse(localStorage.getItem('sp-token')).access_token.startsWith('fake-')), await kept()], [true, []])
    is('no errors around the login', errors.filter((e) => !/Not logged in/.test(e)), [])
    await close()
  },
  // Playlists changed in Spotify while the app is open: they are asked for again
  // when you come back to it, at most every few minutes.
  async playlistsAgain() {
    const { page, errors, close } = await open({ settings: { playlist: 'p0' } })
    // `window.desk` stands in for the desktop app's word that the window is back.
    await page.addInitScript(() => {
      const now = Date.now
      window.later = 0
      Date.now = () => now() + window.later
      if (sessionStorage.desk) { const told = []; window.desk = (v) => told.forEach((f) => f(v)); window.desktop = { onVisibility: (f) => { told.push(f); return () => {} } } }
      window.seen = []
      new MutationObserver(() => {
        const l = document.querySelector('.list'), is = l && (l.innerText.includes('Loading') ? 'Loading' : l.querySelectorAll('.row').length)
        if (is !== null && is !== window.seen.at(-1)) window.seen.push(is)
      }).observe(document, { childList: true, subtree: true })
    })
    await page.reload(); await ready(page)
    const asked = () => page.evaluate(() => window.fake.calls.filter((c) => c.path === '/me/playlists').length)
    const rows = (n) => until(page, (n) => document.querySelectorAll('.list .row').length === n, n, 4000)
    const pill = (name) => page.locator('.pls button', { hasText: name })
    const minutes = (n) => page.evaluate((n) => { window.later += n * 60e3 }, n)
    // (the two ways a browser tells that you are back)
    const back = (how = 'focus') => page.evaluate((how) => (how === 'focus' ? window : document).dispatchEvent(new Event(how)), how)
    const change = (i, n) => page.evaluate(([i, n]) => { Object.assign(window.fake.playlists[i], { n, snapshot_id: `n${n}` }) }, [i, n])
    const add = (id, name) => page.evaluate(([id, name]) => { window.fake.playlists.push({ id, uri: `spotify:playlist:${id}`, name, snapshot_id: id, images: [], owner: { id: 'me' }, items: { total: 3 }, n: 3, first: 0 }) }, [id, name])
    await rows(12)

    await change(0, 14); await add('p8', 'Made on the phone')
    await back(); await back('visibilitychange'); await sleep(300)
    is('just after they were loaded, coming back asks nothing', [await asked(), await page.locator('.list .row').count()], [1, 12])
    await minutes(3); await page.evaluate(() => { window.seen = [] }); await back()
    is('minutes later the open playlist shows the songs added elsewhere', await rows(14))
    is('without an empty list or “Loading songs…” on the way', await page.evaluate(() => window.seen), (s) => s.every((n) => n === 12 || n === 14))
    is('and a new playlist is in the bar', await pill('Made on the phone').count(), 1)

    await sleep(200)
    await page.evaluate(() => {
      window.drawn = 0
      const o = new MutationObserver((m) => { window.drawn += m.length })
      for (const x of ['.pls', '.list']) o.observe(document.querySelector(x), { childList: true, subtree: true, characterData: true })
    })
    await minutes(3); await back('visibilitychange'); await sleep(400)
    is('when nothing changed, nothing is redrawn', [await asked(), await page.evaluate(() => window.drawn)], [3, 0])

    // Without leaving the app: picking a playlist looks again too.
    await change(0, 15); await minutes(3)
    await pill('Morning coffee').click(); await rows(60); await sleep(300)
    await pill('Late night drive').click()
    is('a playlist opened again has what was added meanwhile', await rows(15))

    await add('p9', 'Newest'); await minutes(3); await page.keyboard.press('l')
    is('opening the library shows a playlist made meanwhile', await until(page, () => document.querySelector('.tileopen[title="Newest"]'), null, 4000))
    await page.keyboard.press('Escape')

    // A list Spotify doesn't share, which changes all the same (its own mixes do).
    await page.evaluate(() => { window.fake.respond = (u) => (/p7.items/.test(u.pathname) ? new Response('{}', { status: 403 }) : undefined) })
    await pill('Followed mix').click(); await until(page, () => document.querySelector('.blocked'))
    await change(7, 19); await minutes(3); await page.evaluate(() => { window.seen = [] }); await back()
    const times = () => page.evaluate(() => window.fake.calls.filter((c) => c.path === '/playlists/p7/items').length)
    await until(page, () => window.fake.calls.filter((c) => c.path === '/playlists/p7/items').length === 2, null, 4000); await sleep(300)
    is('a list Spotify doesn’t share keeps saying so while asked again', [await times(), await page.evaluate(() => window.seen.includes('Loading')), await page.locator('.blocked').count()], [2, false, 1])

    await page.evaluate(() => { window.fake.playlists.splice(7, 1); window.fake.offline = true })
    await minutes(3); await back(); await sleep(300)
    is('without a network the playlists stay', await pill('Followed mix').count(), 1)
    await page.evaluate(() => { window.fake.offline = false }); await back()
    is('and the next look asks again, where a deleted one makes way for the first', await until(page, () => document.querySelector('.pls button.on')?.textContent === 'Late night drive', null, 4000))
    is('no errors when the playlists are asked again', errors.filter((e) => !/status of 403|Failed to fetch/.test(e)), [])

    await page.evaluate(() => { sessionStorage.desk = '1' }); await page.reload(); await ready(page)
    const before = await asked()
    await add('p10', 'For the desktop'); await minutes(3); await page.evaluate(() => window.desk(false)); await sleep(300)
    is('the desktop app asks nothing when the window is put away', await asked(), before)
    await page.evaluate(() => window.desk(true))
    is('and looks again when it is back', await until(page, () => document.querySelector('.pls').textContent.includes('For the desktop'), null, 4000))
    await close()
  },
  // A long list from last time doesn't hold up the song and the player.
  async nextStartLong() {
    const { page, errors, close } = await open({ settings: { playlist: 'p2' } })
    const rows = () => page.locator('.list .row').count()
    await page.addInitScript(() => {
      window.most = 0
      new MutationObserver(() => { if (!window.fake.st.listed && !document.querySelector('.card:not(.empty)')) window.most = Math.max(window.most, document.querySelectorAll('.list .row').length) }).observe(document, { childList: true, subtree: true })
    })
    await ready(page); await until(page, () => localStorage.getItem('kept-songs'), null, 8000)
    await page.reload(); await ready(page)
    is('only the first songs are drawn before the player is there', await page.evaluate(() => window.most), (n) => n > 10 && n < 60)
    is('then the whole list follows', await until(page, () => document.querySelectorAll('.list .row').length === 500, null, 4000))
    await page.keyboard.press('f')
    is('its first songs are there at once on another screen', await rows(), (n) => n >= 60)
    is('and soon all of it', await until(page, () => document.querySelectorAll('.list .row').length === 500, null, 4000))
    is('no errors with a long list', errors, [])
    await close()
  },
  // Spotify failing for a moment is not Spotify saying no.
  async songsHiccup() {
    const { page, errors, close } = await open({ settings: { playlist: 'p0' } })
    await ready(page)
    // `fail` turns down requests for one list's songs. The long waits before the
    // next try are cut to a tenth, and noted in `waits`.
    await page.evaluate(() => {
      const later = window.setTimeout
      window.waits = []
      window.setTimeout = (f, ms, ...a) => { if (ms >= 5000) window.waits.push(ms); return later(f, ms >= 5000 ? ms / 10 : ms, ...a) }
      window.fail = (id, status, times = 1, offset = 0) => {
        window.asked = window.lost = 0; window.waits = []
        window.fake.respond = (u) => {
          if (u.pathname !== `/v1/playlists/${id}/items` || +u.searchParams.get('offset') !== offset) return
          if (window.asked++ < times) return new Response('{}', { status, headers: status === 429 ? { 'Retry-After': '60' } : {} })
        }
      }
      // The box, and the list getting shorter again, are noted as they happen.
      window.watch = () => {
        let most = 0
        window.box = false; window.shrank = false
        window.watching?.disconnect()
        window.watching = new MutationObserver(() => {
          const n = document.querySelectorAll('.list .row').length
          if (document.querySelector('.blocked')) window.box = true
          if (n < most) window.shrank = true
          most = Math.max(most, n)
        })
        window.watching.observe(document.querySelector('.queue'), { childList: true, subtree: true })
      }
    })
    const pick = async (name, ...how) => { await page.evaluate((how) => window.fail(...how), how); await page.locator('.pls button', { hasText: name }).click(); await page.evaluate(() => window.watch()) }
    const rows = (n) => until(page, (n) => document.querySelectorAll('.list .row').length === n, n, 5000)
    const seen = () => page.evaluate(() => [window.box, window.shrank])

    // (the list on screen until the new one is there goes first, so each one starts empty)
    await page.evaluate(() => window.fail('p1', 502))
    await page.locator('.pls button', { hasText: 'Morning coffee' }).click(); await page.evaluate(() => window.watch())
    is('one error from Spotify and the songs still arrive', await rows(60))
    is('without “didn’t share” on the way', (await seen())[0], false)

    await pick('Everything I like', 'p2', 502, 1, 50)
    is('an error further down the list is tried again too', await rows(500))
    is('and the songs already shown stay meanwhile', await seen(), [false, false])

    await pick('Gym', 'p3', 429)
    await until(page, () => window.waits.length, null, 3000); await sleep(100)
    is('when Spotify is busy, the app waits longer and keeps loading', [await page.evaluate(() => window.waits.filter((ms) => ms >= 30000)), await page.locator('.blocked').count()], [[30000], 0])

    await pick('Rainy days', 'p5', 500, 4)
    is('a list that keeps failing can still be played', await until(page, () => document.querySelector('.blocked button'), null, 5000))
    is('and is asked for ever less often', await page.evaluate(() => window.waits), [5000, 10000, 20000])
    is('until its songs arrive after all', await until(page, () => !document.querySelector('.blocked') && document.querySelector('.list .row'), null, 8000))

    await pick('Party', 'p6', 403, 99)
    await until(page, () => document.querySelector('.blocked')); await sleep(800)
    is('a list Spotify refuses is not asked for again', await page.evaluate(() => [window.asked, window.waits]), [1, []])
    is('no errors but the ones Spotify sent', errors.filter((e) => !/status of (403|429|50[02])/.test(e)), [])
    await close()
  },
  // The desktop app, hidden, asks once for a big buffer, which starts a clean-up
  // of what the screen leaves behind. A browser tab manages that by itself.
  async hiddenCleanUp() {
    const asked = async (app) => {
      const { page, errors, close } = await open()
      await page.clock.install()
      await page.addInitScript((app) => {
        window.big = []
        window.ArrayBuffer = class extends ArrayBuffer { constructor(n, ...r) { super(n, ...r); if (n >= 64 << 20) window.big.push(n >> 20) } }
        if (app) window.desktop = { onVisibility: (cb) => { (window.shows ||= new Set()).add(cb); return () => window.shows.delete(cb) } }
      }, app)
      await page.reload()
      await ready(page)
      const show = (vis) => page.evaluate(([app, vis]) => {
        if (app) return window.shows.forEach((cb) => cb(vis))
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (vis ? 'visible' : 'hidden') })
        document.dispatchEvent(new Event('visibilitychange'))
      }, [app, vis])
      const pass = async (ms) => { await page.clock.fastForward(ms); await sleep(150) }
      const big = () => page.evaluate(() => window.big)
      const seen = []
      await show(false); await pass(14000); await show(true); await pass(10000)
      seen.push(await big())
      await show(false); await pass(15500)
      seen.push(await page.evaluate(() => document.querySelector('.view').hidden), await big())
      await pass(3500)
      seen.push(await big())
      await pass(60000)
      seen.push(await big())
      await show(true); await show(false); await pass(15500); await show(true); await pass(10000)
      seen.push(await big())
      const out = { seen, errors: [...errors] }
      await close()
      return out
    }
    const app = await asked(true)
    is('a window hidden for a moment starts no clean-up', app.seen[0], [])
    is('nor does one just put out of sight', app.seen.slice(1, 3), [true, []])
    is('a few seconds later the desktop app asks for the clean-up', app.seen[3], [96])
    is('only once while it stays hidden', app.seen[4], [96])
    is('and not when it is back before that', app.seen[5], [96])
    const tab = await asked(false)
    is('a browser tab never asks', [tab.seen[1], tab.seen[4], tab.seen[5]], [true, [], []])
    is('no page errors while cleaning up', [...app.errors, ...tab.errors], [])
  },
  // Your own Spotify app: a mistyped Client ID is not swapped for the shared one.
  async ownClientId() {
    const { page, errors, close } = await open({ loggedIn: false })
    const good = 'abcdef0123456789abcdef0123456789', asked = []
    // (an empty answer keeps the login page where it is)
    await page.route('https://accounts.spotify.com/**', (route) => { asked.push(new URL(route.request().url()).searchParams.get('client_id')); return route.fulfill({ status: 204 }) })
    const saved = () => page.evaluate(() => localStorage.getItem('own-client-id'))
    const note = () => page.locator('.lbox .err').count()
    const field = page.getByLabel('Your Spotify Client ID')
    const connect = async () => { await page.getByRole('button', { name: 'Connect Spotify' }).click(); await sleep(300) }
    await page.evaluate((id) => localStorage.setItem('own-client-id', id), good)
    await page.reload()
    await page.getByRole('button', { name: 'Using your own Spotify app' }).click()
    await field.fill(good.slice(1)); await connect()
    is('a mistyped Client ID starts no login', asked, [])
    is('and a line says why', await note(), 1)
    is('the saved ID and what you typed stay', [await saved(), await field.inputValue()], [good, good.slice(1)])
    await field.fill(` ${good.toUpperCase()} `)
    is('the line goes once you change the text', await note(), 0)
    await connect()
    is('a good ID logs in with your app', [asked.splice(0), await saved()], [[good.toUpperCase()], good.toUpperCase()])
    await field.fill('abc'); await connect()
    await page.getByRole('button', { name: 'Use the shared one' }).click()
    is('going back to the shared one takes the line away', await note(), 0)
    await page.getByRole('button', { name: 'Use your own Spotify app' }).click()
    await field.fill('  '); await connect()
    is('an empty field means the shared one', [asked.length, asked[0] !== good && asked[0]?.length, await saved()], [1, 32, null])
    is('no errors on the login screen', errors, [])
    await close()
  },
})
