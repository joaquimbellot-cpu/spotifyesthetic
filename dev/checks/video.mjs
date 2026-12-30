// Checks for one part of the app: see the end of dev/check.mjs.
export default ({ open, sleep, is, until }) => ({
  // The remembered videos: searches still under way must not undo each other.
  async videoCache() {
    const { page, close } = await open()
    // A made-up YouTube: searches answer after a while, and the player only notes which video it was given.
    await page.addInitScript(() => {
      localStorage.setItem('own-youtube-key', 'k')
      window.ytWait = 1500
      window.fake.respond = (u) => u.hostname === 'www.googleapis.com' && new Promise((r) => setTimeout(() => r(new Response(JSON.stringify({ items: [{ id: { videoId: u.searchParams.get('q') }, snippet: { title: '', channelTitle: '' } }] }))), window.ytWait))
      window.YT = { Player: class { constructor(el, o) { window.ytPlayer = this; this.events = o.events; setTimeout(() => o.events.onReady({ target: this })) } mute() {} loadVideoById(v) { this.id = v.videoId } destroy() {} } }
    })
    await page.reload()
    const cache = () => page.evaluate(() => JSON.parse(localStorage.getItem('yt-cache-v1') || '{}'))
    const searches = () => page.evaluate(() => window.fake.calls.filter((c) => c.host === 'www.googleapis.com').length)
    const searched = (n) => until(page, (n) => window.fake.calls.filter((c) => c.host === 'www.googleapis.com').length >= n, n)
    const skip = (d) => page.evaluate((d) => window.fake.skip(d), d)
    await until(page, () => localStorage.getItem('yt-cache-v1'))
    for (let n = 2; n <= 6; n++) { await skip(1); await searched(n); await sleep(100) }
    await sleep(1800)
    is('songs skipped quickly are all remembered', [await searches(), Object.keys(await cache()).length], [6, 6])
    // A video turns out to be unplayable while the search for another song is still under way.
    const uri = await page.evaluate(() => window.fake.cur())
    const id = (await cache())[uri]
    await page.evaluate(() => { window.ytWait = 2000 })
    await skip(1); await searched(7); await skip(-1)
    await until(page, (id) => window.ytPlayer.id === id, id)
    await page.evaluate(() => window.ytPlayer.events.onError({ data: 150 }))
    await sleep(2200)
    const after = await cache()
    is('an unplayable video stays given up on', [Object.keys(after).length, after[uri]], [7, null])
    await close()
  },

  // Every search costs a hundredth of the day's free quota, so songs you only skip past aren't searched.
  async videoSkips() {
    const { page, close } = await open()
    await page.addInitScript(() => {
      localStorage.setItem('own-youtube-key', 'k')
      window.fake.respond = (u) => u.hostname === 'www.googleapis.com' && (window.ytSpent
        ? new Response(JSON.stringify({ error: { errors: [{ reason: 'quotaExceeded' }] } }), { status: 403 })
        : new Response(JSON.stringify({ items: [{ id: { videoId: u.searchParams.get('q') }, snippet: { title: '', channelTitle: '' } }] })))
      window.YT = { Player: class { constructor(el, o) { setTimeout(() => o.events.onReady({ target: this })) } mute() {} loadVideoById() {} destroy() {} } }
    })
    await page.reload()
    const searches = () => page.evaluate(() => window.fake.calls.filter((c) => c.host === 'www.googleapis.com').length)
    const skip = (d) => page.evaluate((d) => window.fake.skip(d), d)
    const remembered = () => until(page, () => window.fake.cur() in JSON.parse(localStorage.getItem('yt-cache-v1') || '{}'))
    await remembered()
    await sleep(1600)
    let before = await searches()
    await skip(1); await sleep(200)
    is('a single skip searches at once', await searches() - before, 1)
    await sleep(1500)
    before = await searches()
    for (let n = 0; n < 6; n++) { await skip(1); await sleep(150) }
    await remembered()
    await sleep(700)
    is('six quick skips search only the first and last song', await searches() - before, 2)
    // A song already looked up isn't held back, however quickly you get to it.
    await skip(-6); await sleep(100); await skip(1); await sleep(900)
    is('songs skipped past are not searched later', await searches() - before, 2)
    // The quota runs out: Style says why there are no new videos.
    const note = async () => {
      await page.getByRole('button', { name: 'Style', exact: true }).click()
      const n = await page.locator('.dlg', { hasText: 'daily limit' }).count()
      await page.getByRole('button', { name: 'Done' }).click()
      return n
    }
    is('no word of a limit while searches work', await note(), 0)
    await sleep(1600)
    await page.evaluate(() => { window.ytSpent = true })
    before = await searches()
    await skip(3); await sleep(300)
    is('a used-up YouTube limit is explained under Style', [await searches() - before, await note()], [1, 1])
    await page.evaluate(() => { window.ytSpent = false })
    await sleep(1600)
    await skip(1); await remembered()
    is('the explanation goes once a search works again', await note(), 0)
    await close()
  },

  // YouTube's errors: only a video that can never play is given up on; a passing error keeps it.
  async videoErrors() {
    const start = async (code) => {
      const { page, close } = await open()
      await page.addInitScript(() => {
        localStorage.setItem('own-youtube-key', 'k')
        window.fake.respond = (u) => u.hostname === 'www.googleapis.com' && new Response(JSON.stringify({ items: [{ id: { videoId: u.searchParams.get('q') }, snippet: { title: '', channelTitle: '' } }] }))
        window.YT = { Player: class { constructor(el, o) { window.ytPlayer = this; this.events = o.events; this.state = -1; setTimeout(() => o.events.onReady({ target: this })) } mute() {} getPlayerState() { return this.state } loadVideoById(v) { this.id = v.videoId; this.state = 1; setTimeout(() => this.events.onStateChange({ data: 1 })) } destroy() {} } }
      })
      await page.reload()
      const uri = await page.evaluate(() => window.fake.cur())
      await until(page, () => window.ytPlayer?.id && document.querySelector('.ytbg.on'))
      const id = await page.evaluate(() => window.ytPlayer.id)
      await page.evaluate((code) => window.ytPlayer.events.onError({ data: code }), code)
      await sleep(200)
      const shown = await page.evaluate(() => document.querySelector('.ytbg').classList.contains('on'))
      const cache = await page.evaluate(() => JSON.parse(localStorage.getItem('yt-cache-v1') || '{}'))
      await close()
      return { uri, id, shown, cache }
    }
    const temp = await start(5)
    is('a playback error hides the video for this play', temp.shown, false)
    is('a playback error keeps the remembered video', temp.cache[temp.uri], temp.id)
    const gone = await start(150)
    is('a video that cannot be embedded is forgotten', gone.cache[gone.uri], null)
    is('a video that cannot be embedded is hidden', gone.shown, false)
  },

  // The next song's video never comes: the album card has to come back.
  async videoNever() {
    const start = async (how) => {
      const { page, close } = await open()
      await page.addInitScript(() => {
        localStorage.setItem('own-youtube-key', 'k')
        window.fake.respond = (u) => u.hostname === 'www.googleapis.com' && (window.ytSilent ? new Promise(() => {})
          : new Response(JSON.stringify({ items: [{ id: { videoId: u.searchParams.get('q') }, snippet: { title: '', channelTitle: '' } }] })))
        window.YT = { Player: class { constructor(el, o) { this.events = o.events; this.state = -1; setTimeout(() => o.events.onReady({ target: this })) }
          mute() {} seekTo() {} pauseVideo() {} playVideo() {} destroy() {} getPlayerState() { return this.state } getCurrentTime() { return 0 } getDuration() { return 200 }
          loadVideoById() { this.state = window.ytStuck ? 3 : 1; if (!window.ytStuck) setTimeout(() => this.events.onStateChange({ data: 1, target: this })) } } }
      })
      await page.reload()
      await until(page, () => document.querySelector('.ytbg.on'))
      await how(page); await sleep(500)
      const gone = await page.evaluate(() => getComputedStyle(document.querySelector('.stage')).display)
      const back = await until(page, () => getComputedStyle(document.querySelector('.stage')).display !== 'none', null, 10000)
      await close()
      return [gone, back]
    }
    const [stuck, silent] = await Promise.all([
      start(async (page) => { await page.evaluate(() => { window.ytStuck = true; window.fake.skip(1) }); await sleep(1500); await page.evaluate(() => window.fake.skip(1)); await sleep(150); await page.evaluate(() => window.fake.skip(-1)) }),
      start((page) => page.evaluate(() => { window.ytSilent = true; window.fake.skip(1) })),
    ])
    is('a video that never starts gives the card back, also after next and previous', stuck, ['none', true])
    is('and so does a search that is never answered', silent, ['none', true])
  },

  // A video that has faded out must not go on decoding: the next song may have none.
  async videoRest() {
    const { page, close } = await open()
    // Only the songs named in ytNone have no video. The player notes when it is paused, and can be made slow to start.
    await page.addInitScript(() => {
      localStorage.setItem('own-youtube-key', 'k')
      window.ytNone = new Set()
      window.fake.respond = (u) => u.hostname === 'www.googleapis.com' && (window.ytSpent
        ? new Response('{}', { status: 403 })
        : new Response(JSON.stringify({ items: window.ytNone.has(window.fake.cur()) ? [] : [{ id: { videoId: u.searchParams.get('q') }, snippet: { title: '', channelTitle: '' } }] })))
      window.YT = { Player: class {
        constructor(el, o) { window.ytPlayer = this; this.events = o.events; this.state = -1; this.pauses = []; this.loads = 0; setTimeout(() => o.events.onReady({ target: this })) }
        set(s) { this.state = s; this.events.onStateChange({ data: s, target: this }) }
        start() { if (!window.ytSlow) setTimeout(() => this.set(1)) }
        mute() {} seekTo() {} destroy() {} getPlayerState() { return this.state }
        loadVideoById(v) { this.id = v.videoId; this.loads++; this.state = -1; this.start() }
        playVideo() { this.start() }
        pauseVideo() { this.pauses.push(performance.now()); this.set(2) }
      } }
    })
    await page.reload()
    const shown = () => until(page, () => window.ytPlayer?.state === 1 && document.querySelector('.ytbg.on'))
    const player = () => page.evaluate(() => ({ state: window.ytPlayer.state, pauses: window.ytPlayer.pauses.length, loads: window.ytPlayer.loads }))
    await shown()
    await sleep(1600)
    // The next song has no video.
    const after = await page.evaluate(async () => {
      window.fake.skip(1); window.ytNone.add(window.fake.cur())
      const at = performance.now()
      await new Promise((r) => setTimeout(r, 900))
      return window.ytPlayer.pauses.map((t) => t - at)
    })
    is('a song without a video pauses the old one once it has faded out', after.length === 1 && after[0] >= 450, true)
    await page.evaluate(() => window.fake.skip(-1))
    await shown()
    is('going back plays and shows it again, without loading it anew', await player(), { state: 1, pauses: 1, loads: 1 })
    // There and back before it has faded out.
    await sleep(1600)
    await page.evaluate(() => { window.fake.skip(1); setTimeout(() => window.fake.skip(-1), 100) })
    await sleep(1500)
    is('a video that is wanted again in time is not paused', await player(), { state: 1, pauses: 1, loads: 1 })
    // The search fails.
    await sleep(100)
    await page.evaluate(() => { window.ytSpent = true; window.fake.skip(3) })
    await until(page, () => window.ytPlayer.state === 2)
    is('a failed search pauses the old video too', await player(), { state: 2, pauses: 2, loads: 1 })
    // A video still loading when its song is left, which starts afterwards.
    await sleep(1600)
    await page.evaluate(() => { window.ytSpent = false; window.ytSlow = true; window.fake.skip(1) })
    await until(page, () => window.ytPlayer.loads === 2)
    await sleep(1600)
    await page.evaluate(() => { window.fake.skip(1); window.ytNone.add(window.fake.cur()) })
    await sleep(800)
    await page.evaluate(() => window.ytPlayer.set(1))
    is('a video that only starts after its song is gone is paused', (await player()).state, 2)
    await close()
  },

  // Which search result is taken. YouTube sends its titles HTML-escaped.
  async videoChoice() {
    const by = (name) => [{ name }]
    // Each song with its results as [id, title, channel]; the id to take is 'right'.
    const songs = [
      ['an apostrophe in the name', "Don't Go", 'Ivory Drive', ['right', 'Ivory Drive - Don&#39;t Go (Music Video)'], ['other', 'Ivory Drive - Other Song (Official Video)']],
      ['a curly apostrophe in the name', 'Don’t Stay', 'Ivory Drive', ['other', 'Ivory Drive - Other Song (Official Video)'], ['right', 'Ivory Drive - Don&#39;t Stay (Official Video)']],
      ['an & in the artist', 'Salt & Smoke', 'Coast & Co', ['other', 'Salt &amp; Smoke (Official Video)', 'Some Fan'], ['right', 'Salt &amp; Smoke (Official Video)', 'Coast &amp; Co']],
      ['"live" inside a word of the name', 'Alive', 'Ivory Drive', ['other', 'Ivory Drive - Other Song (Official Video)'], ['right', 'Ivory Drive - Alive (Official Video)']],
      ['live and lyric videos still lose', 'Low Tide', 'Ivory Drive', ['live', 'Ivory Drive - Low Tide (Official Video) (Live)'], ['lyrics', 'Ivory Drive - Low Tide (Official Lyrics Video)'], ['right', 'Ivory Drive - Low Tide']],
      ['a lyric video written as one word still loses', 'High Tide', 'Ivory Drive', ['lyrics', 'Ivory Drive - High Tide (Offizielles Lyricvideo)'], ['right', 'Ivory Drive - High Tide (Offizielles Video)']],
      ['a live version written as one word still loses', 'Open Sea', 'Ivory Drive', ['live', 'Ivory Drive - Open Sea (Liveversion)'], ['right', 'Ivory Drive - Open Sea']],
    ]
    const { page, close } = await open({ tracks: songs.map(([, name, artist]) => ({ name, artists: by(artist) })) })
    await page.addInitScript((songs) => {
      localStorage.setItem('own-youtube-key', 'k')
      window.fake.respond = (u) => {
        if (u.hostname !== 'www.googleapis.com') return
        const [, , artist, ...found] = songs.find(([, name, artist]) => u.searchParams.get('q').startsWith(`${artist} ${name} `))
        const channel = artist.replace('&', '&amp;')
        return new Response(JSON.stringify({ items: found.map(([videoId, title, channelTitle = channel]) => ({ id: { videoId }, snippet: { title, channelTitle } })) }))
      }
      window.YT = { Player: class { constructor(el, o) { setTimeout(() => o.events.onReady({ target: this })) } mute() {} loadVideoById() {} destroy() {} } }
    }, songs)
    await page.reload()
    for (const [i, [what]] of songs.entries()) {
      if (i) await page.evaluate(() => window.fake.skip(1))
      const uri = `spotify:track:t${i}`
      await until(page, (uri) => uri in JSON.parse(localStorage.getItem('yt-cache-v1') || '{}'), uri)
      is(`the right video: ${what}`, await page.evaluate((uri) => JSON.parse(localStorage.getItem('yt-cache-v1') || '{}')[uri], uri), 'right')
    }
    await close()
  },

  // A YouTube frame that fails to load (no network just after waking up) never gets ready.
  async videoFrame() {
    const { page, close } = await open()
    await page.addInitScript(() => {
      localStorage.setItem('own-youtube-key', 'k')
      window.ytMade = 0
      window.fake.respond = (u) => u.hostname === 'www.googleapis.com' && new Response(JSON.stringify({ items: [{ id: { videoId: u.searchParams.get('q') }, snippet: { title: '', channelTitle: '' } }] }))
      window.YT = { Player: class {
        constructor(el, o) { window.ytMade++; this.events = o.events; this.state = -1; if (!window.ytDead) setTimeout(() => o.events.onReady({ target: this })) }
        mute() {} seekTo() {} playVideo() {} pauseVideo() {} destroy() {} getPlayerState() { return this.state }
        loadVideoById() { this.state = 1; setTimeout(() => this.events.onStateChange({ data: 1 })) }
      } }
    })
    await page.reload()
    const video = () => until(page, () => document.querySelector('#aes.mvon') && document.querySelector('.ytbg.on'))
    const look = () => page.evaluate(() => ({ layout: document.querySelector('#aes').classList.contains('mvon'), card: getComputedStyle(document.querySelector('.stage')).display !== 'none' }))
    // Off and on again makes a new player, as coming back to a window that was hidden does.
    const again = async () => {
      await page.getByRole('button', { name: 'Style', exact: true }).click()
      const t = page.getByRole('button', { name: 'Music video background' })
      await t.click(); await t.click()
      await page.getByRole('button', { name: 'Done' }).click()
    }
    await video()
    await page.evaluate(() => {
      window.ytDropped = 0
      new MutationObserver(() => { if (!document.querySelector('#aes.mvon')) window.ytDropped++ }).observe(document.querySelector('#aes'), { attributeFilter: ['class'] })
      window.fake.skip(1)
    })
    await sleep(1500)
    is('from video to video the layout stays', [await video(), await page.evaluate(() => window.ytDropped)], [true, 0])
    await page.evaluate(() => { window.ytDead = true })
    await again()
    await until(page, () => !document.querySelector('#aes.mvon'), null, 11000)
    is('a player that never gets ready gives the album card back', await look(), { layout: false, card: true })
    await sleep(100)
    await page.evaluate(() => { window.ytDead = false; window.fake.skip(1) })
    is('the next song makes a new player and shows its video', [await video(), await page.evaluate(() => window.ytMade)], [true, 3])
    await page.evaluate(() => { window.ytDead = true })
    await again()
    await page.evaluate(() => { window.ytDead = false; window.dispatchEvent(new Event('online')) })
    is('the network coming back makes a new player at once', [await video(), await page.evaluate(() => window.ytMade)], [true, 5])
    await page.evaluate(() => { window.dispatchEvent(new Event('online')); window.fake.skip(1) })
    await sleep(1500)
    is('a working player is kept', [await video(), await page.evaluate(() => window.ytMade)], [true, 5])
    await close()
  },

  // A seek that has to fill the buffer resumes late: the video must still catch up, not be moved for ever.
  async videoSync() {
    // A player with its own clock. A seek takes ytRefill ms (only the first one with ytOnce), and lands ytShort seconds short.
    const start = async () => {
      const { page, close } = await open({ songMs: 600000 })
      await page.addInitScript(() => {
        localStorage.setItem('own-youtube-key', 'k')
        window.ytRefill = window.ytShort = 0
        window.fake.respond = (u) => u.hostname === 'www.googleapis.com' && new Response(JSON.stringify({ items: [{ id: { videoId: u.searchParams.get('q') }, snippet: { title: '', channelTitle: '' } }] }))
        window.YT = { Player: class {
          constructor(el, o) { window.ytPlayer = this; this.events = o.events; this.state = -1; this.seeks = []; setTimeout(() => o.events.onReady({ target: this })) }
          mute() {} destroy() {} playVideo() {} pauseVideo() {} getPlayerState() { return this.state }
          getCurrentTime() { return this.from + (this.state === 1 ? (performance.now() - this.at) / 1000 : 0) }
          run(from) { this.from = from; this.at = performance.now(); this.state = 1; this.events.onStateChange({ data: 1 }) }
          loadVideoById(v) { setTimeout(() => this.run(v.startSeconds)) }
          seekTo(t) {
            this.seeks.push(t - window.fake.position() / 1000)
            this.from = t - window.ytShort; this.state = 3
            if (window.ytRefill) setTimeout(() => this.run(this.from), window.ytRefill)
            else this.run(this.from)
            if (window.ytOnce) window.ytRefill = 0
          }
        } }
      })
      await page.reload()
      await until(page, () => window.ytPlayer?.state === 1 && document.querySelector('.ytbg.on'))
      // Puts the video 3 s behind, and gives the number of seeks in the time after.
      const behind = async (ms, refill, short = 0, once = false) => {
        await page.evaluate(([refill, short, once]) => { Object.assign(window, { ytRefill: refill, ytShort: short, ytOnce: once }); window.ytPlayer.seeks = []; window.ytPlayer.from -= 3 }, [refill, short, once])
        await sleep(ms)
        return page.evaluate(() => window.ytPlayer.seeks.length)
      }
      // The slider is moved: gives how far from the song each seek then aimed.
      const move = async () => {
        await page.evaluate(() => { window.ytShort = 0; window.ytPlayer.seeks = []; window.fake.setPos(window.fake.position() + 60000); window.fake.emit() })
        await sleep(1500)
        return page.evaluate(() => window.ytPlayer.seeks)
      }
      const lag = () => page.evaluate(() => Math.abs(window.fake.position() / 1000 - window.ytPlayer.getCurrentTime()))
      return { close, behind, move, lag }
    }
    const slow = async () => {
      const { close, behind, move, lag } = await start()
      is('a video that falls behind is moved once', await behind(1600, 0), 1)
      is('a short refill needs no second try', await behind(2200, 600), 1)
      is('after a slow refill it aims ahead and catches up', [await behind(5500, 1500), await lag() < 1.2], [2, true])
      await move()
      // Only the first seek is slow: the next place is buffered already, so aiming ahead overshoots.
      is('a video that lands ahead of the song is put back at once', [await behind(4500, 1500, 0, true), await lag() < 1.2], [3, true])
      await close()
    }
    const stuck = async () => {
      const { close, behind, move } = await start()
      is('a video that cannot catch up is left alone for longer each time', await behind(3500, 0, 8), 2)
      is('moving to another place in the song is still followed at once, without aiming ahead', (await move()).map((d) => Math.abs(d) < 0.5), [true])
      await close()
    }
    await Promise.all([slow(), stuck()])
  },
})
