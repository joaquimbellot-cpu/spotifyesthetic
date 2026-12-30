// Checks for one part of the app: see the end of dev/check.mjs.
export default ({ open, sleep, is, until, ready, apiCalls }) => ({
  async jumpBackIn() {
    const { page, errors, close } = await open()
    await ready(page)
    await page.keyboard.press('l')
    const kept = async (uri) => { await sleep(150); return page.evaluate((u) => { const r = JSON.parse(localStorage.getItem('recent-picks')).list.find((x) => x.uri === u); return [r.image, r.sub] }, uri) }
    const section = (name) => page.locator('.lib section', { has: page.getByRole('heading', { name, exact: true }) })
    const again = (name) => section('Jump back in').getByLabel(`Play ${name}`, { exact: true }).click()
    // Play something found by searching, then the same thing from Jump back in.
    const twice = async (term, heading) => {
      await page.fill('#libq', term)
      const tile = section(heading).locator('.tile').first()
      const name = await tile.locator('b').innerText()
      await tile.locator('.tileplay').click()
      await sleep(150)
      const uri = await page.evaluate(() => JSON.parse(localStorage.getItem('recent-picks')).list[0].uri)
      const first = await kept(uri)
      await page.fill('#libq', ''); await again(name)
      return { name, uri, first, second: await kept(uri) }
    }
    const al = await twice('neon orchard', 'Albums')
    is('an album played again keeps its cover and artist', al.second, al.first)
    const ar = await twice('mina', 'Artists')
    is('an artist played again keeps its picture', ar.second, ar.first)
    const pl = await twice('morning', 'Playlists')
    is('a playlist played again keeps its cover', pl.second, pl.first)
    is('and all of them had a cover to begin with', [al, ar, pl].every((x) => x.first[0] && x.first[1]))

    await section('Jump back in').getByLabel(`Open ${al.name}`, { exact: true }).first().click()
    is('an album opened from there shows its cover', await page.locator('.dhead img').count(), 1)
    is('and its artist', (await page.locator('.dhead .sub').last().innerText()).startsWith(al.first[1]))
    await page.locator('.detail .add').first().click()
    is('a song added from it has a cover', await until(page, () => document.querySelector('.upnote img'), null, 3000))
    await page.locator('.detail .chip', { hasText: 'Shuffle' }).click()
    is('shuffle keeps them too', await kept(al.uri), al.first)

    // Entries already emptied by the old fault come right when your own playlist is played.
    await page.evaluate((u) => { const o = JSON.parse(localStorage.getItem('recent-picks')); for (const r of o.list) if (r.uri === u) r.image = ''; localStorage.setItem('recent-picks', JSON.stringify(o)) }, pl.uri)
    await page.reload(); await ready(page); await page.keyboard.press('l'); await again(pl.name)
    is('an emptied playlist gets its cover back', await kept(pl.uri), pl.first)
    is('no errors', errors, [])
    await close()
  },

  async barEditorBeforePlaylists() {
    const { page, errors, close } = await open({ settings: { mode: 'aes', barOrder: ['p3', 'p1', 'liked', 'p0'], barHidden: ['p5', 'p6'] } })
    // The playlists can't be fetched, as right after the computer starts.
    await page.addInitScript(() => {
      window.listsDown = true
      window.fake.respond = (u) => { if (window.listsDown && u.pathname.endsWith('/me/playlists')) throw new TypeError('Failed to fetch') }
    })
    const kept = () => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('player-settings')); return [s.barOrder, s.barHidden] })
    const saved = await kept()
    await page.reload(); await ready(page)
    const pencil = page.getByLabel('Edit the playlist bar'), ed = page.locator('.bared')
    const save = () => ed.getByRole('button', { name: 'Save' }).click()
    await pencil.click(); await save()
    is('saving before the playlists have loaded closes the editor', await ed.count(), 0)
    is('and keeps the saved order and hidden list', await kept(), saved)
    await pencil.click()
    await page.evaluate(() => { window.listsDown = false; window.dispatchEvent(new Event('online')) })
    is('an editor left open fills in when they arrive', await until(page, () => document.querySelectorAll('.barlist li').length === 9, null, 3000))
    is('in the saved order', (await ed.locator('li label span').allInnerTexts()).slice(0, 3), await page.evaluate(() => ['p3', 'p1'].map((id) => window.fake.playlists.find((x) => x.id === id).name).concat('Liked Songs')))
    is('with the hidden ones unticked', await ed.locator('li.off').count(), 2)
    await save()
    is('and saving then keeps them', [(await kept())[0].slice(0, 4), (await kept())[1]], [saved[0], saved[1]])
    is('no errors', errors.filter((e) => !/Failed to fetch/.test(e)), [])
    await close()
  },

  // A song list that couldn't be fetched for a moment is asked for again.
  async libraryListRetry() {
    const { page, errors, close } = await open({ playing: false })
    // Each path in `failing` is answered that way: a status, or no network at all.
    // ("+" means the pages after the first.)
    await page.addInitScript(() => {
      window.failing = {}
      window.fake.respond = (u) => {
        const how = window.failing[u.pathname.replace('/v1', '') + (+u.searchParams.get('offset') ? '+' : '')]
        if (how === 'offline') throw new TypeError('Failed to fetch')
        if (how) return new Response('{}', { status: how })
      }
    })
    // (a reload also forgets the Liked Songs remembered so far)
    const restart = async () => { await page.reload(); await ready(page); await page.keyboard.press('l') }
    const fail = (f) => page.evaluate((x) => { window.failing = x }, f)
    const rows = () => page.locator('.detail .song').count()
    const rowsReach = (n) => until(page, (k) => document.querySelectorAll('.detail .song').length === k, n, 7000)
    const refused = () => page.locator('.detail p', { hasText: "didn't share" }).allInnerTexts()
    const openList = async (nth) => { await page.locator('.lib .tileopen[aria-label^="Open "]').nth(nth).click(); await sleep(300) }
    const back = () => page.getByLabel('Back', { exact: true }).click()

    await restart()
    // The third list fails and is left at once; the first is Liked Songs.
    await fail({ '/playlists/p1/items': 'offline' }); await openList(2); await back()
    const asked = await apiCalls(page, 'GET', '/playlists/p1/items')
    await fail({ '/me/tracks': 'offline' }); await openList(0)
    is('a network drop is not called a refusal', await refused(), [])
    is('the list still says it is loading', await page.locator('.detail', { hasText: 'Loading songs…' }).count(), 1)
    await fail({})
    is('and the songs arrive by themselves', await rowsReach(130))
    is('a list you have left is not asked for again', await apiCalls(page, 'GET', '/playlists/p1/items'), asked)

    // Spotify's own trouble, after the first songs are already there.
    await restart()
    await fail({ '/me/tracks+': 503 }); await openList(0)
    is('songs already there stay when the rest fails', [await rows(), await refused()], [50, []])
    await fail({})
    is('and the rest follows', await rowsReach(130))
    await back()

    await fail({ '/playlists/p2/items': 403 }); await openList(3)
    is('a playlist Spotify will not share still says so', await refused(), ["Spotify didn't share this song list, but Play and Shuffle still work."])
    await restart()
    await fail({ '/me/tracks': 403 }); await openList(0)
    is('refused Liked Songs do not promise a Play button that is off', await refused(), ["Spotify didn't share your Liked Songs right now."])
    is('no errors', errors.filter((e) => !/Failed to fetch/.test(e)), [])
    await close()
  },
})
