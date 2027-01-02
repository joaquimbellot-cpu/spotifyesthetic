// Checks for one part of the app: see the end of dev/check.mjs.
export default ({ open, sleep, is, until, ready, few }) => {
  // A song plays here and the in-app player drops out, as when the network goes
  // for a moment: its state is gone and Spotify no longer lists it. In the page,
  // `drop()` makes that happen, `player` is the in-app player, `plays` counts the
  // times Spotify was asked to carry on here, and `bad(what, count)` makes that
  // many answers to one kind of question fail.
  const dropped = async (opt) => {
    const h = await open({ position: 60000, ...opt })
    await ready(h.page)
    await until(h.page, () => window.fake.position() > 60000 && document.querySelector('[aria-label="Pause"]'))
    await h.page.evaluate(() => {
      const f = window.fake, failing = {}, state = f.Player.prototype.state
      f.Player.prototype.state = function () { window.player = this; return state.call(this) }
      f.emit()
      window.plays = 0
      window.bad = (what, count) => { failing[what] = count }
      f.respond = (u, method, init) => {
        if (u.pathname !== '/v1/me/player') return null
        if (method === 'PUT' && JSON.parse(init.body).play) window.plays++
        if (!(failing[method]-- > 0)) return null
        window.failed?.(method)
        return new Response('{"error":{"status":502,"message":"Bad gateway"}}', { status: 502 })
      }
      window.drop = () => { f.setPos(f.position()); Object.assign(f.st, { paused: true, active: false, listed: false }); f.emit(); window.player.fire('not_ready', {}) }
    })
    return h
  }
  // Opens with the first song of a playlist loaded. `window.answer` is what Spotify
  // does when it is asked to play a song (null: just play it), `asked` counts those.
  const asking = async (opt, answer) => {
    const h = await open({ position: 60000, ...opt })
    await ready(h.page)
    await until(h.page, (name) => document.querySelector(`[aria-label="${name}"]`), opt.paused ? 'Play' : 'Pause')
    await h.page.evaluate(() => {
      window.asked = 0
      window.say = (status, headers) => new Response(status === 204 ? null : `{"error":{"status":${status},"message":"Spotify said ${status}"}}`, { status, headers })
      window.fake.respond = (u) => (u.pathname === '/v1/me/player/play' ? (window.asked++, window.answer?.() ?? null) : null)
    })
    await h.page.evaluate(answer)
    return { ...h, click: (n) => h.page.locator('.list .row').nth(n).dispatchEvent('click'), now: () => h.page.evaluate(() => [window.fake.cur(), window.fake.st.paused, window.fake.sdk.filter((x) => x === 'resume').length]) }
  }
  const playing = (page, ms) => until(page, () => !window.fake.st.paused && document.querySelector('[aria-label="Pause"]'), null, ms)
  // A playlist plays and the search shows "Copper Sky". `window.fail(u, body)` says
  // what goes wrong with a request (nothing: Spotify does it), `window.puts`
  // keeps what each request to play asked for.
  const searching = async (fail) => {
    const h = await open({ position: 60000 })
    await ready(h.page)
    await until(h.page, () => document.querySelector('[aria-label="Pause"]'))
    await h.page.keyboard.press('l')
    await h.page.fill('#libq', 'copper sky')
    await h.page.locator('.songs .song').first().waitFor()
    await h.page.evaluate(() => {
      window.puts = []
      window.say = (status) => new Response(`{"error":{"status":${status},"message":"Spotify said ${status}"}}`, { status })
      window.fake.respond = (u, method, init) => {
        const body = u.pathname === '/v1/me/player/play' ? JSON.parse(init.body) : null
        if (body) window.puts.push(body.context_uri || body.uris.join())
        return window.fail?.(u, body) ?? null
      }
    })
    await h.page.evaluate(fail)
    return { ...h, pick: (n) => h.page.locator('.songs .song').nth(n).dispatchEvent('click'), now: () => h.page.evaluate(() => [window.fake.st.context, window.fake.cur(), window.fake.st.paused, window.puts]) }
  }

  // The app opens while Spotify's player can't be loaded yet. `connect()` lets it,
  // `sent` are the requests that start music, as [what, song or place in the list],
  // and `now()` is [song, paused, sent]. With `nothing` Spotify has no song to carry on with.
  const connecting = async ({ nothing, ...opt }) => {
    const h = await open({ sdkDown: true, playing: !nothing, ...opt })
    await until(h.page, () => document.querySelectorAll('.list .row').length > 8)
    await h.page.evaluate((nothing) => {
      window.sent = []
      window.fake.respond = (u, method, init) => {
        const body = init.body ? JSON.parse(init.body) : {}
        if (u.pathname === '/v1/me/player/play') window.sent.push(['play', body.offset?.uri?.split(':')[2] || body.context_uri || null])
        if (u.pathname !== '/v1/me/player' || !body.play) return null
        window.sent.push(['carry on'])
        return nothing && !window.fake.st.uris.length ? new Response('{"error":{"status":404,"message":"Device not found"}}', { status: 404 }) : null
      }
    }, nothing)
    return {
      ...h,
      click: (n) => h.page.locator('.list .row').nth(n).dispatchEvent('click'),
      press: (name) => h.page.locator(`[aria-label="${name}"]`).first().dispatchEvent('click'),
      connect: async () => {
        h.setSdkDown(false)
        await h.page.evaluate(() => window.dispatchEvent(new Event('online')))
        await until(h.page, () => window.fake.st.listed)
        await sleep(2000)
      },
      now: () => h.page.evaluate(() => [window.fake.cur()?.split(':')[2] ?? null, window.fake.st.paused, window.sent]),
    }
  }

  // Spotify's player script, asked for in the order of `answers`: 'hang' leaves the
  // request open until `late(n)`, anything else is sent back instead of the script.
  // `ran` in the page keeps which of them ran, `made` counts the players.
  const loading = async (...answers) => {
    const h = await open()
    const asked = [], held = []
    const script = (n) => `(window.ran ||= []).push(${n});window.Spotify={Player:class extends window.fake.Player{constructor(o){super(o);window.made=(window.made||0)+1}}};window.onSpotifyWebPlaybackSDKReady()`
    // (the limit on the download shortened, so this doesn't take half a minute)
    await h.page.addInitScript(() => { const wait = window.setTimeout; window.setTimeout = (fn, ms, ...a) => wait(fn, ms >= 20000 ? ms / 20 : ms, ...a) })
    await h.page.route('https://sdk.scdn.co/**', (route) => {
      const n = asked.push(new URL(route.request().url()).search), body = answers[n - 1]
      const give = (text) => route.fulfill({ contentType: 'text/javascript', body: text })
      if (body === 'hang') held[n] = () => give(script(n))
      else return give(body ?? script(n))
    })
    await h.page.reload({ waitUntil: 'domcontentloaded' }) // (a script that hangs holds up the rest)
    return {
      ...h, asked,
      late: async (n) => { await held[n]?.(); await sleep(300) },
      again: async () => { for (let i = 0; i < 180 && asked.length < 2; i++) await sleep(50) },
      listed: () => until(h.page, () => window.fake.st.listed, null, 9000),
      seen: () => h.page.evaluate(() => [window.ran, window.made]),
    }
  }

  // The app is this computer's player and the Spotify app is open next to it, idle
  // ('pc'; not with `alone`). `sent` are the requests that start music, as [what, device].
  const besideSpotify = async ({ alone, ...opt } = {}) => {
    const h = await open({ position: 5000, ...opt })
    await ready(h.page)
    await until(h.page, (name) => document.querySelector(`[aria-label="${name}"]`), opt.paused ? 'Play' : 'Pause')
    await h.page.evaluate((alone) => {
      const f = window.fake, state = f.Player.prototype.state, pc = { id: 'pc', name: 'DESKTOP', type: 'Computer' }
      f.Player.prototype.state = function () { window.player = this; return state.call(this) }
      f.emit()
      window.sent = []
      window.own = ['dev-app'] // what Spotify lists of this app
      const to = (what, id) => { window.sent.push([what, id]); if (id === 'pc') f.st.remote = pc }
      f.respond = (u, method, init) => {
        const at = u.pathname.slice(3), body = init.body ? JSON.parse(init.body) : {}
        if (at === '/me/player/devices') return new Response(JSON.stringify({ devices: [...window.own.map((id) => ({ id, name: 'Aesthetic Player', type: 'Computer', is_active: !f.st.remote })), ...(alone ? [] : [{ ...pc, is_active: Boolean(f.st.remote) }])] }))
        if (at === '/me/player/play') to('play', u.searchParams.get('device_id'))
        if (at === '/me/player' && method === 'PUT') to(body.play ? 'carry on' : 'move', body.device_ids[0])
        return null
      }
    }, alone)
    const press = (name) => h.page.locator(`[aria-label="${name}"]`).first().dispatchEvent('click')
    return {
      ...h, press,
      click: (n) => h.page.locator('.list .row').nth(n).dispatchEvent('click'),
      broken: () => h.page.evaluate(() => { for (let i = 0; i < 3; i++) window.player.fire('initialization_error', { message: 'no Widevine' }) }), // (it tries again twice)
      instead: () => h.page.getByRole('button', { name: 'Play through the Spotify app instead' }).click(),
      choose: async (name) => {
        for (const b of ['Style', name, 'Done']) await h.page.getByRole('button', { name: b, exact: true }).click()
      },
      sent: async (n = 1) => { await until(h.page, (n) => window.sent.length >= n, n, 4000); return h.page.evaluate(() => window.sent) },
      woken: () => h.page.evaluate(() => window.fake.sdk.filter((x) => x === 'resume').length),
      says: (text) => until(h.page, (text) => document.querySelector('.toast')?.innerText.includes(text), text, 4000),
    }
  }

  // Music plays here, in the desktop app (not with `web`), and the page is loaded
  // again: `again(what)` does that, with what Spotify then says about the player
  // that is gone. 'paused' and 'playing' are what it still reports for it, 'nothing'
  // is no answer, 'phone' is music playing on a phone. The new player gets an id of
  // its own. With `crash` the old page isn't told that it ends. `now()` is
  // [sound here, requests to start music].
  const loadedAgain = async ({ web, ...opt } = {}) => {
    const h = await open({ position: 40000, index: 2, ...opt })
    await h.page.addInitScript((web) => {
      if (!web) window.desktop = { isApp: true }
      window.addEventListener('pagehide', (e) => { if (window.crash) e.stopImmediatePropagation() })
      const f = window.fake, st = f.st, { fire, state } = f.Player.prototype
      f.Player.prototype.state = function () { window.player = this; return state.call(this) }
      const was = JSON.parse(sessionStorage.getItem('check-was') || 'null'), n = (was?.n || 0) + 1, id = `dev-${n}`
      window.page = n
      window.starts = 0
      f.Player.prototype.fire = function (ev, d) { return fire.call(this, ev, ev === 'ready' ? { device_id: id } : d) }
      const phone = { id: 'phone', name: 'Phone', type: 'Smartphone' }
      if (was) {
        Object.assign(st, { i: was.i, pos: was.pos, at: Date.now(), active: false, paused: was.what === 'paused' || was.what === 'nothing' })
        if (was.what === 'phone') st.remote = phone
      }
      window.toPhone = (paused) => { st.remote = phone; if (paused) { st.pos = f.position(); st.paused = true } document.dispatchEvent(new Event('visibilitychange')) }
      f.respond = (u, method, init) => {
        const at = u.pathname.slice(3), body = init.body ? String(init.body) : ''
        const json = (o) => new Response(JSON.stringify(o))
        if (at === '/me/player/play' || (at === '/me/player' && method === 'PUT' && JSON.parse(body).play)) window.starts++
        if (at === '/me/player/devices') return json({ devices: [...(st.listed ? [{ id, name: 'Aesthetic Player', type: 'Computer', is_active: st.active && !st.remote }] : []), ...(st.remote ? [phone] : [])] })
        if (at !== '/me/player' || method !== 'GET' || st.remote) return null
        if (!st.active && was?.what === 'nothing') return new Response(null, { status: 204 })
        return json({ timestamp: st.at, is_playing: !st.paused, progress_ms: f.position(), item: f.track(+f.cur().split(':t').pop()), shuffle_state: false, repeat_state: 'off', context: { uri: st.context }, device: { id: st.active ? id : `dev-${n - 1}`, name: 'Aesthetic Player', type: 'Computer', is_active: true, volume_percent: 70 } })
      }
    }, web)
    const up = () => until(h.page, () => window.fake.st.listed && document.querySelector('[aria-label="Pause"], [aria-label="Play"]'))
    await h.page.reload()
    await ready(h.page)
    await until(h.page, (name) => document.querySelector(`[aria-label="${name}"]`), opt.paused ? 'Play' : 'Pause')
    return {
      ...h, up,
      again: async (what, { crash } = {}) => {
        await h.page.evaluate(([what, crash]) => { window.crash = crash; sessionStorage.setItem('check-was', JSON.stringify({ n: window.page, i: window.fake.st.i, pos: window.fake.position(), what })) }, [what, crash])
        await h.page.reload()
        await up()
      },
      sound: () => until(h.page, () => window.fake.st.active && !window.fake.st.remote && !window.fake.st.paused && document.querySelector('[aria-label="Pause"]'), null, 4000),
      now: async () => { await sleep(2500); return h.page.evaluate(() => [window.fake.st.active && !window.fake.st.remote && !window.fake.st.paused, window.starts]) },
      place: () => h.page.evaluate(() => [window.fake.cur(), window.fake.position() > 40000]),
    }
  }

  // A phone plays when something here moves the music to this app. Spotify's Web API
  // runs a little behind: for `window.lag` ms more it still tells of the phone.
  // `window.slow` makes those answers come late, `titles` are the songs shown one
  // after the other, and `shuffled` says which device a press of Shuffle went to.
  const fromPhone = async () => {
    const h = await open({ position: 60000, remote: { id: 'phone', name: 'Phone', type: 'Smartphone' } })
    await ready(h.page)
    await until(h.page, () => document.querySelector('.card b')?.innerText === 'Paper Lanterns' && document.querySelector('[aria-label="Pause"]'))
    await h.page.evaluate(() => {
      const f = window.fake
      let before = null, till = 0
      window.lag = 1500
      window.titles = [document.querySelector('.card b').innerText]
      new MutationObserver(() => { const t = document.querySelector('.card b')?.innerText; if (t && t !== window.titles.at(-1)) window.titles.push(t) }).observe(document.body, { subtree: true, childList: true, characterData: true })
      const tells = () => JSON.stringify({ timestamp: f.st.at, is_playing: !f.st.paused, progress_ms: f.position(), item: f.track(+f.cur().split(':t').pop()), context: { uri: f.st.context }, device: { ...f.st.remote, is_active: true, volume_percent: 70 } })
      f.respond = (u, method, init) => {
        const moves = u.pathname === '/v1/me/player/play' || (u.pathname === '/v1/me/player' && method === 'PUT' && JSON.parse(init.body).play !== undefined)
        if (moves && f.st.remote) { before = tells(); till = Date.now() + window.lag }
        if (u.pathname !== '/v1/me/player' || method !== 'GET') return null
        if (Date.now() >= till) return null
        const old = new Response(before)
        return window.slow ? new Promise((r) => setTimeout(() => r(old), window.slow)) : old
      }
    })
    return {
      ...h,
      click: (n) => h.page.locator('.list .row').nth(n).dispatchEvent('click'),
      titles: () => h.page.evaluate(() => window.titles),
      shuffled: async () => {
        await h.page.locator('[aria-label="Shuffle"]').first().dispatchEvent('click')
        await until(h.page, () => window.fake.calls.some((c) => c.path === '/me/player/shuffle'), null, 3000)
        return h.page.evaluate(() => window.fake.calls.filter((c) => c.path === '/me/player/shuffle').map((c) => new URLSearchParams(c.q).get('device_id')))
      },
    }
  }

  return {
    // The page of the desktop app is loaded again (after a crash, or with Ctrl+R).
    async playsOnAfterReload() {
      await few(3, [
        async () => {
          const { again, sound, place, close } = await loadedAgain()
          await again('paused')
          is('music that played carries on when the page is loaded again', [await sound(), await place()], [true, ['spotify:track:t2', true]])
          await again('playing')
          is('also when Spotify still thinks the old player plays', await sound())
          await again('nothing')
          is('and when Spotify has forgotten about it', await sound())
          await close()
        },
        async () => {
          const { page, again, sound, now, close } = await loadedAgain()
          await again('paused', { crash: true })
          is('music carries on after a crash', await sound())
          await again('paused', { crash: true })
          is('but not when that crashes again right away', await now(), [false, 0])
          is('and no message about it', await page.locator('.toast').count(), 0)
          await close()
        },
        async () => {
          const { again, now, close } = await loadedAgain()
          await again('phone')
          is('music that plays on another device by then stays there', await now(), [false, 0])
          await close()
        },
        async () => {
          const { page, sound, close } = await loadedAgain()
          // The part around everything breaks: the one that draws the red notes.
          await page.evaluate(() => {
            window.make = document.createElement
            document.createElement = function (tag, o) { if (tag === 'span') throw new Error('broken on purpose'); return window.make.call(this, tag, o) }
            window.player.fire('account_error', {})
          })
          const broke = await until(page, () => document.querySelector('.oops') && !document.querySelector('.view'))
          await page.evaluate(() => { document.createElement = window.make; window.fake.setPos(window.fake.position()); Object.assign(window.fake.st, { active: false, paused: true }) })
          is('music carries on after the screen had to be rebuilt', [broke, await sound()], [true, true])
          await close()
        },
      ])
    },
    async staysPausedAfterReload() {
      await few(3, [
        async () => {
          const { page, again, now, close } = await loadedAgain()
          await page.evaluate(() => { document.querySelector('[aria-label="Pause"]').click() })
          await again('paused')
          is('paused just before the page is loaded again: stays paused', await now(), [false, 0])
          await close()
        },
        async () => {
          const { page, again, now, close } = await loadedAgain()
          await page.evaluate(() => { document.querySelector('[aria-label="Pause"]').click() })
          await until(page, () => window.fake.st.paused)
          await again('paused', { crash: true })
          is('paused just before a crash: stays paused', await now(), [false, 0])
          await close()
        },
        async () => {
          const { page, again, now, close } = await loadedAgain()
          await page.evaluate(() => window.toPhone())
          await sleep(600)
          await page.evaluate(() => window.toPhone(true))
          await until(page, () => document.querySelector('[aria-label="Play"]'))
          await again('paused')
          is('moved to a phone and paused there: does not start here', await now(), [false, 0])
          await close()
        },
        async () => {
          const { page, again, now, close } = await loadedAgain()
          await page.evaluate(() => {
            window.addEventListener('pagehide', () => { const v = JSON.parse(sessionStorage.getItem('playing-here')); if (v) sessionStorage.setItem('playing-here', JSON.stringify({ ...v, at: v.at - 120000 })) })
          })
          await again('paused')
          is('music from minutes ago does not start by itself', await now(), [false, 0])
          await close()
        },
        async () => {
          const { page, up, now, close } = await loadedAgain()
          await page.evaluate(() => { const t = localStorage.getItem('sp-token'); localStorage.removeItem('sp-token'); window.dispatchEvent(new Event('sp-logout')); sessionStorage.setItem('check-was', JSON.stringify({ n: 1, i: 2, pos: 40000, what: 'paused' })); setTimeout(() => localStorage.setItem('sp-token', t), 200) })
          await sleep(400)
          await page.reload()
          await up()
          is('nor after logging out', await now(), [false, 0])
          await close()
        },
        async () => {
          const { page, again, now, close } = await loadedAgain({ web: true })
          await again('paused')
          is('in a web browser it waits for a press of Play', [await now(), await page.locator('.toast').count()], [[false, 0], 0])
          await close()
        },
      ])
    },
    // A podcast or an advert on another device comes without a song. The one before it
    // must not stay on as if it were still playing.
    async podcastElsewhere() {
      const { page, close } = await open({ index: 1, position: 30000, remote: { id: 'phone', name: 'Phone', type: 'Smartphone' } })
      await page.addInitScript(() => { window.desktop = { topbar: { publish: (s) => { window.mini = s }, serve: () => () => {} } } })
      await page.reload()
      await ready(page)
      const card = () => page.locator('.card b').innerText()
      const heart = () => page.locator('[aria-label="Like"]').evaluate((b) => [b.classList.contains('on'), b.disabled])
      const asked = (path) => page.evaluate((path) => window.fake.calls.filter((c) => c.path === path).map((c) => c.q), path)
      await until(page, () => document.querySelector('[aria-label="Like"].on') && document.querySelector('.lyrics .cur .w') && window.mini?.track)
      await page.evaluate(() => {
        const f = window.fake
        f.respond = (u, method) => (window.other && method === 'GET' && u.pathname === '/v1/me/player'
          ? new Response(JSON.stringify({ is_playing: !f.st.paused, item: null, progress_ms: 900000, device: { ...f.st.remote, is_active: true }, context: null, ...window.other }))
          : null)
        window.answer = (other) => { window.other = other; document.dispatchEvent(new Event('visibilitychange')) }
      })
      const answer = async (other) => { await page.evaluate((other) => window.answer(other), other); await sleep(400) }

      await answer({ currently_playing_type: 'track' })
      await answer({})
      is('an answer that only lacks the song keeps it', await card(), 'Night Swim')

      await answer({ currently_playing_type: 'episode' })
      is('a podcast on another device takes the song before it off the screen', [await card(), await page.locator('.bar .mid b').innerText()], ['Nothing playing', 'Not playing'])
      is('with its lyrics, heart and time', [await page.locator('.lyrics p').count(), await heart(), await page.locator('.bar .prog span').allInnerTexts()], [0, [false, true], ['0:00', '0:00']])
      is('and off the mini player', await page.evaluate(() => window.mini.track), null)
      await page.locator('.bar [aria-label="Seek"]').evaluate((el) => { el.value = 500; el.dispatchEvent(new Event('change')) })
      const fifth = page.locator('.list .rowwrap').nth(5).locator('.add')
      await fifth.dispatchEvent('click')
      await sleep(300)
      is('a song can still be lined up behind it', [await fifth.innerText(), await page.locator('.upnote').count(), (await asked('/me/player/queue')).filter((q) => q.includes('uri=')).length], ['✓', 0, 1])
      await page.keyboard.press('f')
      is('Focus does not show the old song either', await page.locator('.fmeta b').innerText(), 'Nothing playing')
      await page.keyboard.press('k')
      await sleep(200)
      is('nor does the lyrics screen', [await page.locator('.lysong').count(), await page.locator('.lystage .line').count(), await heart()], [0, 0, [false, true]])
      await page.locator('[aria-label="Pause"]').dispatchEvent('click')
      await until(page, () => window.fake.st.paused, null, 2000)
      is('pause still goes to the other device, and no seek was sent', [await asked('/me/player/pause'), await asked('/me/player/seek')], [['?device_id=phone'], []])
      await page.keyboard.press('Escape')
      await page.keyboard.press('f')

      await page.evaluate(() => { window.fake.st.paused = false })
      await answer(null)
      await until(page, () => document.querySelector('[aria-label="Like"].on'), null, 3000)
      is('the song is back when music plays again', [await card(), await heart(), await until(page, () => document.querySelector('.lyrics .cur .w'), null, 3000)], ['Night Swim', [true, false], true])
      await answer({ currently_playing_type: 'ad' })
      is('an advert is treated like a podcast', await card(), 'Nothing playing')
      await close()
    },
    async stalledPlayerScript() {
      await Promise.all([
        async () => {
          const { asked, listed, late, seen, close } = await loading('hang')
          is('a player script that never arrives is asked for again', [await listed(), asked], [true, ['', '?retry=1']])
          await late(1)
          is('and the first one does not run if it turns up after all', await seen(), [[2], 1])
          await close()
        },
        async () => {
          const { again, listed, late, seen, close } = await loading('hang', 'hang')
          await again()
          await late(1)
          is('a slow download that ends after the limit is still used', [await listed(), await seen()], [true, [[1], 1]])
          await late(2)
          is('and only one copy of the script runs', await seen(), [[1], 1])
          await close()
        },
        async () => {
          const { listed, seen, close } = await loading('')
          is('an answer that is not the script is asked for again too', [await listed(), await seen()], [true, [[2], 1]])
          await close()
        },
      ].map((f) => f()))
    },
    async playsOnAfterDrop() {
      const cases = [
        ['music carries on after the player dropped out', 1, () => window.drop()],
        ['also when Spotify fails to answer what is playing', 1, () => { window.bad('GET', 4); window.drop() }],
        ['also when Spotify fails to start it again', 3, () => { window.bad('PUT', 2); window.drop() }],
        ['also when the player drops out again before it plays', 1, () => {
          window.drop()
          // The network was away longer than the 15 s in which music counts as just played.
          const now = Date.now
          Date.now = () => now() + 20000
          const id = setInterval(() => { if (window.fake.st.listed) { clearInterval(id); window.drop() } }, 20)
        }],
      ]
      await Promise.all(cases.map(async ([name, asks, go]) => {
        const { page, close } = await dropped()
        await page.evaluate(go)
        is(name, await playing(page, 14000))
        await sleep(1500)
        is(`${name}: from where it was, and no request too many`, await page.evaluate(() => [window.fake.position() > 60000, window.plays]), [true, asks])
        await close()
      }))
    },
    // The internet is gone for a long time and the login's hour is over: every new try
    // to connect asks for a token, and those questions must not pile up.
    async longOffline() {
      const { page, close } = await open({ position: 60000 })
      await page.clock.install()
      await page.addInitScript(() => {
        window.requestAnimationFrame = () => 0
        const P = window.fake.Player.prototype, add = P.addListener
        P.addListener = function (...a) { window.player = this; return add.apply(this, a) }
      })
      await page.reload()
      const run = async (s) => { for (let i = 0; i < s; i += 2) await page.clock.runFor(2000) }
      const asked = () => page.evaluate(() => window.fake.calls.filter((c) => c.path === '/api/token').length)
      await run(10)
      await page.evaluate(() => {
        const f = window.fake, give = f.sdkOptions.getOAuthToken
        window.asks = window.answers = 0
        f.sdkOptions.getOAuthToken = (cb) => { window.asks++; give((t) => { window.answers++; cb(t) }) }
        localStorage.setItem('sp-token', JSON.stringify({ access_token: 'old', refresh_token: 'r', expires_at: 0 }))
        f.offline = true
        f.setPos(f.position()); Object.assign(f.st, { paused: true, active: false, listed: false }); f.emit(); window.player.fire('not_ready', {})
      })
      const n = [await asked()]
      for (const s of [60, 180, 60]) { await run(s); n.push(await asked()) }
      is('a long time without internet does not ask for a token more and more often', [n[1] - n[0], n[3] - n[2]], ([first, last]) => first > 0 && last < first * 1.2)
      await page.evaluate(() => { window.fake.offline = false; window.dispatchEvent(new Event('online')) })
      await run(4)
      is('once it is back one token is enough for everything', await asked() - n[3], (x) => x <= 1)
      is('every question of the player has its answer', await page.evaluate(() => [window.asks > 5, window.asks - window.answers]), [true, 0])
      await run(4)
      is('and the music carries on', await page.evaluate(() => [window.fake.st.paused, window.fake.position() > 60000]), [false, true])
      await close()
    },
    async offlineClick() {
      const { page, close } = await open({ position: 4000 })
      await page.waitForSelector('.list .row'); await sleep(1500)
      await page.evaluate(() => { window.fake.offline = true }); await page.locator('.list .row').nth(4).dispatchEvent('click')
      is('picking a song without internet says what is wrong in plain words', await until(page, () => document.querySelector('.toast')?.innerText.includes('Check your internet connection'), null, 15000))
      await close()
    },
    // A try to connect that hung and says no later on must not disturb the one that worked.
    async lateNoToConnect() {
      const { page, close } = await dropped()
      await page.evaluate(() => {
        const P = window.fake.Player.prototype, connect = P.connect
        window.tries = 0
        P.connect = function () { return ++window.tries === 1 ? new Promise((r) => { window.sayNo = () => r(false) }) : connect.call(this) }
        window.drop()
      })
      await until(page, () => window.tries)
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      const on = await playing(page)
      await page.evaluate(() => window.sayNo())
      await sleep(2500)
      is('a late no to an earlier try does not connect again over music that plays', [on, ...await page.evaluate(() => [window.tries, window.fake.st.paused])], [true, 2, false])
      await close()
    },
    async staysStoppedAfterDrop() {
      await Promise.all([
        async () => {
          const { page, close } = await dropped()
          await page.evaluate(() => { window.bad('GET', 1000); window.drop() })
          await until(page, () => window.fake.st.listed)
          await sleep(1200)
          await page.click('[aria-label="Pause"]')
          await page.evaluate(() => window.bad('GET', 0))
          await sleep(4500)
          is('pause pressed while it tries to carry on keeps it paused', await page.evaluate(() => [window.fake.st.paused, window.plays]), [true, 0])
          await close()
        },
        async () => {
          const { page, close } = await dropped()
          await page.evaluate(() => { window.bad('GET', 1000); window.drop() })
          await page.click('[aria-label="Pause"]')
          await page.evaluate(() => window.bad('GET', 0))
          await until(page, () => window.fake.st.listed)
          await sleep(2000)
          is('and so does pause pressed before it is connected again', await page.evaluate(() => [window.fake.st.paused, window.plays]), [true, 0])
          await close()
        },
        async () => {
          const { page, close } = await dropped()
          // Spotify starts the music but says it could not, and it is paused with a media key.
          await page.evaluate(() => {
            window.failed = (method) => { if (method === 'PUT') { window.fake.st.active = true; window.player.resume(); setTimeout(() => window.player.pause(), 300) } }
            window.bad('PUT', 1); window.drop()
          })
          await until(page, () => window.plays)
          await sleep(3500)
          is('and pause on the keyboard once it plays again', await page.evaluate(() => [window.fake.st.paused, window.plays]), [true, 1])
          await close()
        },
        async () => {
          const { page, close } = await dropped()
          await page.evaluate(() => {
            window.failed = () => { if (window.fake.st.listed) Object.assign(window.fake.st, { remote: { id: 'phone', name: 'Phone', type: 'Smartphone' }, paused: false }) }
            window.bad('PUT', 1); window.drop()
          })
          await until(page, () => window.plays)
          await sleep(2500)
          is('music started on a phone meanwhile is left there', await page.evaluate(() => [window.fake.st.remote?.id, window.fake.st.paused, window.plays]), ['phone', false, 1])
          await close()
        },
        async () => {
          const { page, close } = await dropped()
          // (the longer waits shortened, so this doesn't take half a minute)
          await page.evaluate(() => {
            const wait = window.setTimeout
            window.setTimeout = (fn, ms, ...a) => wait(fn, ms >= 4000 ? ms / 10 : ms, ...a)
            window.bad('PUT', 1000); window.drop()
          })
          is('if it cannot be started again, a message says so', await until(page, () => document.body.innerText.includes('Playback stopped and could not be restarted. Press play to try again.')))
          const n = await page.evaluate(() => window.plays)
          await sleep(2500)
          is('and it stops trying', await page.evaluate(() => window.plays), n)
          await page.evaluate(() => window.bad('PUT', 0))
          await page.click('[aria-label="Play"]')
          is('play then works', await playing(page))
          await close()
        },
      ].map((f) => f()))
    },
    // The song that was loaded and paused must not start in place of the one you asked for.
    async failedPlay() {
      await Promise.all([
        ...[500, 403].map((status) => async () => {
          const { page, click, now, close } = await asking({ paused: true }, `window.answer = () => window.say(${status})`)
          await click(5)
          is(`a song that could not be started says so (${status})`, await until(page, (n) => document.body.innerText.includes(`Spotify said ${n}`), status))
          await sleep(7500)
          is(`and the old song does not start by itself (${status})`, await now(), ['spotify:track:t0', true, 0])
          await page.evaluate(() => { window.answer = null })
          await click(5)
          is(`the next try plays the right song (${status})`, [await playing(page), ...await now()], [true, 'spotify:track:t5', false, 0])
          await close()
        }),
        async () => {
          const { page, click, now, close } = await asking({ paused: true }, () => { window.answer = () => (window.asked === 1 ? window.say(429, { 'Retry-After': '8' }) : null) })
          await click(5)
          await sleep(7500)
          is('nor while Spotify makes the app wait', await now(), ['spotify:track:t0', true, 0])
          is('after the wait the right song plays', [await playing(page), ...await now()], [true, 'spotify:track:t5', false, 0])
          await close()
        },
        async () => {
          const { page, click, now, close } = await asking({ paused: true }, () => { window.answer = () => new Promise((r) => { window.fail = () => r(window.say(500)) }) })
          await click(5)
          await until(page, () => window.asked)
          await page.evaluate(() => {
            const f = window.fake, state = f.Player.prototype.state
            f.Player.prototype.state = function () { window.player = this; return state.call(this) }
            f.emit()
            Object.assign(f.st, { active: false, listed: false }); f.emit(); window.player.fire('not_ready', {})
            setTimeout(window.fail, 500)
          })
          await until(page, () => window.fake.st.listed)
          await sleep(4000)
          is('nor when the player drops out meanwhile', (await now()).slice(0, 2), ['spotify:track:t0', true])
          await close()
        },
      ].map((f) => f()))
    },
    // One request that fails must not leave a song playing on its own, after which the music stops.
    async oneFailedRequest() {
      const al = 'spotify:album:al2', song = 'spotify:track:t2'
      await Promise.all([
        ...[
          ['one server error still plays the song in its album', () => { window.fail = (u, body) => (body && window.puts.length === 1 ? window.say(503) : null) }, [al, al]],
          ['so does one request that gets no answer', () => { window.fail = (u, body) => { if (body && window.puts.length === 1) throw new TypeError('Failed to fetch') } }, [al, al]],
        ].map(([name, fail, puts]) => async () => {
          const { page, pick, now, close } = await searching(fail)
          await pick(0)
          await until(page, (uri) => window.fake.cur() === uri, song, 5000)
          await sleep(300)
          is(name, await now(), [al, song, false, puts])
          await close()
        }),
        ...[[503, 'an album that keeps failing still plays the song', [al, al, song]], ...[400, 403, 404].map((n) => [n, `an album Spotify refuses plays the song straight away (${n})`, [al, song]])].map(([status, name, puts]) => async () => {
          const { page, pick, now, close } = await searching(`window.fail = (u, body) => (body?.context_uri ? window.say(${status}) : null)`)
          await pick(0)
          await until(page, (uri) => window.fake.cur() === uri, song, 5000)
          await sleep(300)
          is(name, await now(), [null, song, false, puts])
          await close()
        }),
        async () => {
          const { page, pick, now, close } = await searching(() => { window.fail = (u, body) => (body && window.puts.length === 1 ? window.say(503) : null) })
          await pick(0)
          await until(page, () => window.puts.length)
          await page.locator('[aria-label="Pause"]').first().dispatchEvent('click')
          await sleep(2000)
          is('pause pressed before the second try keeps it paused', await now(), ['spotify:playlist:p0', 'spotify:track:t0', true, [al]])
          await close()
        },
        async () => {
          const { page, pick, now, close } = await searching(() => { window.fail = (u, body) => (body && window.puts.length === 1 ? window.say(503) : null) })
          await pick(0)
          await until(page, () => window.puts.length)
          await pick(1)
          await sleep(2000)
          is('a song picked before the second try is the one that plays', await now(), ['spotify:album:al14', 'spotify:track:t14', false, [al, 'spotify:album:al14']])
          await close()
        },
      ].map((f) => f()))
    },
    // What you pressed last is what plays, however long the first press takes.
    async lastPressWins() {
      // Spotify's answer to the first song asked for only comes with `window.answered()`.
      const first = (status, message) => `window.answer = () => (window.asked === 1 ? new Promise((r) => { window.answered = () => r(new Response('{"error":{"status":${status},"message":"${message}"}}', { status: ${status} })) }) : null)`
      await few(4, [
        async () => {
          const { page, click, connect, now, close } = await connecting({ nothing: true })
          await click(2); await sleep(250); await click(4); await sleep(250); await click(7)
          await connect()
          is('of the songs clicked while the player connects only the last one is played', await now(), ['t7', false, [['play', 't7']]])
          is('and that needs no message', await page.locator('.toast').count(), 0)
          await close()
        },
        async () => {
          const { click, press, connect, now, close } = await connecting({ nothing: true })
          await click(5); await sleep(150); await press('Play'); await sleep(150); await press('Play')
          await connect()
          is('play pressed while a clicked song waits for the player leaves that song alone', await now(), ['t5', false, [['play', 't5']]])
          await close()
        },
        async () => {
          const { click, press, connect, now, close } = await connecting({ paused: true })
          await press('Play'); await sleep(250); await click(5)
          await connect()
          is('a song clicked after play is the one that plays', await now(), ['t5', false, [['play', 't5']]])
          await close()
        },
        async () => {
          const { press, connect, now, close } = await connecting({ nothing: true })
          for (let i = 0; i < 3; i++) { await press('Play'); await sleep(150) }
          await connect()
          is('play pressed three times while the player connects starts the music once', await now(), ['t0', false, [['carry on'], ['play', 'spotify:playlist:p0']]])
          await close()
        },
        async () => {
          const { click, press, connect, now, close } = await connecting({ remote: { id: 'phone', name: 'Phone', type: 'Smartphone' } })
          await click(5)
          await press('Pause')
          await connect()
          is('pause pressed while a clicked song waits for the player keeps it quiet', await now(), ['t0', true, []])
          await close()
        },
        async () => {
          const { page, connect, now, close } = await connecting({ nothing: true })
          await page.keyboard.press('l')
          await page.getByLabel('Open Gym').click()
          await page.locator('.songs .song').nth(4).waitFor()
          await page.locator('.dbtns .chip', { hasText: 'Shuffle' }).dispatchEvent('click')
          await sleep(250)
          await page.locator('.songs .song').nth(4).dispatchEvent('click')
          await connect()
          is('a song clicked after Shuffle plays without that playlist or its shuffling', [...await now(), await page.evaluate(() => window.fake.st.shuffle)], ['t25', false, [['play', 't25']], false])
          await close()
        },
        async () => {
          const { page, click, now, close } = await asking({}, first(404, 'Device not found'))
          await click(2)
          await until(page, () => window.answered)
          await click(7)
          await until(page, () => window.fake.cur() === 'spotify:track:t7')
          await page.evaluate(() => window.answered())
          await sleep(1500)
          is('a song that has to be asked for again does not replace one clicked since', [...await now(), await page.evaluate(() => window.asked)], ['spotify:track:t7', false, 0, 2])
          await close()
        },
        async () => {
          const { page, click, now, close } = await asking({ paused: true }, first(404, 'Device not found'))
          await click(5)
          await until(page, () => window.answered)
          await page.locator('[aria-label="Play"]').first().dispatchEvent('click')
          await page.evaluate(() => window.answered())
          await sleep(1500)
          is('but play pressed meanwhile does not lose it', (await now()).slice(0, 2), ['spotify:track:t5', false])
          await close()
        },
        async () => {
          const { page, click, now, close } = await asking({}, first(500, 'Bad luck'))
          await click(2)
          await until(page, () => window.answered)
          await click(7)
          await until(page, () => window.fake.cur() === 'spotify:track:t7')
          await page.evaluate(() => window.answered())
          await sleep(500)
          is('and there is no message about a song you no longer want', [...await now(), await page.locator('.toast').count()], ['spotify:track:t7', false, 0, 0])
          await close()
        },
        async () => {
          const { page, pick, now, close } = await searching(() => { window.fail = (u, body) => (body && window.puts.length === 1 ? new Promise((r) => { window.answered = () => r(window.say(403)) }) : null) })
          await pick(0)
          await until(page, () => window.answered)
          await pick(1)
          await until(page, () => window.fake.cur() === 'spotify:track:t14')
          await page.evaluate(() => window.answered())
          await sleep(500)
          is('a song whose album Spotify refuses does not replace one picked since', (await now()).slice(1), ['spotify:track:t14', false, ['spotify:album:al2', 'spotify:album:al14']])
          await close()
        },
      ])
    },
    // A stall the song got over is done with: the next one is not counted on top of it.
    async stallsFarApart() {
      // A long song on repeat, with the app's clock running ten times as fast.
      // `stall()` stops the in-app player without a word and waits for what the app
      // does about it. `on(s)` waits until the watchdog, which `window.looks` keeps
      // track of, has seen the song play on for that many of its seconds since.
      const repeating = async () => {
        const h = await open({ position: 30000, repeat: 2, songMs: 3600000 })
        await h.page.addInitScript(() => {
          const now = Date.now, start = now(), every = window.setInterval
          Date.now = () => start + (now() - start) * 10
          window.looks = []
          window.setInterval = (fn, ms) => every(ms === 2000 ? () => { window.looks.push([Date.now(), window.fake.position()]); fn() } : fn, ms >= 2000 ? ms / 10 : ms)
        })
        await h.page.reload()
        await ready(h.page)
        await playing(h.page)
        const nudges = () => h.page.evaluate(() => window.fake.sdk.filter((x) => x === 'resume' || x === 'next'))
        let nudged = 0
        return {
          ...h, nudges,
          stall: async () => {
            const n = (await nudges()).length
            await h.page.evaluate(() => { window.fake.setPos(window.fake.position()); Object.assign(window.fake.st, { paused: true, loading: false }) })
            await until(h.page, (n) => window.fake.sdk.filter((x) => x === 'resume' || x === 'next').length > n, n)
            nudged = await h.page.evaluate(() => Date.now())
          },
          // (the app leaves it alone for 5 s after doing something)
          on: (s) => until(h.page, ([from, ms]) => {
            const seen = window.looks.filter((l) => l[0] > from)
            return seen.length && seen.at(-1)[1] - seen[0][1] > ms
          }, [nudged + 5000, s * 1000]),
        }
      }
      await Promise.all([
        async () => {
          const { page, nudges, stall, on, close } = await repeating()
          for (let i = 0; i < 4; i++) { await stall(); await on(18) }
          is('a repeated song that stalls now and then is resumed every time', await nudges(), ['resume', 'resume', 'resume', 'resume'])
          is('and stays on, with no message', await page.evaluate(() => [window.fake.cur(), window.fake.st.paused, document.body.innerText.includes('Playback stopped')]), ['spotify:track:t0', false, false])
          await stall(); await stall()
          is('one that stalls again straight away is still skipped', (await nudges()).slice(4), ['resume', 'next'])
          await close()
        },
        async () => {
          const { page, nudges, stall, on, close } = await repeating()
          await stall()
          await page.evaluate(() => { window.fake.st.loading = true })
          await on(18)
          await stall()
          is('time spent loading does not count as playing', await nudges(), ['resume', 'next'])
          await close()
        },
      ].map((f) => f()))
    },
    // Music you do want is still helped along when it stalls.
    // A list with only one song ends with that song back at its start, like one that stalls.
    async loneSongEnds() {
      const { page, close } = await open({ playlists: [1, 12], songMs: 20000, position: 13000 })
      await ready(page); await playing(page)
      is('the only song of a list ends', await until(page, () => window.fake.st.paused, null, 15000))
      await sleep(9000)
      is('and does not start again by itself', await page.evaluate(() => [window.fake.st.paused, window.fake.sdk.filter((x) => x === 'resume').length]), [true, 0])
      await page.locator('[aria-label="Play"]').first().click()
      is('Play plays it again', await playing(page))
      await sleep(1500)
      // The slider dragged to its last second or so.
      await page.locator('[aria-label="Seek"]').first().evaluate((el) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, el.max * 0.95)
        el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }))
      })
      is('moving to its end ends it too', await until(page, () => window.fake.st.paused, null, 5000))
      await sleep(7000)
      is('and it stays that way', await page.evaluate(() => [window.fake.st.paused, window.fake.sdk.filter((x) => x === 'resume').length]), [true, 1])
      await close()
    },

    // Pause is the last thing pressed: a song picked just before must not start after all.
    async pauseAfterPicking() {
      const still = async (page) => page.evaluate(() => [window.fake.st.paused, Boolean(document.querySelector('[aria-label="Play"]'))])
      await Promise.all([
        async () => {
          const { page, click, close } = await asking({}, () => { window.answer = () => (window.asked === 1 ? window.say(429, { 'Retry-After': '2' }) : null) })
          await click(3); await until(page, () => window.asked === 1); await sleep(300)
          await page.locator('[aria-label="Pause"]').first().dispatchEvent('click')
          await sleep(4500)
          is('a song that Spotify was too busy for does not play once you pressed Pause', [...await still(page), await page.evaluate(() => window.asked)], [true, true, 1])
          await click(5)
          is('and the next one you pick does', await until(page, () => window.fake.cur() === 'spotify:track:t5' && !window.fake.st.paused))
          await sleep(1500)
          is('and plays on', await page.evaluate(() => window.fake.st.paused), false)
          await close()
        },
        async () => {
          const { page, click, close } = await asking({}, () => { window.__fakeOptions.latency = (u) => (u.pathname === '/v1/me/player/play' ? 2000 : 40) })
          await click(3); await sleep(500)
          await page.locator('[aria-label="Pause"]').first().dispatchEvent('click')
          await sleep(4500)
          is('nor one whose request was slow', await still(page), [true, true])
          await close()
        },
        // The song starts here a moment after Spotify's yes, and Spotify refuses a pause before that.
        ...[150, 600].map((ms) => async () => {
          const { page, click, close } = await asking({}, () => {
            const f = window.fake
            window.__fakeOptions.latency = (u) => (u.pathname === '/v1/me/player/play' ? 400 : 40)
            f.respond = (u) => {
              if (u.pathname === '/v1/me/player/play') { setTimeout(() => f.start(f.st.uris, 3, f.st.context), 500); return window.say(204) }
              return u.pathname === '/v1/me/player/pause' && f.st.paused ? window.say(403) : null
            }
          })
          await click(3); await sleep(ms)
          await page.locator('[aria-label="Pause"]').first().dispatchEvent('click')
          await until(page, () => window.fake.cur() === 'spotify:track:t3'); await sleep(2500)
          is(`nor one that starts late (pause after ${ms} ms)`, await still(page), [true, true])
          await close()
        }),
        async () => {
          const { page, click, close } = await asking({ remote: { id: 'phone', name: 'Phone', type: 'Smartphone' }, settings: { output: 'spotify' } }, () => { window.__fakeOptions.latency = (u) => (u.pathname === '/v1/me/player/play' ? 900 : 40) })
          await click(3); await sleep(150)
          await page.locator('[aria-label="Pause"]').first().dispatchEvent('click'); await sleep(150)
          await page.getByLabel('Next', { exact: true }).dispatchEvent('click'); await sleep(3000)
          is('Next after that pause plays, on a phone too', await page.evaluate(() => window.fake.st.paused), false)
          await close()
        },
        // The login has to be renewed first, which takes a while.
        async () => {
          const { page, close } = await open({ position: 60000 })
          await ready(page); await playing(page); await until(page, () => window.fake.st.listed); await sleep(1500)
          await page.evaluate(() => {
            const f = window.fake
            window.__fakeOptions.latency = (u) => (u.hostname === 'accounts.spotify.com' ? 2500 : 40)
            f.setPos(f.position()); Object.assign(f.st, { paused: true, active: false, listed: false }); f.fire('player_state_changed', null); f.fire('authentication_error', { message: 'Authentication failed' })
          })
          await sleep(500); await page.locator('[aria-label="Pause"]').first().dispatchEvent('click')
          await sleep(9000)
          is('nor the old one after the login had to be renewed', await still(page), [true, true])
          await close()
        },
      ].map((f) => f()))
    },

    async stallsAfterPlay() {
      await Promise.all([
        async () => {
          const { page, click, now, close } = await asking({}, () => { window.answer = () => window.say(500) })
          await click(5)
          await until(page, () => document.body.innerText.includes('Spotify said 500'))
          await page.evaluate(() => { window.fake.setPos(window.fake.position()); window.fake.st.paused = true })
          is('a song that plays on after a failed try is started again when it stalls', [await playing(page), ...await now()], [true, 'spotify:track:t0', false, 1])
          await close()
        },
        async () => {
          const { page, click, now, close } = await asking({ paused: true }, () => {
            window.answer = () => { const f = window.fake; f.st.i = 5; f.setPos(0); f.emit(); return window.say(204) }
          })
          await click(5)
          await until(page, () => window.asked)
          is('a new song that does not get going is started', [await playing(page), ...await now()], [true, 'spotify:track:t5', false, 1])
          await close()
        },
        async () => {
          const { page, click, now, close } = await asking({ paused: true }, () => {
            window.answer = () => { const f = window.fake; f.st.i = 5; f.st.paused = false; f.setPos(5000); f.emit(); return new Promise((r) => { window.done = () => r(window.say(204)) }) }
          })
          await click(5)
          await playing(page)
          await page.click('[aria-label="Pause"]')
          await page.evaluate(() => window.done())
          await sleep(7500)
          is('pause pressed before Spotify has answered keeps it paused', await now(), ['spotify:track:t5', true, 0])
          await close()
        },
      ].map((f) => f()))
    },
    // The player pauses by itself between two songs, so a pause near the start or the end of
    // one can be a stall. Not the one you just pressed, also when the player is a bit behind.
    async pauseNearTheStart() {
      const press = (page, name) => page.evaluate((name) => document.querySelector(`[aria-label="${name}"]`).click(), name)
      // Every command reaches the player `late` ms after it was given.
      const slow = async (late, opt = {}) => {
        const h = await asking(opt, () => {})
        await h.page.evaluate((late) => {
          for (const k of ['nextTrack', 'pause']) { const real = window.fake.Player.prototype[k]; window.fake.Player.prototype[k] = async function () { await new Promise((r) => setTimeout(r, late)); return real.call(this) } }
          window.fake.sdk.length = 0
        }, late)
        return { ...h, end: async () => { await sleep(7000); const s = [...await h.now(), await h.page.evaluate(() => window.fake.sdk.join())]; await h.close(); return s } }
      }
      // Pause, `then` something that starts music again, and that song stalls at its start.
      const stalls = (name, then, wait = 300) => async () => {
        const { page, close } = await asking({ index: 3 }, () => {})
        await press(page, 'Pause')
        await sleep(wait)
        await then(page)
        await sleep(150)
        await page.evaluate(async () => {
          const f = window.fake
          f.st.paused = false; f.setPos(0); f.emit()
          await new Promise((r) => setTimeout(r, 200))
          f.setPos(200); f.st.paused = true; f.emit(); f.sdk.length = 0
        })
        is(name, [await playing(page), await page.evaluate(() => window.fake.sdk.join())], [true, 'resume'])
        await close()
      }
      await Promise.all([
        async () => {
          const { page, end } = await slow(250)
          await page.evaluate(async () => {
            document.querySelector('[aria-label="Next"]').click()
            await new Promise((r) => setTimeout(r, 100))
            document.querySelector('[aria-label="Pause"]').click()
          })
          is('pause pressed right after Next keeps the new song paused', await end(), ['spotify:track:t1', true, 0, 'next,pause'])
        },
        ...[[900, 'at the start of a song'], [177500, 'in the last seconds of one']].map(([at, where]) => async () => {
          const { page, end } = await slow(60, { position: 60000 })
          await page.evaluate((at) => {
            window.fake.setPos(at); window.fake.emit()
            document.querySelector('[aria-label="Pause"]').click()
            window.fake.emit() // it still says "playing" once
          }, at)
          is(`pause pressed ${where} keeps it paused`, await end(), ['spotify:track:t0', true, 0, 'pause'])
        }),
        stalls('a song that stalls after pause and play is started again', (page) => press(page, 'Play')),
        stalls('and so is one after pause and Next', (page) => press(page, 'Next')),
        stalls('after pause and Previous', (page) => press(page, 'Previous')),
        stalls('after pause and a click on a song', (page) => page.locator('.list .row').nth(6).dispatchEvent('click')),
        stalls('or when the music was started from a phone a moment after the pause', () => {}, 3200),
      ].map((f) => f()))
    },
    // "Play sound on: Spotify app", chosen while this app's own player is the one in use.
    async throughSpotifyApp() {
      await Promise.all([
        async () => {
          const { page, broken, instead, click, sent, says, close } = await besideSpotify({ paused: true })
          await broken()
          is('a player that cannot play here says so', await says('inside the app here'))
          await instead()
          await broken()
          await sleep(300)
          is('after choosing the Spotify app it says so no more', await page.locator('.toast').count(), 0)
          await click(3)
          is('through the Spotify app instead: the song you click plays there', await sent(), [['play', 'pc']])
          await until(page, () => document.querySelector('[aria-label="Pause"]'))
          await click(5)
          is('and so does the next one', await sent(2), [['play', 'pc'], ['play', 'pc']])
          await close()
        },
        async () => {
          const { page, broken, instead, press, sent, woken, close } = await besideSpotify({ paused: true })
          await broken()
          await instead()
          await press('Play')
          is('Play carries on in the Spotify app', [await sent(), await playing(page, 4000), await woken()], [[['carry on', 'pc']], true, 0])
          await close()
        },
        async () => {
          const { page, choose, click, press, sent, woken, close } = await besideSpotify()
          await choose('Spotify app')
          await click(3)
          is('music that plays here goes to the Spotify app with the next song you click', await sent(), [['play', 'pc']])
          await until(page, () => window.fake.st.remote)
          await sleep(800)
          await page.evaluate(() => { window.fake.st.remote = null; window.fake.emit(); document.dispatchEvent(new Event('visibilitychange')) })
          await sleep(500) // (the app looks where the music is)
          await click(5)
          is('moved back here from Spotify, it stays here', await sent(2), [['play', 'pc'], ['play', 'dev-app']])
          await until(page, () => window.fake.cur() === 'spotify:track:t5' && document.querySelector('[aria-label="Pause"]'))
          await press('Pause')
          await until(page, () => window.fake.st.paused)
          await press('Play')
          is('also after a pause', [await playing(page, 4000), (await sent()).length, await woken()], [true, 2, 1])
          await close()
        },
        async () => {
          const { page, broken, instead, press, click, sent, close } = await besideSpotify({ alone: true, paused: true })
          await broken()
          await instead()
          await sleep(1000)
          is('with no Spotify app open nothing starts by itself', await sent(0), [])
          // Spotify still lists the player from before, next to the one it gets now.
          await page.evaluate(() => {
            window.own.push('dev-new')
            const { fire } = window.fake.Player.prototype
            window.fake.Player.prototype.fire = function (ev, d) { return fire.call(this, ev, ev === 'ready' ? { device_id: 'dev-new' } : d) }
          })
          await press('Play')
          is('but Play plays here then, with a new player', [await sent(), await playing(page, 4000)], [[['carry on', 'dev-new']], true])
          await click(3)
          is('and so does a song you click', await sent(2), [['carry on', 'dev-new'], ['play', 'dev-new']])
          is('without asking for the Spotify app', await page.locator('.toast').count(), 0)
          await close()
        },
      ].map((f) => f()))
    },
    // No Spotify app is open anywhere, only this one: it plays by itself, whatever
    // "Play sound on" says and whatever went wrong before.
    async withoutSpotifyOpen() {
      const viaSpotify = { settings: { output: 'spotify' } }
      // `sent`, as in besideSpotify, and `notes`: every message that was shown.
      const alone = async (opt) => {
        const h = await open({ position: 5000, ...opt })
        await until(h.page, () => window.fake.st.listed && document.querySelectorAll('.list .row').length > 8)
        await h.page.evaluate(() => {
          const f = window.fake, { connect } = f.Player.prototype
          window.sent = []; window.notes = []; window.players = 1
          f.Player.prototype.connect = function () { window.player = this; window.players++; return connect.call(this) }
          new MutationObserver(() => { const t = document.querySelector('.toast span')?.innerText; if (t && t !== window.notes.at(-1)) window.notes.push(t) }).observe(document.body, { subtree: true, childList: true, characterData: true })
          // From now on `window.broken(n)` players have no sound: a song there only gives an error.
          let left = 0
          window.broken = (n) => { left = n }
          f.respond = (u, method, init) => {
            const at = u.pathname.slice(3), body = init.body ? JSON.parse(init.body) : {}
            const plays = at === '/me/player/play' || (at === '/me/player' && method === 'PUT' && body.play)
            if (plays) window.sent.push([at === '/me/player/play' ? 'play' : 'carry on', u.searchParams.get('device_id') || body.device_ids?.[0]])
            if (!plays) return null
            if (left <= 0) return body.play && !f.st.uris.length ? new Response('{"error":{"status":404,"message":"Device not found"}}', { status: 404 }) : null // (nothing to carry on with)
            left--
            // (the real one goes on to the next songs, and each of them fails as well)
            const p = [...f.players].at(-1)
            for (const ms of [30, 200, 500, 900]) setTimeout(() => p?.fire('playback_error', { message: 'Playback error' }), ms)
            return new Response(null, { status: 204 })
          }
        })
        return {
          ...h,
          press: (name) => h.page.locator(`[aria-label="${name}"]`).first().dispatchEvent('click'),
          click: (n) => h.page.locator('.list .row').nth(n).dispatchEvent('click'),
          here: async (ms = 5000) => [await until(h.page, () => window.fake.st.active && !window.fake.st.remote && !window.fake.st.paused && document.querySelector('[aria-label="Pause"]'), null, ms), await h.page.evaluate(() => window.sent.every(([, to]) => to === 'dev-app'))],
          notes: () => h.page.evaluate(() => window.notes),
          says: (text, ms = 15000) => until(h.page, (text) => document.querySelector('.toast')?.innerText.includes(text), text, ms),
        }
      }
      await few(4, [
        async () => {
          const { page, press, click, here, notes, close } = await alone({ ...viaSpotify, paused: true, active: false })
          await press('Play')
          is('set to the Spotify app, with none open: Play plays here', [await here(), await notes()], [[true, true], []])
          // Still looked after as music that plays here: it stalls, and is started again.
          await page.evaluate(() => { window.fake.sdk.length = 0; window.fake.setPos(0); window.fake.st.paused = true; window.fake.emit() })
          is('and is looked after', await until(page, () => window.fake.sdk.includes('resume') && !window.fake.st.paused, null, 9000))
          await press('Pause')
          await until(page, () => window.fake.st.paused)
          await sleep(300)
          await press('Play')
          is('also after a pause', await here(), [true, true])
          await click(4)
          is('and so does a song you click', [await until(page, () => window.fake.cur() === 'spotify:track:t4'), await here(), await notes()], [true, [true, true], []])
          await close()
        },
        async () => {
          const { page, click, here, notes, close } = await alone({ ...viaSpotify, playing: false })
          await click(2)
          is('also when Spotify has played nothing yet', [await here(), await page.evaluate(() => window.fake.cur()), await notes()], [[true, true], 'spotify:track:t2', []])
          await close()
        },
        async () => {
          const { page, press, here, notes, close } = await alone({ ...viaSpotify, playing: false })
          await press('Play')
          is('and Play then starts the playlist picked in the bar', [await here(), await page.evaluate(() => window.fake.st.context), await notes()], [[true, true], 'spotify:playlist:p0', []])
          await close()
        },
        async () => {
          // (a phone that lies somewhere, not in use)
          const { page, click, here, close } = await alone({ ...viaSpotify, paused: true, active: false })
          await page.evaluate(() => {
            const before = window.fake.respond
            window.fake.respond = (u, ...rest) => (u.pathname === '/v1/me/player/devices' ? new Response(JSON.stringify({ devices: [{ id: 'phone', name: 'Phone', type: 'Smartphone', is_active: false }, { id: 'dev-app', name: 'Aesthetic Player', type: 'Computer', is_active: false }] })) : before(u, ...rest))
          })
          await click(2)
          is('a phone that is not in use does not get the music', await here(), [true, true])
          await close()
        },
        async () => {
          const { page, click, press, here, notes, close } = await alone({ paused: true })
          await page.evaluate(() => { for (let i = 0; i < 5; i++) window.fake.fire('playback_error', { message: 'Playback error' }) })
          await sleep(500)
          is('errors before you play anything say nothing', await notes(), [])
          await click(3)
          is('and the first song you click plays here', [await here(), await notes()], [[true, true], []])
          await page.evaluate(() => { for (let i = 0; i < 5; i++) window.fake.fire('playback_error', { message: 'Cannot perform operation; no list was loaded.' }) })
          await press('Next')
          is('a button pressed with no song loaded does not count', [await here(), await notes()], [[true, true], []])
          await close()
        },
        ...[1, 2].map((n) => async () => {
          const { page, click, here, notes, close } = await alone({ playing: false })
          await page.evaluate((n) => window.broken(n), n)
          await click(3)
          // (the pretend Spotify has the song only once it isn't broken: give it that)
          await page.evaluate(() => window.fake.start(window.fake.playlists[0] ? ['spotify:track:t3', 'spotify:track:t4'] : [], 0, 'spotify:playlist:p0'))
          await page.evaluate(() => { window.fake.st.paused = true; window.fake.st.active = false; window.fake.emit() })
          is(`a first song that fails ${n === 1 ? 'once' : 'twice'} is played all the same, without a word`, [await here(20000), await notes()], [[true, true], []])
          await close()
        }),
        async () => {
          const { page, click, here, says, close } = await alone({ playing: false })
          await page.evaluate(() => window.broken(99))
          await click(3)
          is('a player that never plays says so in the end, after three tries', [await says('inside the app here', 25000), await page.evaluate(() => window.sent.length)], [true, 3])
          is('with a way out', await page.locator('.toast button.link').count(), 1)
          const before = await page.evaluate(() => window.players)
          await page.evaluate(() => window.broken(0))
          await click(4)
          is('and the next song gets a new one, which plays', [await here(12000), await page.evaluate((n) => window.players > n, before)], [[true, true], true])
          is('so the note is gone', await until(page, () => !document.querySelector('.toast'), null, 3000))
          await close()
        },
        async () => {
          // The song stays loaded, without a sound: that is no reason to believe it plays.
          const { page, click, press, here, says, close } = await alone({ playing: false, progress: false })
          await page.evaluate(() => window.broken(99))
          await click(3)
          await says('inside the app here', 25000)
          await page.evaluate(() => window.fake.start(['spotify:track:t3', 'spotify:track:t4'], 0, 'spotify:playlist:p0'))
          await page.evaluate(() => { window.fake.st.active = true; window.fake.emit() })
          await sleep(18000)
          is('the note stays while it only says that it plays', await page.locator('.toast button.link').count(), 1)
          const before = await page.evaluate(() => { window.broken(0); window.fake.sdk.length = 0; return window.players })
          await press('Pause')
          is('and the button then tries again, with a new player', [await until(page, (n) => window.players > n, before, 5000), await here(12000), await page.locator('.toast').count()], [true, [true, true], 0])
          await close()
        },
        async () => {
          const { page, press, here, notes, close } = await alone({ paused: true })
          const before = await page.evaluate(() => { window.fake.fire('playback_error', { message: 'Playback error' }); return window.players })
          await press('Play')
          is('Play on a song that went wrong while the app opened loads it anew', [await here(12000), await page.evaluate((n) => window.players > n, before), await notes()], [[true, true], true, []])
          await close()
        },
        async () => {
          // A song picked at the moment the player drops out: Spotify takes it all the same.
          const { page, click, here, close } = await alone({ paused: true })
          await page.evaluate(() => {
            const before = window.fake.respond
            window.fake.respond = (u, ...rest) => {
              if (u.pathname === '/v1/me/player/play') { window.fake.respond = before; setTimeout(() => { window.fake.st.paused = true; window.fake.st.active = false; [...window.fake.players].at(-1).fire('not_ready', {}) }); return new Promise((r) => setTimeout(() => { window.fake.start(['spotify:track:t3'], 0, 'spotify:playlist:p0'); window.fake.st.paused = true; r(new Response(null, { status: 204 })) }, 300)) }
              return before(u, ...rest)
            }
          })
          await click(3)
          is('a song picked while the player drops out plays once it is back', await here(12000), [true, true])
          await close()
        },
        async () => {
          const { page, click, close } = await alone({ ...viaSpotify, paused: true, active: false })
          const list = (on) => page.evaluate((on) => {
            window.pc ??= window.fake.respond
            window.fake.respond = (u, method, init) => {
              const at = u.pathname.slice(3), to = u.searchParams.get('device_id') || (init.body && JSON.parse(init.body).device_ids?.[0])
              if (at === '/me/player/devices') return new Response(JSON.stringify({ devices: [{ id: 'pc', name: 'DESKTOP', type: 'Computer', is_active: false }, { id: 'dev-app', name: 'Aesthetic Player', type: 'Computer', is_active: false }] }))
              if (to === 'pc' && on) { if (at === '/me/player/play') window.sent.push(['play', 'pc']); return new Response(null, { status: 204 }) }
              if (to === 'pc') return new Response('{"error":{"status":404,"message":"Device not found"}}', { status: 404 })
              return window.pc(u, method, init)
            }
          }, on)
          await list(false)
          await click(2)
          is('a Spotify app that was just closed, but is still listed, does not get in the way', [await until(page, () => window.fake.cur() === 'spotify:track:t2' && window.fake.st.active && !window.fake.st.paused, null, 6000), await page.evaluate(() => window.notes)], [true, []])
          await list(true)
          await click(5)
          is('opened again, it gets the next song you click', await until(page, () => window.sent.at(-1)[1] === 'pc', null, 4000))
          await close()
        },
        async () => {
          const { page, click, here, says, close } = await alone({ ...viaSpotify, playing: false })
          await page.evaluate(() => window.broken(99))
          await click(3)
          is('set to the Spotify app it names both ways out', await says('Press play to try again, or open the Spotify app', 25000))
          await page.evaluate(() => window.broken(0))
          await click(4)
          is('and trying again plays here', await here(12000), [true, true])
          await close()
        },
        async () => {
          const { page, click, here, notes, close } = await alone({ playing: false })
          const before = await page.evaluate(() => { window.fake.fire('initialization_error', { message: 'no Widevine' }); return window.players })
          await click(3)
          is('a player that could not start the first time is replaced, and plays the song you clicked', [await here(15000), await page.evaluate((n) => window.players > n, before), await page.evaluate(() => window.fake.cur()), await notes()], [[true, true], true, 'spotify:track:t3', []])
          await close()
        },
      ])
    },
    // "Spotify app" chosen in an older version, where one error was enough to end up
    // with it: on Linux, where the app can always play, that is undone once.
    async soundHereAgain() {
      for (const [platform, first] of [['linux', 'app'], ['win32', 'spotify']]) {
        const { page, close } = await open({ settings: { output: 'spotify', mode: 'foc' } })
        await page.evaluate(() => localStorage.removeItem('sound-here-again'))
        await page.addInitScript((platform) => { window.desktop = { isApp: true, platform } }, platform)
        const saved = () => page.evaluate(() => { const { output, mode } = JSON.parse(localStorage.getItem('player-settings')); return [output, mode] })
        await page.reload()
        await ready(page)
        is(`${platform}: the Spotify app as the output becomes ${first}, the rest stays`, await saved(), [first, 'foc'])
        await page.evaluate(() => localStorage.setItem('player-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('player-settings')), output: 'spotify' })))
        await page.reload()
        await ready(page)
        is(`${platform}: chosen after that, it stays`, await saved(), ['spotify', 'foc'])
        await close()
      }
    },
    // The volume slider moved while no song is loaded here (a first start, say).
    async volumeBeforePlaying() {
      const phone = { id: 'phone', name: 'Phone', type: 'Smartphone' }
      const set = async (page, pct) => { await page.locator('.right input').fill(String(pct)); await sleep(500) }
      const told = (page) => page.evaluate(() => [window.fake.st.volume, localStorage.getItem('player-volume')])
      await Promise.all([
        async () => {
          const { page, close } = await open({ playing: false })
          await until(page, () => window.fake.st.listed && document.querySelectorAll('.list .row').length > 8)
          await sleep(1200)
          await set(page, 10)
          is('a volume set with no song loaded reaches the player here and is remembered', await told(page), [10, '10'])
          await page.locator('.list .row').nth(2).dispatchEvent('click')
          await playing(page)
          await sleep(4500) // (by now the slider shows what Spotify says)
          is('and the song starts at it', [await page.locator('.right input').inputValue(), ...await told(page)], ['10', 10, '10'])
          await close()
        },
        async () => {
          const { page, setSdkDown, close } = await open({ playing: false, sdkDown: true })
          await until(page, () => document.querySelector('.right input'))
          await set(page, 20)
          // A player that takes no volume before it is connected, and connects when `join()` lets it.
          await page.evaluate(() => {
            const proto = window.fake.Player.prototype, { connect, setVolume, fire } = proto
            const held = new Promise((r) => { window.join = r })
            proto.connect = async function () { window.own = this; await held; return connect.call(this) }
            proto.setVolume = async function (v) { if (window.joined) await setVolume.call(this, v) }
            proto.fire = function (ev, d) { if (ev === 'ready') window.joined = true; fire.call(this, ev, d) }
          })
          setSdkDown(false)
          await page.evaluate(() => window.dispatchEvent(new Event('online')))
          await until(page, () => window.own)
          is('a volume set before the player is loaded is the one it starts with', (await told(page))[0], 20)
          await set(page, 40)
          await page.evaluate(() => window.join())
          await until(page, () => window.fake.st.listed)
          is('one set while it connects is given to it once it has', await told(page), [40, '40'])
          // Turned down from a phone since: connecting again leaves that alone.
          await page.evaluate(() => { window.fake.st.volume = 15; window.joined = window.fake.st.listed = false; window.own.fire('not_ready', {}) })
          await until(page, () => window.fake.st.listed, null, 9000)
          is('and not once more on a later reconnect', (await told(page))[0], 15)
          await close()
        },
        ...[[{ remote: phone }, 'with the music on a phone the slider only turns the phone'], [{ playing: false, settings: { output: 'spotify' } }, 'playing through the Spotify app it leaves the player here alone']].map(([opt, name]) => async () => {
          const { page, close } = await open(opt)
          await until(page, () => window.fake.st.listed && document.querySelectorAll('.list .row').length > 8)
          await sleep(1200)
          await page.evaluate(() => { window.fake.sdk.length = 0; window.fake.calls.length = 0 })
          await set(page, 25)
          is(name, await page.evaluate(() => [window.fake.calls.filter((c) => c.path === '/me/player/volume').length, window.fake.sdk.filter((x) => x === 'volume').length, localStorage.getItem('player-volume')]), [1, 0, null])
          await close()
        }),
      ].map((f) => f()))
    },
    // Repeat and shuffle pressed again before Spotify has answered. `slow` says what
    // happens to the requests for these two, in turn: a wait in ms, an error to
    // answer with, or 'never' answered. `got` is what Spotify was told, in order.
    async modePresses() {
      const pressing = async (slow) => {
        const h = await open({ position: 60000 })
        await ready(h.page)
        await until(h.page, () => document.querySelector('[aria-label="Pause"]') && document.querySelector('button.mode:enabled'))
        await h.page.evaluate((slow) => {
          const real = window.fetch
          window.got = []
          window.fetch = async (input, init) => {
            const u = new URL(String(input), location.href)
            if (!/\/me\/player\/(repeat|shuffle)$/.test(u.pathname)) return real(input, init)
            const how = slow.shift()
            if (how === 'never') return new Promise(() => {})
            if (how === 429 || how === 502) {
              await new Promise((r) => setTimeout(r, 600))
              return new Response(`{"error":{"status":${how},"message":"Spotify said ${how}"}}`, { status: how, headers: { 'Retry-After': '1' } })
            }
            if (how) await new Promise((r) => setTimeout(r, how))
            window.got.push(u.searchParams.get('state'))
            return real(input, init)
          }
        }, slow)
        const button = (name) => h.page.locator(`button.mode[aria-label*="${name}"]`).first()
        return {
          ...h,
          press: async (name, times = 1) => { for (let i = 0; i < times; i++) { await button(name).dispatchEvent('click'); await sleep(120) } },
          label: () => button('epeat').getAttribute('aria-label'),
          on: () => button('Shuffle').getAttribute('aria-pressed'),
          got: () => h.page.evaluate(() => window.got),
          // The screen holds on to a press for 3 s; this asks Spotify after that.
          look: async () => { await sleep(3100); await h.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await sleep(400) },
        }
      }
      const mode = (page) => page.evaluate(() => window.fake.st.repeat)
      await Promise.all([
        async () => {
          const { page, press, label, look, got, close } = await pressing([400])
          await press('epeat', 2)
          await look()
          is('repeat pressed twice ends as pressed last, also with a slow first request', [await mode(page), await label(), await got()], [2, 'Repeating this song', ['context', 'track']])
          await close()
        },
        async () => {
          const { page, press, on, look, close } = await pressing([429])
          await press('Shuffle', 2)
          await look()
          is('so does shuffle when the first try has to be repeated', [await page.evaluate(() => window.fake.st.shuffle), await on()], [false, 'false'])
          await close()
        },
        async () => {
          const { page, press, got, close } = await pressing([1000])
          await press('epeat', 3)
          await until(page, () => window.got.length > 1)
          await sleep(300)
          is('a press that a newer one replaced is not sent', [await mode(page), await got()], [0, ['context', 'off']])
          await close()
        },
        async () => {
          const { page, press, label, look, close } = await pressing([4000])
          await press('epeat', 2)
          await look() // (the first is still on its way, so this is Spotify's old mode)
          await until(page, () => window.got.length > 1)
          await sleep(100)
          is('after a long wait the button shows the press that is sent', [await mode(page), await label()], [2, 'Repeating this song'])
          await close()
        },
        async () => {
          const { page, press, got, close } = await pressing([502])
          await press('epeat', 2)
          await until(page, () => window.got.length)
          await sleep(300)
          is('a press that failed does not stop the next one', [await mode(page), await got(), await page.getByText('Spotify said 502').count() > 0], [2, ['track'], true])
          await close()
        },
        async () => {
          const { page, press, got, close } = await pressing(['never'])
          // (the 10 s it is waited for pass at once here)
          await page.evaluate(() => { const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => st(f, ms === 10000 ? 300 : ms, ...a) })
          await press('epeat', 2)
          await until(page, () => window.got.length, null, 3000)
          await sleep(300)
          is('a press that is never answered does not block the button', [await mode(page), await got()], [2, ['track']])
          await close()
        },
      ].map((f) => f()))
    },
    // The screen must not go back to what the phone played once it shows the song here.
    async phoneToHere() {
      await Promise.all([
        async () => {
          const { page, click, titles, shuffled, errors, close } = await fromPhone()
          await click(2)
          // (once the question that follows a click has had its answer)
          await until(page, () => { const c = window.fake.calls, i = c.findIndex((x) => x.path === '/me/player/play'); return i >= 0 && c.slice(i).some((x) => x.method === 'GET' && x.path === '/me/player' && Date.now() - x.t > 200) })
          is('Shuffle pressed just after the click goes to this app', await shuffled(), ['dev-app'])
          await sleep(1500)
          is('the song clicked here stays on the screen', await titles(), ['Paper Lanterns', 'Copper Sky'])
          is('no errors after taking over from the phone', errors, [])
          await close()
        },
        async () => {
          const { page, click, titles, close } = await fromPhone()
          // It has the song only after 0.6 s, and the answers take 0.4 s.
          await page.evaluate(() => {
            const f = window.fake, state = f.Player.prototype.state
            let from = 0
            f.Player.prototype.state = function () {
              if (!from && !f.st.remote) { from = Date.now() + 600; setTimeout(f.emit, 620) }
              return Date.now() < from ? null : state.call(this)
            }
            window.slow = 400
          })
          await click(2)
          await sleep(2300)
          is('also when the in-app player is slow to have the song', await titles(), ['Paper Lanterns', 'Copper Sky'])
          await close()
        },
        async () => {
          const { page, click, titles, close } = await fromPhone()
          await click(2)
          await until(page, () => window.titles.length > 1)
          await page.locator('[aria-label="Pause"]').first().dispatchEvent('click')
          await sleep(1800)
          is('and when pause is pressed right away', [await titles(), await page.evaluate(() => window.fake.st.paused), await page.locator('[aria-label="Play"]').count() > 0], [['Paper Lanterns', 'Copper Sky'], true, true])
          await close()
        },
        async () => {
          const { page, close } = await fromPhone()
          const said = () => page.getByText('Music is playing on Phone').count()
          await page.getByRole('button', { name: 'Style', exact: true }).click()
          await page.getByRole('button', { name: 'Move it here' }).click()
          await until(page, () => !document.body.innerText.includes('Music is playing on Phone'), null, 3000)
          let back = 0
          for (let i = 0; i < 12; i++) { await sleep(100); back += await said() }
          is('music moved here by the button does not show as on the phone again', back, 0)
          await close()
        },
        // The phone takes the music back and nobody tells the in-app player.
        async () => {
          const { page, click, close } = await fromPhone()
          await click(2)
          await until(page, () => window.titles.length > 1)
          await page.evaluate(() => {
            const f = window.fake, was = f.Player.prototype.state
            f.Player.prototype.state = function () { const r = f.st.remote; f.st.remote = null; const s = was.call(this); f.st.remote = r; return s }
            f.st.remote = { id: 'phone', name: 'Phone', type: 'Smartphone' }
            f.st.i = 5
          })
          is('music that really moved to a phone still shows as playing there', await until(page, () => document.querySelector('.card b').innerText === 'Radio Silence', null, 9000))
          await close()
        },
      ].map((f) => f()))
    },
  }
}
