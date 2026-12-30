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
    // t1 and t3 are saved. `slow` holds one kind of request back: how long, and
    // the status it ends with (a PUT that ends well still saves the song).
    await page.evaluate(() => {
      window.slow = {}
      window.fake.respond = (u, m) => {
        const key = u.pathname === '/v1/me/library/contains' ? 'ask' : u.pathname === '/v1/me/library' ? m : null, how = window.slow[key]
        if (!how) return
        const [ms, status = 200] = how, uri = u.searchParams.get('uris'), id = uri.split(':').pop()
        const then = JSON.stringify([window.fake.st.saved.has(id)]) // the answer is as of when it was asked
        if (status === 429) delete window.slow[key]
        return new Promise((r) => setTimeout(() => {
          window.done++
          if (key === 'PUT' && status === 200) window.fake.st.saved.add(id)
          r(new Response(key === 'ask' ? then : '{}', { status, headers: status === 429 ? { 'Retry-After': '1' } : {} }))
        }, ms))
      }
    })
    const slow = (x) => page.evaluate((x) => { window.slow = x; window.done = 0 }, x)
    // Until `n` requests held back are answered, and the app has had a moment with it.
    const answered = async (n) => { await until(page, (n) => window.done >= n, n); await sleep(300) }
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
    await slow({ ask: [500], PUT: [900, 500] })
    await go(1, 'Slow Elevator'); await press(); await answered(2)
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
    await slow({})
    await page.evaluate(() => { window.fake.offline = true })
    await press(); await sleep(300)
    is('a press without a network puts the heart back', await heart(), [true, true])
    is('and says why', await note(), "Couldn't remove “Glass Garden” from Liked Songs. Check your internet connection.")
    is('no errors from the heart', errors, [])
    await close()
  },
  // Something on screen breaks: only that part is rebuilt, and the music plays on.
  async screenCrash() {
    const { page, close } = await open()
    await ready(page)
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
    await page.evaluate(() => window.fake.fire('initialization_error', { message: 'no Widevine' }))
    await sleep(500)
    is('no note about the in-app player when the Spotify app is the output', await page.locator('.toast').count(), 0)
    await close()
    const app = await open({ settings: { output: 'app' } })
    await ready(app.page)
    await app.page.evaluate(() => window.fake.fire('initialization_error', { message: 'no Widevine' }))
    await until(app.page, () => document.querySelector('.toast')?.textContent.includes("Music can't play inside the app here"))
    is('the note stays when the app is the output, with a way out', await app.page.locator('.toast button.link').count(), 1)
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
  async twoTabs() {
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
})
