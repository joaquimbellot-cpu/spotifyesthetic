// Checks for one part of the app: see the end of dev/check.mjs.
export default ({ open, sleep, is, until, ready, apiCalls, few }) => {
  const PHONE = { id: 'phone', name: 'Phone', type: 'Smartphone' }
  // Answers 429 to the requests whose path starts with `path`, the first `times` of them.
  const limit = (page, { after, path = '', times = Infinity }) => page.evaluate(([after, path, times]) => {
    let n = 0
    window.fake.respond = (u) => (u.hostname === 'api.spotify.com' && u.pathname.startsWith(`/v1${path}`) && n++ < (times ?? Infinity)
      ? new Response('{}', { status: 429, headers: after ? { 'Retry-After': after } : {} }) : null)
  }, [after, path, times])
  const lift = (page) => page.evaluate(() => { window.fake.respond = null })
  const playing = (page) => until(page, () => document.querySelector('.card b')?.textContent === window.fake.track(+window.fake.cur().split(':t').pop()).name, null, 5000)

  return {
    // Spotify says "too many requests": the app has to ask less, not more.
    async rateLimit() {
      const polls = (after, said) => async () => {
        const { page, close } = await open({ remote: PHONE })
        await ready(page); await sleep(1500)
        await limit(page, { after })
        const n = await apiCalls(page, 'GET')
        await sleep(9000)
        is(`Spotify is busy (${said}): the requests don't pile up`, (await apiCalls(page, 'GET')) - n, (x) => x >= 2 && x <= 6)
        await lift(page)
        await page.evaluate(() => window.fake.skip(1))
        is(`and the screen catches up afterwards (${said})`, await playing(page))
        await close()
      }
      await few(3, [
        polls('2', 'it says how long'),
        polls('', 'it does not say how long'),
        async () => {
          const { page, close } = await open({ remote: PHONE })
          await ready(page); await sleep(600)
          await limit(page, { after: '1', path: '/me/player/next', times: 1 })
          const at = await page.evaluate(() => window.fake.st.i)
          await page.getByLabel('Next', { exact: true }).click()
          is('a button that Spotify was too busy for still works a moment later', await until(page, (i) => window.fake.st.i === i + 1, at, 4000))
          await sleep(1500)
          is('and only once', await page.evaluate(() => window.fake.st.i), at + 1)
          await limit(page, { after: '1', path: '/playlists/p1', times: 2 })
          await page.locator('.pls').getByText('Morning coffee').click()
          is('a playlist still loads when Spotify was busy', await until(page, () => document.querySelector('.list .row b')?.textContent === 'Velvet Static', null, 8000))
          await close()
        },
        async () => {
          const { page, close } = await open()
          await ready(page)
          await page.keyboard.press('l'); await page.fill('#libq', 'neon orchard')
          await page.locator('.songs .song').first().waitFor()
          await limit(page, { after: '8', path: '/me/player/play' })
          await page.locator('.songs .song').first().click()
          is('a button says so when Spotify stays busy', await until(page, () => /Spotify is busy/.test(document.querySelector('.toast')?.textContent), null, 14000))
          const n = await apiCalls(page, 'PUT', '/me/player/play')
          await lift(page); await sleep(3000)
          is('and does nothing any more after that', [n, await apiCalls(page, 'PUT', '/me/player/play')], [2, 2])
          await close()
        },
      ])
    },

    // Spotify never answers a request (after sleep or a change of network): the
    // app has to give up on it, or everything that waits for it freezes too.
    // (The time limits are made ten times shorter here.)
    async noAnswer() {
      const start = async (opt) => {
        const o = await open(opt)
        await ready(o.page); await sleep(600)
        await o.page.evaluate(() => {
          const real = AbortSignal.timeout.bind(AbortSignal)
          AbortSignal.timeout = (ms) => real(ms / 10)
          // An answer that comes after `ms`, or never, unless the app gives up first.
          window.later = (init, ms, body) => new Promise((yes, no) => {
            init.signal?.addEventListener('abort', () => no(init.signal.reason))
            if (ms) setTimeout(() => yes(new Response(JSON.stringify(body))), ms)
          })
          window.expire = () => localStorage.setItem('sp-token', JSON.stringify({ ...JSON.parse(localStorage.getItem('sp-token')), expires_at: 0 }))
        })
        return o
      }
      const token = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sp-token') || 'null')?.access_token)
      await few(3, [
        async () => {
          const { page, close } = await start({ remote: PHONE })
          const n = await page.evaluate(() => {
            let asked = 0
            window.fake.respond = (u, method, init) => (u.hostname === 'accounts.spotify.com' && !asked++ ? window.later(init) : null)
            window.expire()
            return window.fake.calls.filter((c) => c.host === 'api.spotify.com').length
          })
          is('a login renewal that gets no answer is tried again', await until(page, (n) => window.fake.calls.filter((c) => c.host === 'api.spotify.com').length > n + 1, n, 9000))
          await page.evaluate(() => window.fake.skip(1))
          is('the screen follows again', await playing(page))
          is('and you stay logged in', Boolean(await token(page)))
          await close()
        },
        async () => {
          const { page, close } = await start({ remote: PHONE })
          await page.evaluate(() => {
            window.fake.respond = (u, method, init) => (u.hostname === 'accounts.spotify.com'
              ? window.later(init, 2000, { access_token: 'slow', expires_in: 3600, refresh_token: 'r2' }) : null)
            window.expire()
          })
          is('a login renewal that takes 20 seconds is still used', await until(page, () => JSON.parse(localStorage.getItem('sp-token')).access_token === 'slow', null, 8000))
          await close()
        },
        async () => {
          const { page, close } = await start()
          await page.evaluate(() => {
            let asked = 0
            window.fake.respond = (u, method, init) => (method === 'POST' && u.pathname === '/v1/me/player/queue' && !asked++ ? window.later(init) : null)
          })
          // (the next song's note takes this one's place at once, so each is written down)
          await page.evaluate(() => { window.notes = ''; new MutationObserver(() => { window.notes += document.querySelector('.upnote.bad')?.textContent || '' }).observe(document.body, { childList: true, subtree: true }) })
          const row = (n) => page.locator('.list .rowwrap').nth(n)
          for (const n of [5, 9]) await row(n).locator('.add').dispatchEvent('click')
          is('a song that Spotify never answered for says it was not added', await until(page, () => /Couldn.t add .*internet connection/.test(window.notes), null, 6000))
          is('and the next song still gets added', await until(page, () => window.fake.st.queue.join() === 'spotify:track:t9', null, 3000))
          await page.evaluate(() => { window.fake.respond = (u, method, init) => (u.pathname === '/v1/me/player/play' ? window.later(init) : null) })
          await page.keyboard.press('l'); await page.fill('#libq', 'neon orchard')
          await page.locator('.songs .song').first().click()
          is('a button that gets no answer says so in plain words', await until(page, () => /Could not reach Spotify/.test(document.querySelector('.toast')?.textContent), null, 6000))
          await sleep(500)
          is('and does not ask for the song alone instead, which would stop the music after it', await apiCalls(page, 'PUT', '/me/player/play'), 1)
          await close()
        },
      ])
    },
  }
}
