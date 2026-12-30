// Checks for one part of the app: see the end of dev/check.mjs.
export default ({ open, sleep, is, until }) => ({
  // The remembered videos: searches still under way must not undo each other.
  async videoCache() {
    const { page, close } = await open()
    // A made-up YouTube: searches answer after a while, and the player only notes which video it was given.
    await page.addInitScript(() => {
      localStorage.setItem('own-youtube-key', 'k')
      window.ytWait = 600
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
    await sleep(900)
    is('songs skipped quickly are all remembered', [await searches(), Object.keys(await cache()).length], [6, 6])
    // A video turns out to be unplayable while the search for another song is still under way.
    const uri = await page.evaluate(() => window.fake.cur())
    const id = (await cache())[uri]
    await page.evaluate(() => { window.ytWait = 2000 })
    await skip(1); await searched(7); await skip(-1)
    await until(page, (id) => window.ytPlayer.id === id, id)
    await page.evaluate(() => window.ytPlayer.events.onError())
    await sleep(2200)
    const after = await cache()
    is('an unplayable video stays given up on', [Object.keys(after).length, after[uri]], [7, null])
    await close()
  },
})
