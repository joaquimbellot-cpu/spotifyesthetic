// Checks for one part of the app: see the end of dev/check.mjs.
export default ({ open, sleep, is, until, ready }) => ({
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
})
