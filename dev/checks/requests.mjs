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
  }
}
