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
  }
}
