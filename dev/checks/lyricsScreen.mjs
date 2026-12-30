// Checks for one part of the app: see the end of dev/check.mjs.
export default ({ open, sleep, is, until, ready, apiCalls }) => ({
  // A push on Messages or Tunnel that runs alone is left to the compositor; one
  // that lands on a running push adds to it, so nothing jumps.
  async lyricPushes() {
    const lines = ['I got money on my mind', 'The table and the chair', 'Nothing on the wall', 'We walk along', '', 'Under the lamp']
    for (const [style, name, target, from, first, second] of [['chat', 'Messages', '.thread', 1150, 4200, 7200], ['deep', 'Tunnel', '.frame', 3000, 12810, 4300]]) {
      const { page, errors, close } = await open({ lines, paused: true, position: from, settings: { mode: 'lyr', lyStyle: style, video: false } })
      await page.waitForSelector('#lyr .wd', { state: 'attached' })
      const go = (ms) => page.evaluate((x) => { window.fake.setPos(x); window.fake.emit() }, ms)
      // Each running push is held 200 ms in, so that it is still there for the next look.
      const pushes = (n) => until(page, ([sel, n]) => document.querySelector(`.lystage ${sel}`).getAnimations().length >= n, [target, n])
        .then(() => page.evaluate((sel) => document.querySelector(`.lystage ${sel}`).getAnimations().map((a) => { if (a.playState !== 'paused') { a.pause(); a.currentTime = 200 } return a.effect.composite }), target))
      await sleep(300)
      await go(first)
      is(`${name}: a push on its own can run on the compositor`, await pushes(1), ['replace'])
      // Where an older message is drawn (its own way of popping in left out), just before and just after the next one arrives.
      if (style === 'chat') await page.evaluate(() => { const old = [...document.querySelectorAll('.lystage .bub')].at(-1); window.spot = () => document.querySelector('.lystage .thread').getBoundingClientRect().top + old.offsetTop; window.was = window.spot() })
      await go(second)
      if (style === 'deep') { await sleep(300); await go(first) }
      is(`${name}: one that lands on it adds to it`, await pushes(2), ['replace', 'add'])
      if (style === 'chat') is('and no message jumps', await page.evaluate(() => {
        document.querySelector('.lystage .thread').getAnimations().at(-1).currentTime = 0
        return Math.abs(window.spot() - window.was)
      }), (x) => x < 1)
      is(`${name}: no errors with pushes`, errors, [])
      await close()
    }
  },
  // The Neon light is worked out once and put on all four sides, so the sides
  // hold the same picture and the strip is not computed again for each one.
  async neonLightPaintedOnce() {
    const { page, errors, close } = await open({ paused: true, position: 1100, settings: { mode: 'lyr', lyStyle: 'neon', video: false } })
    await page.waitForSelector('.edge canvas', { state: 'attached' })
    await page.addInitScript({ content: `(() => { const P = CanvasRenderingContext2D.prototype, cI = P.createImageData, pI = P.putImageData; window.__puts = 0; window.__makes = 0
      P.createImageData = function (...a) { window.__makes++; return cI.apply(this, a) }; P.putImageData = function (...a) { window.__puts++; return pI.apply(this, a) } })()` })
    await page.reload()
    await page.waitForSelector('.edge canvas', { state: 'attached' })
    await sleep(300)
    const r = await page.evaluate(() => ({ makes: window.__makes, puts: window.__puts, same: new Set([...document.querySelectorAll('.edge canvas')].map((c) => c.toDataURL())).size }))
    is('the Neon light is worked out once for its four sides', r.makes * 4 <= r.puts, true)
    is('the four sides of the Neon light show the same picture', r.same, 1)
    is('no errors with the Neon light', errors, [])
    await close()
  },
  // A new line of Constellation reads all its sizes first and then draws the
  // lines between its stars, and it is measured again only when its box changes.
  async constellationLinesMeasuredOnce() {
    const lines = ['We walk along the river and we never look back', 'The table and the chair by the window tonight', 'Nothing on the wall']
    const { page, ctx, errors, close } = await open({ lines, paused: true, position: 1100, settings: { mode: 'lyr', lyStyle: 'stars', video: false, lyBg: 'colour' } })
    await page.waitForSelector('#lyr .ls .wd.on', { state: 'attached' })
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Performance.enable')
    const layouts = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'LayoutCount').value
    const joins = () => page.evaluate(() => [...document.querySelectorAll('.ls .sky:not(.out) .ln')].map((l) => l.getAttribute('style')).join())
    await sleep(1500)
    const before = await layouts()
    await page.evaluate(() => { window.fake.setPos(4500); window.fake.emit() })
    await sleep(900) // the old line has gone by then
    is('a new line with many joined stars is laid out only a few times', await layouts() - before, (n) => n <= 4)
    const wide = await joins()
    await page.setViewportSize({ width: 800, height: 700 })
    await until(page, (was) => [...document.querySelectorAll('.ls .sky .ln')].map((l) => l.getAttribute('style')).join() !== was, wide)
    await page.setViewportSize({ width: 1440, height: 900 })
    await until(page, (was) => [...document.querySelectorAll('.ls .sky .ln')].map((l) => l.getAttribute('style')).join() === was, wide)
    is('its lines follow the window to a new size and back', await joins(), wide)
    is('no errors in the sky', errors, [])
    await close()
  },
  // Only the line being sung is in a layer of its own, so a word's colour fade
  // repaints that line and not the whole wall of lyrics.
  async wallCurrentLineLayer() {
    const { page, errors, close } = await open({ position: 68200, settings: { mode: 'lyr', lyStyle: 'wall', video: false } })
    await page.waitForSelector('.lystage .wd.on', { state: 'attached' })
    is('the Wall line being sung has its own layer', await page.evaluate(() => [getComputedStyle(document.querySelector('.lr.now')).willChange, getComputedStyle(document.querySelector('.lr:not(.now)')).willChange]), ['opacity', 'auto'])
    is('no errors on the wall', errors, [])
    await close()
  },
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
      const { page, errors, close } = await open({ width, height, paused: true, settings: { mode: 'lyr', lyStyle: 'wall', video: false } })
      await page.waitForFunction(() => document.querySelector('.lybg .bg')?.style.getPropertyValue('--art'))
      await page.addStyleTag({ content: '.lystage,.lytop,.lybar,.lykeep{visibility:hidden}' })
      // The four corners, with the cover and without it: they differ where the cover reaches.
      const corners = async () => {
        const png = (await page.screenshot()).toString('base64')
        return page.evaluate(async (data) => {
          const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode()
          const cx = new OffscreenCanvas(img.width, img.height).getContext('2d'); cx.drawImage(img, 0, 0)
          return [[0, 0], [img.width - 1, 0], [0, img.height - 1], [img.width - 1, img.height - 1]].map(([x, y]) => cx.getImageData(x, y, 1, 1).data.slice(0, 3).join())
        }, png)
      }
      const filled = await corners()
      const how = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.lybg .bg')); return [c.backgroundSize, c.backgroundPosition] })
      await page.addStyleTag({ content: '.lybg .bg{visibility:hidden}' })
      const bare = await corners()
      got.push({ reach: filled.map((c, i) => c !== bare[i]), how })
      is(`no errors with the background at ${width}x${height}`, errors, [])
      await close()
    }
    is('the cover covers a 3440 px wide and a 4K window, from edge to edge', got.slice(0, 2).map((x) => x.reach), [[true, true, true, true], [true, true, true, true]])
    is('on a normal window the cover is still 2944 by 1840, centred', [got[2].reach, got[2].how], [[true, true, true, true], ['auto, 2944px 1840px', '50% 50%']])
  },
  // The cover and the shade over it are one picture in the page, not two layers to
  // be blended again under every frame of the words.
  async lyricsBackOnePicture() {
    // (the song's name stays up, to see when a skip has landed)
    const { page, ctx, errors, close } = await open({ position: 10000, settings: { mode: 'lyr', lyStyle: 'edit', lyTitle: true, video: false } })
    const picture = () => page.evaluate(() => document.querySelector('.lybg .bg')?.style.getPropertyValue('--art') || '')
    const next = async (from) => { await until(page, (x) => { const a = document.querySelector('.lybg .bg').style.getPropertyValue('--art'); return a && a !== x }, from); return picture() }
    await page.waitForSelector('#lyr .ls .wd', { state: 'attached' })
    const first = await next('')
    const cdp = await ctx.newCDPSession(page)
    let layers = []
    cdp.on('LayerTree.layerTreeDidChange', (e) => { layers = e.layers || layers })
    await cdp.send('DOM.enable'); await cdp.send('LayerTree.enable')
    await sleep(800)
    const own = []
    for (const l of layers) if (l.drawsContent && l.backendNodeId) {
      const at = (await cdp.send('DOM.describeNode', { backendNodeId: l.backendNodeId }).catch(() => null))?.node.attributes || []
      const name = at[at.indexOf('class') + 1] || ''
      if (/(^| )(bg|lyshade|lybg)( |$)/.test(name)) own.push(name)
    }
    is('neither the cover nor its shade is a layer of its own', [layers.length > 1, own], [true, []])
    is('the shade is part of the cover’s picture', await page.evaluate(() => [[...document.querySelector('.lybg').children].map((x) => x.className), /^radial-gradient\(.*url\("data:image\/png/.test(getComputedStyle(document.querySelector('.lybg .bg')).backgroundImage)]), [['bg'], true])
    // Two skips, with the cover of the song in between slow to arrive.
    let arrive
    const held = new Promise((r) => { arrive = r })
    await page.route('https://i.scdn.co/image/1-*', async (route) => { await held; route.fallback() })
    const title = () => page.locator('.lysong').textContent()
    let was = await title()
    await page.evaluate(() => window.fake.skip(1))
    await until(page, (x) => document.querySelector('.lysong').textContent !== x, was)
    await sleep(500)
    is('the cover stays until the next one has arrived', await picture() === first)
    await page.evaluate(() => window.fake.skip(1))
    const third = await next(first)
    arrive()
    await sleep(700)
    is('a cover that arrives late does not replace the one after it', [third !== first, await picture() === third], [true, true])
    // A cover that never comes: the plain dark fill, as before.
    await page.route('https://i.scdn.co/image/3-*', (route) => route.abort())
    await page.evaluate(() => window.fake.skip(1))
    await next(third)
    const fill = await page.evaluate(async () => {
      const img = new Image(); img.src = document.querySelector('.lybg .bg').style.getPropertyValue('--art').slice(4, -1).replace(/"/g, ''); await img.decode()
      const cx = new OffscreenCanvas(img.width, img.height).getContext('2d'); cx.drawImage(img, 0, 0)
      return [...cx.getImageData(32, 20, 1, 1).data]
    })
    is('a cover that cannot be loaded gives the plain dark fill', fill, (c) => [11, 12, 19, 255].every((v, i) => Math.abs(c[i] - v) < 3))
    is('no errors changing covers', errors, [])
    await close()
    // Under a music video the shade lies over the video, so it is not in the picture.
    const v = await open({ paused: true, settings: { mode: 'lyr', lyStyle: 'edit', lyBg: 'video' } })
    await v.page.waitForFunction(() => document.querySelector('.lybg .bg')?.style.getPropertyValue('--art'))
    is('with a music video the shade is its own layer over the video, and not in the cover', await v.page.evaluate(() => [getComputedStyle(document.querySelector('.lybg .bg')).backgroundImage.startsWith('url('), document.querySelector('.lybg > :last-child').className, getComputedStyle(document.querySelector('.lyshade')).backgroundColor]), [true, 'lyshade', 'rgba(0, 0, 0, 0.45)'])
    is('no errors with a music video background', v.errors, [])
    await v.close()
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
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await pick('Black')
    is('with less motion asked for, the black is laid over them and the mask goes at once', await how(), [false, true])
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
    const painted = async (name, settings, { minimized } = {}) => {
      const { page, browser, errors, close } = await open({ paused: true, position: 4000, settings: { video: false, ...settings } })
      await page.waitForSelector('canvas', { state: 'attached' })
      await sleep(1500) // (the cover is in and any fade is over)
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
    // The cover behind the lyrics is not a canvas of the app's: the screen itself is
    // compared, and a canvas off the screen tells when the graphics process is gone.
    const cover = async (name, { slowCover } = {}) => {
      const { page, browser, errors, close } = await open({ paused: true, position: 4000, settings: { mode: 'lyr', lyStyle: 'sing', video: false } })
      await page.waitForSelector('#lyr .ls .wd', { state: 'attached' })
      await sleep(1500)
      // (the next song's cover never arrives: the one on the screen stays)
      if (slowCover) {
        await page.route('https://i.scdn.co/**', () => {})
        const before = await page.locator('.lysong').textContent()
        await page.evaluate(() => window.fake.skip(1))
        await until(page, (x) => document.querySelector('.lysong').textContent !== x, before)
      }
      await sleep(1000)
      const was = await page.screenshot()
      const hide = await page.addStyleTag({ content: '.lybg .bg{visibility:hidden}' })
      const seen = !was.equals(await page.screenshot()) // (the cover is in the picture compared)
      await hide.evaluate((x) => x.remove())
      await page.evaluate(() => {
        const cv = Object.assign(document.createElement('canvas'), { width: 300, height: 300 })
        cv.style.cssText = 'position:fixed;left:-999px'
        cv.getContext('2d').fillRect(0, 0, 300, 300)
        document.body.append(cv)
        cv.addEventListener('contextlost', () => { window.lost = true })
      })
      await (await browser.newBrowserCDPSession()).send('Browser.crashGpuProcess')
      const gone = await until(page, () => window.lost, null, 5000)
      let back = false
      for (let i = 0; i < 20 && !back; i++) { await sleep(150); back = was.equals(await page.screenshot()) }
      is(`${name}: there again after the graphics process died`, [seen, gone, back], [true, true, true])
      is(`${name}: no errors after that`, errors, [])
      await close()
    }
    await Promise.all([
      painted('the Aesthetic background', { mode: 'aes' }),
      painted('the Neon edge light', { mode: 'lyr', lyStyle: 'neon' }),
      cover('the blurred cover behind the lyrics'),
      cover('the cover, while the next one is still loading', { slowCover: true }),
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
  // The seek bar is not moved along while it has faded away, and is right again as
  // soon as the mouse brings it back.
  async lyricsSeekBarAsleep() {
    const { page, errors, close } = await open({ position: 10000, songMs: 60000, settings: { mode: 'lyr', video: false } })
    await page.waitForSelector('#lyr.idle .lybar .prog input')
    await sleep(500)
    // (how often the bar is redrawn in two and a half seconds: ten times when it is in sight)
    const drawn = () => page.evaluate(async () => {
      let n = 0
      const see = new MutationObserver((l) => { n += l.length })
      see.observe(document.querySelector('.lybar .prog input'), { attributeFilter: ['style'] })
      await new Promise((r) => setTimeout(r, 2500))
      see.disconnect()
      return n
    })
    is('the faded seek bar is left alone', await drawn(), (n) => n < 3)
    await page.mouse.move(600, 400)
    // How far the bar and its clock are from the song, in seconds.
    const off = await page.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
      const [m, s] = document.querySelector('.lybar .prog span').textContent.split(':')
      const at = window.fake.position() / 1000
      return [document.querySelector('.lybar .prog input').value * 0.06 - at, m * 60 + +s - at].map(Math.abs)
    })
    is('the mouse brings it back at the right place', off, (x) => x[0] < 1 && x[1] < 1.5)
    is('and it moves along again', await drawn(), (n) => n > 6)
    is('no errors with the seek bar', errors, [])
    await close()
  },
  // The focus ring glides when it jumps and only then: a glide on every tick never
  // ends, and the glowing ring is painted again on every frame.
  async focusRingAtRest() {
    const { page, errors, close } = await open({ settings: { mode: 'foc' } })
    // Ten minutes of the 25 are left, so that there is something to jump from.
    const some = async () => {
      await page.evaluate(() => localStorage.setItem('focus-timer', JSON.stringify({ preset: 0, phase: 'focus', running: false, left: 600000, done: 0 })))
      await page.reload()
      await page.waitForSelector('.ring .prog')
      await page.evaluate(() => {
        window.glides = []
        for (const type of ['transitionrun', 'transitionend', 'transitioncancel']) {
          document.querySelector('.ring .prog').addEventListener(type, (e) => { if (e.propertyName === 'stroke-dashoffset') window.glides.push(type === 'transitionend' ? e.elapsedTime : type.slice(10)) })
        }
        const title = Object.getOwnPropertyDescriptor(Document.prototype, 'title')
        window.titled = 0
        Object.defineProperty(document, 'title', { configurable: true, get: () => title.get.call(document), set: (v) => { window.titled++; title.set.call(document, v) } })
      })
    }
    // What the ring did in the next while: its glides, and how far it moved each time.
    const watch = (ms) => page.evaluate(async (time) => {
      const ring = document.querySelector('.ring .prog'), at = () => +ring.getAttribute('stroke-dashoffset'), steps = []
      let was = at()
      const seen = new MutationObserver(() => { steps.push(Math.abs(at() - was)); was = at() })
      seen.observe(ring, { attributeFilter: ['stroke-dashoffset'] })
      await new Promise((r) => setTimeout(r, time))
      seen.disconnect()
      return { glides: window.glides.splice(0), moves: steps.length, usual: steps.sort((a, b) => a - b)[steps.length >> 1] || 0 }
    }, ms)
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    const whole = ['run', 0.3]

    await some()
    await sleep(2500) // (the song and the lists arrive, each of which draws the screen again)
    await page.evaluate(() => { window.titled = 0 })
    await sleep(700)
    is('a timer that is stopped is left alone', await page.evaluate(() => window.titled), 0)
    await page.keyboard.press('t')
    const going = await watch(1500)
    is('a running timer moves its ring without gliding', [going.glides, going.moves > 2], [[], true])
    await click('Skip to next phase')
    is('skipping glides the whole way to the break', (await watch(900)).glides, whole)
    const rest = await watch(1500)
    is('a short break moves its ring in steps too small to see', [rest.glides, rest.moves > 8, rest.usual < 0.35], [[], true, true])
    await some()
    await click('Reset timer')
    is('reset glides the whole way back', (await watch(900)).glides, whole)
    await some()
    await page.keyboard.press('t')
    await sleep(500)
    await click('50 / 10')
    is('choosing another length glides the whole way', (await watch(900)).glides, whole)
    await some()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await click('Reset timer')
    is('with reduced motion the ring does not glide', (await watch(600)).glides, [])
    is('no errors on the focus ring', errors, [])
    await close()
  },
  // The thin line under the song on Focus moves along without laying the page out.
  async focusSongLine() {
    const { page, ctx, errors, close } = await open({ position: 45000, songMs: 90000, settings: { mode: 'foc', focusClock: false } })
    await page.waitForSelector('.fline i', { state: 'attached' })
    await page.waitForFunction(() => window.fake.st.listed)
    await sleep(1500)
    // (how much of the line is drawn, how much of the song has played)
    const at = () => page.evaluate(() => [document.querySelector('.fline i').getBoundingClientRect().width / document.querySelector('.fline').getBoundingClientRect().width, window.fake.position() / 90000])
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Performance.enable')
    const layouts = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'LayoutCount').value
    const one = await at(), before = await layouts()
    await sleep(2500)
    const laid = (await layouts()) - before, two = await at()
    is('the song line is as long as the song has got', [one, two].map(([line, song]) => Math.abs(line - song) < 0.02), [true, true])
    is('and it grows as the song plays', two[0] - one[0] > 0.01)
    is('without laying the page out', laid, 0)
    is('no errors on the song line', errors, [])
    await close()
  },
})
