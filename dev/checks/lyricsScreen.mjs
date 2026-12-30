// Checks for one part of the app: see the end of dev/check.mjs.
export default ({ open, sleep, is, until, ready, apiCalls }) => ({
  // Minimized long enough that the screen stops being drawn, then back further
  // on in the song: everything is where it belongs from the first picture.
  async lyricsBackFromMinimized() {
    const back = async (style) => {
      const { page, errors, close } = await open({ position: 60300, settings: { mode: 'lyr', lyStyle: style, video: false } })
      await page.waitForSelector('#lyr .ls .wd.on', { state: 'attached' })
      // How far the line being sung is from the middle of the screen, and how much of an earlier line shows.
      await page.evaluate(() => {
        window.off = () => { const r = document.querySelector('.lr.now').getBoundingClientRect(); return Math.round(Math.abs(r.top + r.height / 2 - innerHeight / 2)) }
        window.old = () => Math.max(0, ...[...document.querySelectorAll('.ls .out')].map((x) => +getComputedStyle(x).opacity))
        // (the screen stops being drawn after 15 s: no need to sit through that)
        const later = window.setTimeout.bind(window)
        window.setTimeout = (f, ms, ...a) => later(f, ms === 15000 ? 100 : ms, ...a)
        window.see = (v) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')) }
      })
      // (paused, so that the song stays at the place it is taken to)
      const to = (ms) => page.evaluate((x) => { window.fake.st.paused = true; window.fake.setPos(x); window.fake.emit() }, ms)
      await sleep(900)
      await page.evaluate(() => window.see('hidden'))
      await until(page, () => document.querySelector('.view').hidden)
      await to(68200)
      await until(page, () => document.querySelector('.lr.now, .ls .line:not(.out), .ls .sky:not(.out)')?.textContent.includes('radio'))
      await sleep(700)
      const seen = await page.evaluate(async (wall) => {
        // (only what gets drawn counts: that starts once the view is back)
        const shown = new Promise((r) => new MutationObserver(r).observe(document.querySelector('.view'), { attributes: true }))
        window.see('visible'); await shown
        const out = []
        for (const end = performance.now() + 300; performance.now() < end;) {
          await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
          out.push(wall ? window.off() : window.old())
        }
        return Math.max(...out)
      }, style === 'wall')
      if (style === 'wall') {
        is('back from being minimized, the wall is at the line being sung', seen, (x) => x < 60)
        await page.evaluate(() => document.querySelector('.roll').addEventListener('transitionrun', (e) => { if (e.target.matches('.roll')) window.scrolled = e.propertyName }))
        await to(70100)
        await until(page, () => window.scrolled && window.off() < 60)
        is('and the next line still scrolls into place', await page.evaluate(() => [window.scrolled, window.off() < 60]), ['transform', true])
      } else {
        is(`${style}: back from being minimized, the line before doesn’t show again`, seen, 0)
        await page.evaluate(() => {
          window.ways = new Set()
          new MutationObserver(() => { for (const x of document.querySelectorAll('.ls .out')) window.ways.add(getComputedStyle(x).animationName) }).observe(document.querySelector('.lystage'), { subtree: true, childList: true, attributes: true })
        })
        await to(70100)
        await until(page, () => window.ways.size && !document.querySelector('.ls .out'), null, 3000)
        is(`${style}: the next one still fades out, and is then taken away`, await page.evaluate(() => [[...window.ways], document.querySelectorAll('.ls .out').length]), [[style === 'stars' ? 'lsFar' : 'lsOut'], 0])
      }
      is(`${style}: no errors coming back`, errors, [])
      await close()
    }
    await Promise.all(['wall', 'edit', 'stars'].map(back))
  },
  // The blurred cover fills the whole window on big screens too, and stays as it was on normal ones.
  async lyricsBackFillsWindow() {
    const sizes = [[3440, 1440], [3840, 2160], [1440, 900]]
    const got = []
    for (const [width, height] of sizes) {
      const { page, errors, close } = await open({ width, height, settings: { mode: 'lyr', lyStyle: 'wall', video: false } })
      await page.waitForSelector('#lyr canvas.bg', { state: 'attached' })
      got.push(await page.evaluate(() => { const r = document.querySelector('canvas.bg').getBoundingClientRect(); return [r.left <= 0, r.top <= 0, r.right >= innerWidth, r.bottom >= innerHeight, Math.round(r.width), Math.round(r.height), Math.round(r.left + r.width / 2 - innerWidth / 2), Math.round(r.top + r.height / 2 - innerHeight / 2)] }))
      is(`no errors with the background at ${width}x${height}`, errors, [])
      await close()
    }
    is('the cover covers a 3440 px wide and a 4K window, from edge to edge', got.slice(0, 2).map((x) => x.slice(0, 4)), [[true, true, true, true], [true, true, true, true]])
    is('on a normal window the cover is still 2944 by 1840, centred', got[2], [true, true, true, true, 2944, 1840, 0, 0])
  },
  // Messages over the flat black: the older ones fade under that colour, not through a
  // mask on the whole screen. Every other background keeps the mask.
  async lyricsMessagesFade() {
    const { page, errors, close } = await open({ paused: true, position: 24000, settings: { mode: 'lyr', lyStyle: 'chat', lyBg: 'colour', video: false } })
    await page.waitForSelector('#lyr .ls-chat .bub', { state: 'attached' })
    // (mask on the messages?, colour laid over them?)
    const how = () => page.evaluate(() => {
      const f = document.querySelector('.ls-chat .thread').parentElement, over = getComputedStyle(f, '::after')
      return [getComputedStyle(f).maskImage.startsWith('linear-gradient'), over.backgroundImage.startsWith('linear-gradient') && over.opacity === '1']
    })
    const pick = (name) => page.locator('.lybgs button', { hasText: name }).click()
    await sleep(1100)
    is('on a background colour, Messages fade through a mask', await how(), [true, false])
    await page.getByRole('button', { name: 'Lyric style' }).click()
    await page.locator('#lytab-colour').click()
    await pick('Black')
    is('while the background is still turning black, the mask stays', await how(), [true, false])
    await until(page, () => getComputedStyle(document.querySelector('.ls-chat .frame'), '::after').opacity === '1' && getComputedStyle(document.querySelector('.ls-chat .frame')).maskImage === 'none', null, 3000)
    is('on the flat black, the colour is laid over them instead', await how(), [false, true])
    await pick('Album cover')
    is('over the album cover the mask is back at once', await how(), [true, false])
    is('no errors on Messages', errors, [])
    await close()
  },
  // Left in the moment between asking for full screen and getting it.
  async lyricsLeftEarly() {
    const { page, errors, close } = await open({ settings: { mode: 'lyr', video: false } })
    await page.waitForSelector('#lyr .ls .wd', { state: 'attached' })
    await page.evaluate(() => {
      window.changes = []
      document.addEventListener('fullscreenchange', () => window.changes.push(Boolean(document.fullscreenElement)))
      // (K in the same moment as the click, before the browser can have answered)
      addEventListener('click', () => dispatchEvent(new KeyboardEvent('keydown', { key: 'k' })), { once: true })
    })
    await page.getByRole('button', { name: 'Full screen' }).click()
    await until(page, () => window.changes.length > 1, null, 3000)
    is('leaving before full screen is there still leaves it', await page.evaluate(() => [window.changes, Boolean(document.fullscreenElement), Boolean(document.querySelector('#aes'))]), [[true, false], false, true])
    is('no errors leaving early', errors, [])
    await close()
  },
  // Skipping from a song you picked a style for: it stays until the next song's own
  // look is known. The guess you overruled is never shown.
  async lyricsSkipFromOwnPick() {
    const skip = async (mode, sel, look, last) => {
      const { page, errors, close } = await open({ settings: { mode, lyStyle: 'auto', video: false } })
      await page.evaluate(() => localStorage.setItem('vibe-picks', JSON.stringify({ 'spotify:track:t0': 'dark' })))
      await page.reload()
      await page.waitForSelector(sel + look('dark'), { state: 'attached' })
      await sleep(800) // (long enough for the guess you overruled to be there too)
      await page.evaluate((s) => {
        // (the next song's genres are slow to come, so its guess is too)
        window.fake.respond = (u) => u.pathname === '/v1/artists/a1' && new Promise((r) => setTimeout(() => r(new Response('{"genres":["dance pop"]}')), 700))
        const now = () => document.querySelector(s)?.className.match(/\b(ls|v)-\w+/)?.[0]
        window.looks = [now()]
        new MutationObserver(() => { const c = now(); if (c && c !== window.looks.at(-1)) window.looks.push(c) }).observe(document.body, { subtree: true, childList: true, attributes: true })
        window.fake.skip(1)
      }, sel)
      // (the Aesthetic screen changes looks only between lines)
      await until(page, (w) => window.looks.includes(w), last, 6000)
      return { seen: await page.evaluate(() => window.looks), errors, close }
    }
    await Promise.all([
      ['lyr', '#lyr .ls', (v) => `.ls-${{ dark: 'deep', party: 'neon' }[v]}`, ['ls-deep', 'ls-neon'], 'the Lyrics screen'],
      ['aes', '.lyrics', (v) => `.v-${v}`, ['v-dark', 'v-party'], 'the Aesthetic screen'],
    ].map(async ([mode, sel, look, want, name]) => {
      const { seen, errors, close } = await skip(mode, sel, look, want[1])
      is(`${name} goes straight from your pick to the next song's look`, seen, want)
      is(`no errors on ${name}`, errors, [])
      await close()
    }))
  },
  // The graphics process dies (a driver reset, waking from sleep): every canvas comes
  // back empty. The pictures that are only painted once per song are painted again.
  async lyricsPaintedAgain() {
    const painted = async (name, settings, { minimized, slowCover } = {}) => {
      const { page, browser, errors, close } = await open({ paused: true, position: 4000, settings: { video: false, ...settings } })
      await page.waitForSelector('canvas', { state: 'attached' })
      await sleep(1500) // (the cover is in and any fade is over)
      // (the next song's cover never arrives: the one on the screen stays)
      if (slowCover) {
        await page.route('https://i.scdn.co/**', () => {})
        const before = await page.locator('.lysong').textContent()
        await page.evaluate(() => window.fake.skip(1))
        await until(page, (x) => document.querySelector('.lysong').textContent !== x, before)
        await sleep(300)
      }
      await page.evaluate(() => {
        const read = () => [...document.querySelectorAll('canvas')].map((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data)
        const was = read()
        window.filled = was.map((d) => d.some((v, i) => i % 4 === 3 && v > 0))
        // How far the canvas that changed most is from what it showed.
        window.off = () => Math.max(...read().map((d, n) => d.reduce((s, v, i) => s + Math.abs(v - was[n][i]), 0) / d.length))
        window.lost = 0
        document.addEventListener('contextlost', () => window.lost++, true)
      })
      if (minimized) {
        await page.evaluate(() => {
          const later = window.setTimeout.bind(window)
          window.setTimeout = (f, ms, ...a) => later(f, ms === 15000 ? 100 : ms, ...a)
          window.see = (v) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')) }
          window.see('hidden')
        })
        await until(page, () => document.querySelector('.view').hidden)
      }
      await (await browser.newBrowserCDPSession()).send('Browser.crashGpuProcess')
      const gone = await until(page, () => window.lost > 0, null, 5000)
      if (minimized) await page.evaluate(() => window.see('visible'))
      await until(page, () => window.off() < 1, null, 3000)
      const got = await page.evaluate(() => [window.filled.length, window.filled.every(Boolean), window.off() < 1])
      is(`${name}: painted again after the graphics process died`, [gone, ...got], [true, settings.lyStyle === 'neon' ? 4 : 1, true, true])
      is(`${name}: no errors after that`, errors, [])
      await close()
    }
    await Promise.all([
      painted('the Aesthetic background', { mode: 'aes' }),
      painted('the Neon edge light', { mode: 'lyr', lyStyle: 'neon' }),
      painted('the blurred cover behind the lyrics', { mode: 'lyr', lyStyle: 'sing' }),
      painted('the cover, while the next one is still loading', { mode: 'lyr', lyStyle: 'sing' }, { slowCover: true }),
      painted('the Aesthetic background, minimised at the time', { mode: 'aes' }, { minimized: true }),
    ])
  },
  // Tunnel: words that have sunk away become one picture per group, not one each,
  // which costs an extra pass in every frame. The words being sung keep their own.
  async lyricsTunnelSunk() {
    const { page, errors, close } = await open({ paused: true, position: 1400, settings: { mode: 'lyr', lyStyle: 'deep', video: false } })
    await page.waitForSelector('#lyr .ls-deep .wd', { state: 'attached' })
    const go = async (ms) => { await page.evaluate((x) => { window.fake.setPos(x); window.fake.emit() }, ms); await sleep(800) }
    // For each group: whether it is one that hits, whether it is one picture, and what each word keeps to itself.
    const look = () => page.evaluate(() => [...document.querySelectorAll('.lystage .grp')].map((g) => ({ hit: g.matches('.hit'), own: getComputedStyle(g).willChange, words: [...g.querySelectorAll('.wd')].map((w) => `${getComputedStyle(w).willChange} ${w.getAnimations().length}`) })))
    await go(4600); await go(7600); await go(8800)
    const got = await look(), sunk = got.slice(0, -1).filter((g) => !g.hit)
    is('Tunnel: words that have sunk are drawn as one picture', [sunk.length > 1, [...new Set(sunk.map((g) => g.own))], [...new Set(sunk.flatMap((g) => g.words))]], [true, ['transform'], ['auto 0']])
    is('the words being sung keep their own', [...new Set(got.at(-1).words.map((w) => w.split(' ')[0]))], ['transform'])
    is('no errors as words sink in Tunnel', errors, [])
    await close()
  },
})
