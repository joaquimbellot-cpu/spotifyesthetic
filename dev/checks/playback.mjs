// Checks for one part of the app: see the end of dev/check.mjs.
export default ({ open, sleep, is, until, ready }) => {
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

  return {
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
    // Music you do want is still helped along when it stalls.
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
  }
}
