// Checks for one part of the app: see the end of dev/check.mjs.
import { readFileSync } from 'node:fs'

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

  // Counts the page requests of one list. All but its first page wait until `letGo`.
  const hold = (page, path) => page.evaluate((path) => {
    const real = window.realFetch ||= window.fetch
    const h = window.held = { asked: 0, waiting: [] }
    window.fetch = async (...a) => {
      const u = new URL(a[0], location.href)
      if (u.pathname === `/v1${path}` && (h.asked++, +u.searchParams.get('offset'))) await new Promise((r) => (h.open ? r() : h.waiting.push(r)))
      return real(...a)
    }
  }, path)
  const under = (page) => until(page, () => window.held.waiting.length === 3)
  const letGo = async (page) => {
    await page.evaluate(() => { window.held.open = true; window.held.waiting.forEach((r) => r()) })
    await sleep(800)
    return page.evaluate(() => window.held.asked)
  }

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

    // Spotify keeps refusing one kind of request: what plays on the phone still has to get through.
    async oneRefused() {
      const { page, close } = await open({ remote: PHONE })
      await ready(page); await sleep(1500)
      await limit(page, { after: '3', path: '/me/library/contains' })
      for (const n of ['first', 'second', 'third']) {
        await page.evaluate(() => window.fake.skip(1))
        is(`while only the heart is refused, the ${n} new song on the phone still shows`, await until(page, () => document.querySelector('.card b')?.textContent === window.fake.track(+window.fake.cur().split(':t').pop()).name, null, 12000))
      }
      await close()
    },

    // Several buttons pressed while Spotify is too busy: they have to arrive in the
    // order they were pressed, or the music ends up doing what you asked first.
    async busyOrder() {
      // Too busy for the next `ms`. The buttons it says yes to after that are in window.took.
      const busy = (page, ms, after = '1') => page.evaluate(([ms, after]) => {
        const end = performance.now() + ms
        window.took = []
        window.fake.respond = (u, method) => {
          if (u.hostname !== 'api.spotify.com') return null
          if (performance.now() < end) return new Response('{}', { status: 429, headers: { 'Retry-After': after } })
          if (method !== 'GET') window.took.push(u.searchParams.get('volume_percent') || u.pathname.split('/').pop())
          return null
        }
      }, [ms, after])
      const took = async (page, n) => { await until(page, (n) => window.took.length >= n, n, 9000); await sleep(150); return page.evaluate(() => window.took) }
      const start = async (opt) => { const o = await open({ remote: PHONE, ...opt }); await ready(o.page); await sleep(800); return o }
      const paused = (page) => page.evaluate(() => window.fake.st.paused)
      await few(4, [
        async () => {
          const { page, close } = await start()
          await busy(page, 3000)
          await page.keyboard.press('Space'); await sleep(700); await page.keyboard.press('Space')
          // ("player" is what starts the music again: it brings it to this app)
          is('pause and then play while Spotify is busy arrive in that order', await took(page, 2), ['pause', 'player'])
          is('so the music plays', await paused(page), false)
          await close()
        },
        async () => {
          const { page, close } = await start()
          const got = []
          for (let i = 0; i < 3; i++) {
            await busy(page, 1200)
            for (const v of ['20', '45', '80']) { await page.getByLabel('Volume', { exact: true }).fill(v); await sleep(300) }
            got.push((await took(page, 3)).join(' '))
          }
          is('the volume ends where you left it when Spotify was busy, every time', got, Array(3).fill('20 45 80'))
          await close()
        },
        async () => {
          const { page, close } = await start()
          await busy(page, 500, '8')
          await page.keyboard.press('Space'); await sleep(1500); await page.keyboard.press('Space')
          is('a button works at once when Spotify has time again, but after the one still waiting', [await until(page, () => window.took.length === 2, null, 4000), await took(page, 2)], [true, ['pause', 'player']])
          await close()
        },
        async () => {
          const { page, close } = await start({ settings: { output: 'spotify' } })
          await busy(page, 2000)
          await page.locator('.list .row').nth(4).dispatchEvent('click'); await sleep(500); await page.keyboard.press('Space')
          // (pause cancels a chosen song that is still on its way)
          is('choosing a song and then pause, on another device', await took(page, 1), ['pause'])
          is('so the music is paused', await paused(page))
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

    // The web version open in two tabs: both renew the login at the same moment,
    // and this Spotify takes each renewal key only once.
    async twoTabsLogin() {
      const fake = readFileSync(new URL('../fake-spotify.js', import.meta.url), 'utf8')
      const expire = () => localStorage.setItem('sp-token', JSON.stringify({ access_token: 'old', refresh_token: 'r', expires_at: 0 }))
      // Makes a tab ask what plays right now, as when you come back to it.
      const look = () => document.dispatchEvent(new Event('visibilitychange'))
      // `refusal` is how much longer the second tab's "no" takes, `yes` the first tab's new login.
      const run = async ({ yes = 0, refusal = 0, revoked = false }) => {
        const { page, ctx, url, close } = await open()
        const other = await ctx.newPage()
        await other.addInitScript({ content: `window.__fakeOptions={"loggedIn":false};\n${fake}` })
        await other.goto(url)
        const tabs = [page, other]
        await Promise.all(tabs.map((t) => ready(t)))
        let good = revoked ? 'none' : 'r', asked = 0, joined
        const both = new Promise((r) => { joined = r })
        await ctx.exposeFunction('spotifyRenew', async (sent) => {
          const second = ++asked === 2
          if (second) joined()
          const ok = sent === good
          if (ok) good = 'r2'
          // (held back until the other tab has asked too, if it is going to)
          await Promise.race([both, sleep(1500)])
          await sleep(ok ? yes : second ? refusal : 0)
          return ok ? [200, { access_token: 'new', refresh_token: 'r2', expires_in: 3600 }] : [400, { error: 'invalid_grant' }]
        })
        for (const tab of tabs) {
          await tab.evaluate(() => {
            window.fake.respond = (u, method, init) => (u.hostname === 'accounts.spotify.com'
              ? window.spotifyRenew(init.body.get('refresh_token')).then(([status, body]) => new Response(JSON.stringify(body), { status })) : null)
          })
        }
        await page.evaluate(expire)
        await Promise.all(tabs.map((t) => t.evaluate(look)))
        await sleep(3000)
        const seen = {
          kept: await page.evaluate(() => JSON.parse(localStorage.getItem('sp-token') || 'null')?.refresh_token ?? null),
          loginScreens: (await Promise.all(tabs.map((t) => t.locator('.login').count()))).join(),
          asked,
        }
        await close()
        return seen
      }
      await few(3, [
        async () => is('two tabs renewing together both stay logged in', await run({ refusal: 500 }), { kept: 'r2', loginScreens: '0,0', asked: 1 }),
        async () => is('also when the no would come before the yes', await run({ yes: 500 }), { kept: 'r2', loginScreens: '0,0', asked: 1 }),
        async () => {
          const seen = await run({ revoked: true, refusal: 500 })
          is('a login that Spotify really refuses shows the login screen in both tabs', [seen.kept, seen.loginScreens], [null, '1,1'])
        },
        async () => {
          const { page, close } = await open()
          await ready(page)
          // Another tab stores a newer login while this one's renewal is on its way.
          await page.evaluate(() => {
            window.fake.respond = (u) => {
              if (u.hostname !== 'accounts.spotify.com') return null
              localStorage.setItem('sp-token', JSON.stringify({ access_token: 'theirs', refresh_token: 'r2', expires_at: Date.now() + 3600e3 }))
              return new Response('{}', { status: 400 })
            }
          })
          await page.evaluate(expire)
          await page.evaluate(look)
          await sleep(1000)
          is('a no for a login that was renewed meanwhile does not log you out', [await page.evaluate(() => JSON.parse(localStorage.getItem('sp-token') || 'null')?.access_token), await page.locator('.login').count()], ['theirs', 0])
          await close()
        },
      ])
    },

    // A long list you leave before it has loaded is not fetched to the end.
    async leftLists() {
      const { page, errors, close } = await open({ playlists: [12, 500, 500], liked: 500, settings: { songsShrink: false } })
      await ready(page)
      const all = (rows) => until(page, (rows) => document.querySelectorAll(rows).length === 500, rows)
      const bar = (name) => page.locator('.pls').getByText(name).click()

      await hold(page, '/playlists/p1/items')
      await bar('Morning coffee'); await under(page); await bar('Late night drive')
      is('leaving a playlist in the side list stops its page requests', await letGo(page), 4)
      await bar('Morning coffee')
      is('going back to it loads all of it', await all('.list .row'))
      const n = await apiCalls(page, 'GET', '/playlists/p1/items')
      await bar('Late night drive'); await bar('Morning coffee'); await all('.list .row')
      is('a list that was loaded to the end is remembered', await apiCalls(page, 'GET', '/playlists/p1/items'), n)

      await hold(page, '/me/tracks')
      await bar('Liked Songs'); await under(page); await bar('Late night drive')
      is('the same for Liked Songs', await letGo(page), 4)
      await bar('Liked Songs')
      is('and all of them load when you come back', await all('.list .row'))

      await bar('Late night drive'); await page.keyboard.press('l')
      await hold(page, '/playlists/p2/items')
      await page.getByLabel('Open Everything I like').click(); await under(page); await page.getByLabel('Back').click()
      is('leaving a playlist in the library stops them too', await letGo(page), 4)
      await page.getByLabel('Open Everything I like').click()
      is('and it loads all of it when opened again', await all('.songs .song'))
      is('without errors', errors, [])
      await close()
    },

    // The playlist you play from is loaded to the end, also when you leave its list
    // early: Up next needs its order to tell a song lined up on a phone from the rest.
    async leftPlaying() {
      const run = async (what, leave) => {
        const { page, close } = await open({ playlists: [12, 60, 500], settings: { songsShrink: false } })
        await ready(page)
        await hold(page, '/playlists/p2/items')
        await leave(page)
        const asked = await letGo(page)
        await page.evaluate(() => { window.fake.st.queue.push('spotify:track:t900'); window.fake.emit() })
        await page.getByRole('tab', { name: /Up next/ }).click()
        await page.waitForSelector('.upn .row'); await sleep(300)
        const [mine, rest] = await page.evaluate(() => [900, 18].map((n) => window.fake.track(n).name))
        is(`${what}: all of it is loaded`, asked, 10)
        is('and Up next knows the song you lined up on a phone', await page.evaluate(() => [...document.querySelectorAll('.upn h3')].map((h) => `${h.textContent}: ${h.nextElementSibling.querySelector('b').textContent}`)), [`Lined up: ${mine}`, `From Everything I like: ${rest}`])
        await close()
      }
      await few(2, [
        () => run('playing from a long playlist, library closed early', async (page) => {
          await page.keyboard.press('l')
          await page.getByLabel('Open Everything I like').click(); await under(page)
          await page.locator('.songs .song').nth(3).click()
          await page.getByLabel('Close library').click()
        }),
        () => run('playing from a long playlist, another one clicked in the side list', async (page) => {
          await page.locator('.pls').getByText('Everything I like').click(); await under(page)
          await page.locator('.list .row').nth(3).click()
          await page.locator('.pls').getByText('Morning coffee').click()
        }),
      ])
    },

    // Spotify sends the browser back to /callback. Only a reply to a login that
    // this browser started (same state, same verifier) may be exchanged for a token.
    async loginCallback() {
      const back = async (search, stored = {}) => {
        const { page, close, url } = await open({ loggedIn: false })
        // Set up before the callback page loads, since that is when the app asks for the token.
        await page.addInitScript((stored) => {
          sessionStorage.clear()
          for (const [k, v] of Object.entries(stored)) sessionStorage.setItem(k, v)
          window.bodies = []
          window.fake.respond = (u, method, init) => {
            if (u.hostname === 'accounts.spotify.com') window.bodies.push(String(init.body))
            return null
          }
        }, stored)
        await page.goto(`${url}/callback${search}`)
        await sleep(800)
        const result = {
          bodies: await page.evaluate(() => window.bodies),
          token: await page.evaluate(() => JSON.parse(localStorage.getItem('sp-token') || 'null')?.access_token ?? null),
          error: await page.locator('.login .err').allInnerTexts(),
        }
        await close()
        return result
      }
      await few(3, [
        async () => {
          const r = await back('?code=ATTACKER_CODE')
          is('a code with no login started is refused, and nothing is exchanged', [r.bodies.length, r.token, r.error], [0, null, ['Login was interrupted, please try again.']])
        },
        async () => {
          const r = await back('?code=ATTACKER_CODE&state=x', { 'sp-verifier': 'v', 'sp-state': 's' })
          is('a code with a wrong state is refused, and nothing is exchanged', [r.bodies.length, r.token, r.error], [0, null, ['Login was interrupted, please try again.']])
        },
        async () => {
          const r = await back('?code=ATTACKER_CODE&state=s', { 'sp-state': 's' })
          is('a code and state with no verifier is refused, and nothing is exchanged', [r.bodies.length, r.error], [0, ['Login was interrupted, please try again.']])
        },
        async () => {
          const r = await back('?code=GOOD_CODE&state=s', { 'sp-verifier': 'v', 'sp-state': 's' })
          is('a reply to our own login is exchanged once, with its verifier', [r.bodies.length, r.bodies[0]?.includes('code_verifier=v'), r.bodies[0]?.includes('code=GOOD_CODE'), r.token?.startsWith('fake-'), r.error], [1, true, true, true, []])
        },
      ])
    },

    // Connect Spotify pressed twice opens two login pages (the desktop app opens a
    // browser tab for each press). Finishing the first one must still log you in.
    // The login is being renewed when you log out: the answer must not bring it back.
    async logoutWhileRenewing() {
      const { page, close } = await open()
      await ready(page)
      await page.evaluate(() => {
        const real = window.fetch
        window.fetch = async (u, o) => { if (String(u).includes('accounts.spotify.com')) { window.renewing = true; await sleep(2500) } return real(u, o) }
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
        localStorage.setItem('sp-token', JSON.stringify({ ...JSON.parse(localStorage.getItem('sp-token')), expires_at: 1 }))
      })
      await until(page, () => window.renewing)
      await page.getByRole('button', { name: 'Style', exact: true }).click()
      await page.getByRole('button', { name: 'Log out' }).click()
      const left = () => page.evaluate(() => [document.body.innerText.includes('Connect Spotify'), localStorage.getItem('sp-token')])
      await sleep(200)
      is('logging out works while the login is being renewed', await left(), [true, null])
      await sleep(3500)
      is('and the late answer does not log you in again', await left(), [true, null])
      await close()
    },
    async loginTwice() {
      const { page, close, url } = await open({ loggedIn: false })
      const asked = []
      page.on('request', (r) => { if (r.url().startsWith('https://accounts.spotify.com/authorize')) asked.push(new URL(r.url()).searchParams.get('state')) })
      // (the harness refuses the page change to Spotify, so the app is opened again between the presses)
      await page.waitForSelector('.chip.sp')
      await page.evaluate(() => document.querySelector('.chip.sp').click())
      await sleep(400)
      await page.goto(url)
      await page.locator('.chip.sp').click()
      await sleep(400)
      is('pressing Connect twice asks Spotify with the same login state', [asked.length, new Set(asked).size], [2, 1])
      await page.goto(`${url}/callback?code=GOOD_CODE&state=${asked[0]}`)
      await sleep(800)
      is('finishing the first login page still logs you in', [await page.evaluate(() => Boolean(localStorage.getItem('sp-token'))), await page.locator('.login .err').count()], [true, 0])
      await close()
    },

    // An album of more than 50 songs: Spotify sends them in pages, and all of
    // them have to be shown, counted and shuffled. (With longAlbums the fake
    // album has 80 songs; a short one still comes in one request.)
    async albumPages() {
      const SONGS = '.songs .song'
      const albumPage = async (opt) => {
        const o = await open(opt)
        await ready(o.page)
        await o.page.keyboard.press('l'); await o.page.fill('#libq', 'slow elevator'); await sleep(900)
        await o.page.getByLabel(/^Open .* LP$/).first().click()
        await o.page.waitForSelector(SONGS, { timeout: 8000 })
        return o
      }
      const long = await albumPage({ longAlbums: true })
      is('an album of 80 songs shows all 80', await until(long.page, (s) => document.querySelectorAll(s).length === 80, SONGS, 8000))
      is('and says so', await long.page.evaluate(() => /· 80 songs/.test(document.querySelector('.dhead')?.textContent)))
      is('it takes two requests for the songs', await apiCalls(long.page, 'GET', '/albums/'), 2)
      await long.page.evaluate(() => { Math.random = () => 0.99 })
      await long.page.locator('.dhead').getByRole('button', { name: 'Shuffle', exact: true }).click()
      is('shuffle can start at the 80th song', await until(long.page, () => window.fake.st.i === 79, null, 6000))
      await long.close()

      const short = await albumPage({})
      is('an album of 10 songs shows 10 and asks once', [await short.page.locator(SONGS).count(), await apiCalls(short.page, 'GET', '/albums/')], [10, 1])
      await short.close()
    },

    // Up next goes by the album's or playlist's own order. A list that stops at
    // the first 50 songs, or is from before an edit, makes ordinary songs look
    // lined up by hand, or goes on past the end.
    async upNextLongAlbum() {
      const { page, close } = await open({ longAlbums: true })
      await ready(page)
      const name = (k) => page.evaluate((k) => window.fake.track(3 + (k - 1) * 40).name, k)
      const play = (k) => page.evaluate((k) => window.fetch('https://api.spotify.com/v1/me/player/play', { method: 'PUT', body: JSON.stringify({ context_uri: 'spotify:album:al3', offset: { position: k - 1 } }) }), k)
      const first = async (k) => until(page, (n) => document.querySelector('.upn .row b')?.textContent === n, await name(k), 5000)
      const lined = () => page.locator('.upn h3', { hasText: 'Lined up' }).count()
      const shown = async () => {
        const rows = await page.locator('.upn .row b').allInnerTexts()
        return [rows.length, rows.at(-1), await lined(), await page.locator('.upn .fin').allInnerTexts()]
      }
      await play(45)
      await page.getByRole('tab', { name: /Up next/ }).click()
      await first(46); await sleep(1500)
      is('on song 45 of 80 the album goes on, with no end announced', await shown(), [20, await name(65), 0, []])
      await play(60)
      await first(61); await sleep(1500)
      await page.keyboard.press('ArrowRight')
      await first(62); await sleep(1500)
      is('near the end the rest is not lined up, and stops at the last song', await shown(), [19, await name(80), 0, ['The album ends here.']])
      is('the album’s songs are asked for once', await apiCalls(page, 'GET', '/albums/'), 2)
      await close()
    },

    // While a song repeats, Spotify lists only that song. That says nothing about the lined up ones.
    async upNextRepeat() {
      const { page, close } = await open({ playlists: [12], position: 4000, index: 1, latency: 150, settings: { songsShrink: false } })
      await ready(page); await sleep(500)
      const plus = (n) => page.locator('.list .rowwrap').nth(n).locator('.add').dispatchEvent('click')
      const repeat = () => page.locator('.ctl .mode').nth(1).dispatchEvent('click')
      const names = () => page.locator('.upn .row b').allInnerTexts()
      await plus(5); await sleep(400); await plus(9); await sleep(600)
      await page.getByRole('tab', { name: /Up next/ }).click(); await page.waitForSelector('.upn .row'); await sleep(900)
      const [out, stays] = await names()
      await page.getByLabel(`Remove ${out} from Up next`).first().dispatchEvent('click'); await sleep(6500)
      await repeat(); await sleep(500); await repeat(); await sleep(2500)
      is('while the song repeats, the lined up one still shows', await names(), [stays])
      await page.evaluate(() => { window.most = 0; setInterval(() => { const n = {}; document.querySelectorAll('.upn .row b').forEach((b) => { n[b.textContent] = (n[b.textContent] || 0) + 1; window.most = Math.max(window.most, n[b.textContent]) }) }, 20) })
      await repeat(); await sleep(4500)
      is('and after that too, without the one taken out', [(await names())[0], await page.locator('.qtabs i').innerText()], [stays, '1'])
      is('the repeated song is not listed 20 times', await page.evaluate(() => window.most), (x) => x <= 2)
      await page.keyboard.press('ArrowRight')
      is('Next plays the one that stayed', await until(page, (n) => document.querySelector('.bar .mid b').textContent.startsWith(n), stays, 4000))
      await close()
    },

    async upNextEditedPlaylist() {
      const { page, close } = await open({ playlists: [12, 8] })
      // The list of your playlists only gets through later, when one of them has
      // already been opened (from search) and then changed.
      await page.addInitScript(() => { window.fake.respond = (u) => (u.pathname === '/v1/me/playlists' ? new Response('{}', { status: 500 }) : null) })
      await page.reload()
      await until(page, () => window.fake.st.listed)
      await page.keyboard.press('l'); await page.fill('#libq', 'morning coffee')
      await page.getByLabel('Open Morning coffee').click()
      await until(page, () => document.querySelectorAll('.songs .song').length === 8)
      await page.getByLabel('Back').click(); await page.keyboard.press('Escape')
      await page.evaluate(() => {
        Object.assign(window.fake.playlists[1], { n: 9, snapshot_id: 'edited' })
        window.fake.respond = null
        window.dispatchEvent(new Event('online'))
      })
      await until(page, () => document.querySelector('.pls')?.textContent.includes('Morning coffee'))
      await page.evaluate(() => window.fake.start(Array.from({ length: 9 }, (_, k) => `spotify:track:t${7 + k}`), 1, 'spotify:playlist:p1'))
      await page.getByRole('tab', { name: /Up next/ }).click()
      await page.waitForSelector('.upn .row'); await sleep(1500)
      is('a song added to a playlist elsewhere does not turn the others into lined up ones', [await page.locator('.upn h3', { hasText: 'Lined up' }).count(), await page.locator('.upn .row b').count()], [0, 8])
      await close()
    },

    // More than 50 playlists come in pages. The ones after the first are asked for
    // together, and the bar still shows every playlist in Spotify's order.
    async playlistPages() {
      // `answer` stands in for Spotify's answers about the playlists, from the start.
      // `sent(offset, total)` is such an answer: one page of them.
      const start = async (n, answer) => {
        const o = await open({ playlists: Array(n).fill(12) })
        await o.page.addInitScript(`const sent = (offset, total = window.fake.playlists.length) => new Response(JSON.stringify({ items: window.fake.playlists.slice(offset, offset + 50), total, next: offset + 50 < window.fake.playlists.length ? 'more' : null }))
          window.fake.respond = (u) => (u.pathname === '/v1/me/playlists' ? (${answer})(+u.searchParams.get('offset')) : null)`)
        await o.page.reload()
        return o
      }
      const asked = (page) => apiCalls(page, 'GET', '/me/playlists')
      const whole = async (page) => {
        await until(page, () => document.querySelectorAll('.pls button').length === window.fake.playlists.length + 1, null, 8000)
        return page.evaluate(() => {
          const names = [...document.querySelectorAll('.pls button')].map((b) => b.textContent)
          return names.join('|') === ['Liked Songs', ...window.fake.playlists.map((p) => p.name)].join('|')
        })
      }
      await few(3, [
        async () => {
          const { page, close } = await start(230, `(offset) => offset ? new Promise((go) => (window.held ||= []).push(() => go(sent(offset)))) : null`)
          await until(page, () => window.held?.length === 3)
          await sleep(300)
          is('the later pages of your playlists are asked for together, three at a time', await asked(page), 4)
          // (the last one asked is answered first)
          for (let i = 0; i < 4; i++) {
            await page.evaluate(() => window.held.pop()?.())
            await sleep(150)
          }
          is('the bar shows all of them in Spotify’s order', await whole(page))
          is('with one request for each page', await asked(page), 5)
          await close()
        },
        async () => {
          const { page, close } = await start(130, `(offset) => offset === 50 && !window.failed ? (window.failed = true, new Response('{}', { status: 500 })) : null`)
          is('a page that fails is asked for again, and none goes missing', await whole(page))
          await close()
        },
        async () => {
          // (the first answer counts only 50, as if the others were made just after it)
          const { page, close } = await start(120, `(offset) => offset ? null : sent(0, 50)`)
          is('playlists made while they were loading are shown too', await whole(page))
          await close()
        },
      ])
    },

    // Two copies of one song (a single and its album, or twice in a playlist):
    // taking one out must not skip the other when you choose it yourself.
    async upNextSameName() {
      const start = async () => {
        const o = await open({ names: { 8: 'Slow Elevator' } }) // t8 is now like t3, same artist too
        await ready(o.page); await o.page.mouse.move(150, 420); await sleep(600)
        return o
      }
      const row = (page, n) => page.locator('.list .rowwrap').nth(n)
      const upTab = async (page) => { await page.getByRole('tab', { name: /Up next/ }).click(); await page.waitForSelector('.upn .row'); await sleep(900) }
      const listTab = (page) => page.getByRole('tab', { name: 'Playlist' }).click()
      const out = (page, name) => page.getByLabel(`Remove ${name} from Up next`).last().dispatchEvent('click')
      const on = (page, i) => until(page, (i) => window.fake.cur() === `spotify:track:t${i}`, i, 3000)
      const state = (page) => page.evaluate(() => [window.fake.cur().split(':').pop(), window.fake.sdk.filter((c) => c === 'next').length,
        window.fake.calls.filter((c) => c.path === '/me/player/next').length])
      await few(3, [
        async () => {
          const { page, close } = await start()
          await upTab(page); await out(page, 'Slow Elevator'); await listTab(page) // the later one, t8
          await row(page, 3).locator('.row').click(); await on(page, 3); await sleep(1500)
          is('a song you choose plays when another copy of it was taken out', await state(page), ['t3', 0, 0])
          await page.evaluate(() => window.fake.skip(4)); await on(page, 7); await sleep(400)
          await page.keyboard.press('ArrowRight')
          is('and the copy you took out is still skipped later', await on(page, 9))
          await close()
        },
        async () => {
          const { page, close } = await start()
          await row(page, 8).locator('.add').dispatchEvent('click'); await sleep(600)
          await upTab(page); await page.getByLabel('Remove Slow Elevator from Up next').first().dispatchEvent('click'); await listTab(page)
          await row(page, 3).locator('.row').click(); await on(page, 3); await sleep(1500)
          is('also when the copy taken out was one you lined up', await state(page), ['t3', 0, 0])
          await page.keyboard.press('ArrowRight'); await on(page, 4); await sleep(800)
          is('which is then skipped when its turn comes', await state(page), ['t4', 2, 0])
          await close()
        },
        async () => {
          const { page, close } = await start()
          await row(page, 0).locator('.row').click(); await sleep(1500) // the song playing, from the start
          await page.keyboard.press('ArrowRight'); await on(page, 1); await sleep(400)
          await row(page, 0).locator('.add').dispatchEvent('click'); await sleep(600)
          await upTab(page); await page.getByLabel('Remove Paper Lanterns from Up next').first().dispatchEvent('click'); await sleep(200)
          await page.keyboard.press('ArrowRight')
          is('a song chosen earlier and taken out afterwards is skipped', await on(page, 2))
          await close()
        },
      ])
    },
  }
}
