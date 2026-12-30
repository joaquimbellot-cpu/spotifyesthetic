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
      localStorage.removeItem('kept-playlists') // nothing from last time either
      window.fake.respond = (u) => { if (window.listsDown && u.pathname.endsWith('/me/playlists')) throw new TypeError('Failed to fetch') }
    })
    const kept = () => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('player-settings')); return [s.barOrder, s.barHidden] })
    const saved = await kept()
    await page.reload(); await page.waitForSelector('[aria-label="Edit the playlist bar"]')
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

  // The bar opens Liked Songs that Spotify refuses, when none are known yet.
  async likedRefused() {
    const { page, errors, close } = await open()
    await ready(page)
    await page.evaluate(() => { window.fake.respond = (u) => (u.pathname === '/v1/me/tracks' ? new Response('{}', { status: 403 }) : null) })
    await page.locator('.pls button', { hasText: 'Liked' }).dispatchEvent('click')
    is('the bar says Spotify refused the Liked Songs', await until(page, () => document.querySelector('.queue').innerText.includes("didn't share your Liked Songs")))
    await sleep(500)
    is('without an error behind it', errors, [])
    await close()
  },

  // Enter in the search box means the text that is there now, not the last answer.
  async searchEnter() {
    const { page, errors, close } = await open()
    await ready(page); await page.keyboard.press('l')
    const playing = () => page.evaluate(() => window.fake.cur())
    // Which songs were asked for, in order. (The player may repeat a request on a busy machine.)
    await page.evaluate(() => { const f = window.fetch; window.asked = []; window.fetch = (u, o) => { if (String(u).includes('/me/player/play')) window.asked.push(JSON.parse(o.body).offset?.uri.split(':t').pop()); return f(u, o) } })
    const plays = () => page.evaluate(() => window.asked.filter((x, i, l) => x !== l[i - 1]).join())
    const top = () => page.locator('.lib .songs .song b').first().innerText()
    const shown = async (term, name) => { await page.fill('#libq', term); await until(page, (n) => document.querySelector('.lib .songs .song b')?.textContent === n, name, 3000) }
    const press = async (term, key = 'Enter') => { await page.fill('#libq', term); await page.press('#libq', key) }

    await shown('night swim', 'Night Swim')
    await press('copper sky'); await sleep(900)
    is('Enter before the results are in plays the top song of the new text', await playing(), 'spotify:track:t2')
    is('and only that one', await plays(), '2')
    await press('glass garden', 'Shift+Enter'); await sleep(900)
    is('Shift+Enter waits for the new results too', await page.evaluate(() => window.fake.st.queue), ['spotify:track:t4'])

    await press('low tide'); await page.fill('#libq', 'half moon'); await sleep(900)
    is('typing on takes the Enter back', [await top(), await plays()], ['Half Moon Bay', '2'])
    await press('low tide'); await page.keyboard.press('Escape'); await sleep(600)
    is('so does clearing the box', await plays(), '2')
    await shown('night swim', 'Night Swim')
    await press('low tide'); await page.locator('.lib .songs .song').first().click(); await sleep(900)
    is('and picking something else meanwhile', [await playing(), await plays()], ['spotify:track:t1', '2,1'])
    await press('neon orchard'); await page.getByLabel('Close library').click(); await sleep(600)
    is('and closing the library', await plays(), '2,1')

    // A search that fails is forgotten with its Enter.
    await page.keyboard.press('l')
    await page.evaluate(() => { window.fake.respond = (u) => { if (u.pathname === '/v1/search') throw new TypeError('Failed to fetch') } })
    await press('radio'); await sleep(600)
    await page.evaluate(() => { window.fake.respond = null })
    await page.fill('#libq', 'radio '); await sleep(600)
    is('an Enter on a search that failed is not saved for later', [await top(), await plays()], ['Radio Silence', '2,1'])

    // Spotify sometimes puts an empty place first.
    await page.evaluate(() => { window.fake.respond = (u) => (u.pathname === '/v1/search' ? new Response(JSON.stringify({ tracks: { items: [null, window.fake.track(7)] } }), { status: 200 }) : null) })
    await shown('velvet', 'Velvet Static'); await page.press('#libq', 'Enter'); await sleep(600)
    is('an empty first result is passed over', await playing(), 'spotify:track:t7')
    is('no errors', errors.filter((e) => !/Failed to fetch/.test(e)), [])
    await close()
  },

  // Only the first 1000 songs of a longer list are loaded: it still has them all.
  async longPlaylist() {
    const { page, errors, close } = await open({ playlists: [12, 1500, 30], playing: false })
    await ready(page); await page.keyboard.press('l')
    // The pages after the first wait until they are let through.
    await page.evaluate(() => { const f = window.fetch, gate = new Promise((r) => (window.go = r)); window.fetch = async (u, o) => { if (/p1\/items.*offset=[1-9]/.test(String(u))) await gate; return f(u, o) } })
    const head = () => page.locator('.dhead .sub').last().innerText()
    const count = async () => (await head()).match(/\d+ songs/)?.[0]
    const openList = async (name, rows) => { await page.getByLabel(`Open ${name}`, { exact: true }).last().click(); await until(page, (n) => document.querySelectorAll('.detail .song').length === n, rows) }
    // Which song Shuffle starts with when chance says "near the end".
    const shuffledAt = async () => {
      await page.evaluate(() => { window.fake.st.i = -1; window.random = Math.random; Math.random = () => 0.99 })
      await page.locator('.detail .chip', { hasText: 'Shuffle' }).click()
      await until(page, () => window.fake.st.i >= 0, null, 3000)
      return page.evaluate(() => { Math.random = window.random; return window.fake.st.i })
    }
    await openList('Morning coffee', 50)
    is('a long playlist says how long it is while it loads', await count(), '1500 songs')
    is('and Shuffle can start anywhere in it then', await shuffledAt(), 1485)
    await page.evaluate(() => window.go())
    await until(page, () => document.querySelectorAll('.detail .song').length === 1000)
    is('only the first 1000 songs are listed', await page.locator('.detail .song').count(), 1000)
    is('it still says how long it is once they are in', await count(), '1500 songs')
    is('and Shuffle can still start past them', await shuffledAt(), 1485)
    await page.getByLabel('Back', { exact: true }).click(); await openList('Morning coffee', 1000)
    is('and so when it is opened again', await count(), '1500 songs')

    // A shorter list counts the songs it shows: a podcast episode is not one.
    await page.evaluate(() => { window.fake.respond = (u) => (u.pathname === '/v1/playlists/p2/items' ? new Response(JSON.stringify({ items: ['track', 'episode', 'track'].map((type, k) => ({ item: { ...window.fake.track(k), type } })), total: 3, next: null }), { status: 200 }) : null) })
    await page.getByLabel('Back', { exact: true }).click(); await openList('Everything I like', 2)
    is('a shorter list counts the songs it shows', await count(), '2 songs')

    // A pick that is not one of your playlists carries no number of its own.
    await page.evaluate(() => localStorage.setItem('recent-picks', JSON.stringify({ list: [{ uri: 'spotify:playlist:p9', id: 'p9', name: 'Borrowed', kind: 'playlist', sub: 'Playlist', image: '' }] })))
    await page.reload(); await ready(page)
    await page.evaluate(() => window.fake.playlists.push({ id: 'p9', n: 1200, first: 0 }))
    await page.keyboard.press('l'); await openList('Borrowed', 1000)
    is('a long list opened from Jump back in says how long it is', await count(), '1200 songs')
    is('and Shuffle can start anywhere in it', await shuffledAt(), 1188)
    is('no errors', errors, [])
    await close()
  },

  // A press on a playlist that is let go outside the bar must not keep the bar dragging.
  async playlistBarStuckDrag() {
    const { page, errors, close } = await open({ playing: false, playlists: Array.from({ length: 40 }, (_, i) => 12 + i) })
    await ready(page)
    const bar = page.locator('.pls')
    const scroll = () => bar.evaluate((el) => el.scrollLeft)
    const box = await bar.boundingBox()
    await bar.evaluate((el) => { el.scrollLeft = 200 })
    const at = await scroll()
    const y = box.y + 20, x = box.x + 120
    // Press on a playlist, slide down out of the bar and let go there.
    await page.mouse.move(x, y); await page.mouse.down()
    for (let i = 1; i <= 10; i++) { await page.mouse.move(x, y + (120 * i) / 10); await sleep(15) }
    await page.mouse.up()
    // Back over the bar with no button held.
    for (let i = 1; i <= 10; i++) { await page.mouse.move(x - (60 * i) / 10, y); await sleep(15) }
    is('moving over the bar with no button held does not scroll it', await scroll(), at)
    is('nor leaves it dragging', await bar.evaluate((el) => el.classList.contains('dragging')), false)
    const pick = await page.evaluate(() => {
      const bar = document.querySelector('.pls').getBoundingClientRect()
      const b = [...document.querySelectorAll('.pls button')].find((x) => { const r = x.getBoundingClientRect(); return r.left >= bar.left + 10 && r.right <= bar.right - 10 && !x.classList.contains('on') })
      const r = b.getBoundingClientRect()
      return { name: b.innerText.trim(), x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
    await page.mouse.click(pick.x, pick.y); await sleep(150)
    is('a click after that picks the playlist', await page.locator('.pls button.on').innerText(), pick.name)
    // A real drag, with the button held, still scrolls the bar.
    const before = await scroll()
    await page.mouse.move(x, y); await page.mouse.down()
    for (let i = 1; i <= 10; i++) { await page.mouse.move(x - (100 * i) / 10, y); await sleep(15) }
    await page.mouse.up(); await sleep(50)
    is('a drag with the button held still scrolls the bar', await scroll() > before + 50, true)
    is('no errors', errors, [])
    await close()
  },

  async seekAcrossSongs() {
    const { page, errors, close } = await open({ position: 60000 })
    await ready(page); await sleep(400)
    const bar = page.locator('.prog input').first()
    const box = await bar.boundingBox()
    const to = (f) => page.mouse.move(box.x + box.width * f, box.y + box.height / 2, { steps: 4 })
    const jumps = () => page.evaluate(() => window.fake.sdk.filter((x) => x === 'seek').length)
    // Hold the slider near the end while the next song starts.
    const across = async (move) => {
      await to(0.4); await page.mouse.down(); await to(0.95)
      await page.evaluate(() => { window.fake.sdk.length = 0; window.fake.skip(1) }); await sleep(300)
      if (move) await to(0.96)
      const shown = +(await bar.inputValue())
      await page.mouse.up(); await sleep(300)
      return [await jumps(), shown < 500, +(await bar.inputValue()) < 500]
    }
    is('moving a held slider after the song changed leaves the new song alone', await across(true), [0, true, true])
    is('so does just letting go of it', await across(false), [0, true, true])
    // The next press, and the arrow keys, work as ever.
    await page.evaluate(() => { window.fake.sdk.length = 0 })
    await to(0.3); await page.mouse.down(); await to(0.5); await page.mouse.up(); await sleep(300)
    is('the next drag moves the song', await jumps(), 1)
    await across(false)
    await page.evaluate(() => { window.fake.sdk.length = 0 })
    await bar.focus(); await page.keyboard.press('ArrowRight'); await sleep(300)
    is('and so do the arrow keys after such a drag', await jumps(), 1)
    is('no errors', errors, [])
    await close()
  },

  // The songs grow when you reach for the edge of the screen, and must hear you leave from there.
  async sideSongsEdge() {
    const { page, errors, close } = await open({ index: 5, position: 20000 })
    await ready(page); await page.mouse.move(720, 700)
    const small = (ms = 4000) => until(page, () => document.querySelector('.queue.small'), null, ms)
    const big = () => until(page, () => document.querySelector('.queue:not(.small)'), null, 1000)
    const reach = async () => { await page.mouse.move(2, 480); await big(); await sleep(600) }
    await small(12000); await sleep(600)
    await reach(); await sleep(2500)
    is('with the mouse resting at the edge they stay big', await page.locator('.queue.small').count(), 0)
    await page.mouse.move(720, 700)
    is('they get small after jumping from the edge to the middle', await small())
    await sleep(600); await reach()
    const low = await page.evaluate(() => document.querySelector('.queue').getBoundingClientRect().bottom + 40)
    await page.mouse.move(2, low, { steps: 8 }); await page.mouse.move(300, low, { steps: 8 })
    is('and after going down the edge and out below them', await small())
    await sleep(600); await reach()
    // From the songs into the margin beside them is still at the edge.
    await page.mouse.move(120, 480, { steps: 4 }); await page.mouse.move(2, 480, { steps: 8 }); await sleep(2500)
    is('going from the songs to the edge keeps them big', await page.locator('.queue.small').count(), 0)
    await page.mouse.move(720, 700)
    is('and they get small when you leave from there', await small())
    // A click on a small cover, as quick as can be: it grows under the mouse, and the + must not get it.
    await sleep(900)
    const pick = await page.evaluate(() => { const r = document.querySelector('.queue .row[data-away="2"], .queue [data-away="2"] .row'), b = r.getBoundingClientRect(); return { name: r.querySelector('b').textContent, x: b.x + b.width / 2, y: b.y + b.height / 2 } })
    await page.mouse.move(pick.x, pick.y); await sleep(30); await page.mouse.down(); await page.mouse.up()
    is('a quick click on a small cover plays that song', await until(page, (n) => document.querySelector('.card b').textContent === n, pick.name, 3000))
    await sleep(600)
    const row = page.locator('.queue .rowwrap', { has: page.locator('b', { hasText: pick.name }) }).first()
    const queued = () => page.evaluate(() => window.fake.st.queue.length)
    const n = await queued()
    await row.hover(); await sleep(600); await row.locator('.add').click(); await sleep(300)
    is('and the + still works once the list is big', await queued(), n + 1)
    is('no errors at the edge', errors, [])
    await close()
  },

  // Only the songs near the screen are watched, and the marks still follow what is on it.
  async sideSongsWatched() {
    const { page, errors, close } = await open({ playlists: [300, 40], index: 3, songMs: 900000, settings: { mode: 'aes', playlist: 'p0', video: false } })
    // Count the songs being watched.
    await page.addInitScript(() => {
      const P = IntersectionObserver.prototype, { observe, unobserve, disconnect } = P, on = new Map()
      const of = (io) => on.get(io) || on.set(io, new Set()).get(io)
      P.observe = function (x) { if (x.matches('.rowwrap')) of(this).add(x); observe.call(this, x) }
      P.unobserve = function (x) { of(this).delete(x); unobserve.call(this, x) }
      P.disconnect = function () { on.delete(this); disconnect.call(this) }
      window.watched = () => [...on.values()].reduce((n, x) => n + x.size, 0)
    })
    await page.reload(); await ready(page)
    await page.mouse.move(150, 500) // (the list is big and the songs hold still)
    const rows = (n) => until(page, (k) => document.querySelectorAll('.queue .rowwrap').length === k, n)
    // Songs marked otherwise than where they are on the screen says. (In between,
    // for a song cut by the edge, either mark is right.)
    const wrong = () => {
      const l = document.querySelector('.queue .list').getBoundingClientRect()
      const bad = [...document.querySelectorAll('.queue .rowwrap')].flatMap((x, i) => {
        const b = x.getBoundingClientRect(), r = (Math.min(b.bottom, l.bottom) - Math.max(b.top, l.top)) / b.height
        if (Math.abs(r) < .03) return []
        const near = x.hasAttribute('data-near'), edge = x.hasAttribute('data-edge')
        return near !== r > 0 || (r > 0 && r < .8 && !edge) || ((r <= 0 || r > .99) && edge) ? [`${i}: ${r.toFixed(2)} ${near} ${edge}`] : []
      })
      return bad.slice(0, 5)
    }
    const right = async () => { await until(page, `!(${wrong})().length`, null, 4000); return page.evaluate(wrong) }
    const scroll = (f) => page.evaluate((f) => { const l = document.querySelector('.queue .list'); l.scrollTop = f * (l.scrollHeight - l.clientHeight) }, f)
    await rows(300); await sleep(1500)
    is('at the top the songs on the screen are marked, and no others', await right(), [])
    is('only the songs near the screen are watched', await page.evaluate(() => window.watched()), (n) => n > 8 && n < 30)
    await scroll(.5)
    is('so they are after jumping to the middle', await right(), [])
    await scroll(1)
    is('and to the end', await right(), [])
    await scroll(.2)
    await page.evaluate(() => new Promise((done) => { const l = document.querySelector('.queue .list'); let i = 0; const go = () => { l.scrollTop += 23; if (++i < 40) requestAnimationFrame(go); else done() }; go() }))
    is('and after scrolling on a little at a time', await right(), [])
    await page.setViewportSize({ width: 1440, height: 560 })
    is('in a lower window', await right(), [])
    await page.setViewportSize({ width: 1440, height: 1300 })
    is('and in a higher one', await right(), [])
    await page.getByRole('button', { name: 'Morning coffee' }).click(); await rows(40); await sleep(1200)
    is('and in another playlist', await right(), [])
    is('still watching only a few', await page.evaluate(() => window.watched()), (n) => n > 8 && n < 30)
    await page.getByRole('tab', { name: /Up next/ }).click(); await page.waitForSelector('.upn .rowwrap'); await sleep(1200)
    is('and in Up next', await right(), [])
    is('no errors', errors, [])
    await close()
  },

  // A long list at the side goes on the screen a piece at a time, so a change of screen doesn't wait for all of it.
  async sideSongsInPieces() {
    const { page, errors, close } = await open({ playlists: [700, 40], index: 400, songMs: 900000, settings: { mode: 'aes', playlist: 'p0', video: false } })
    // How many songs there are each time some arrive, and whether the playing one can be seen then.
    await page.addInitScript(() => {
      window.pieces = []
      let had = 0
      new MutationObserver(() => {
        const n = document.querySelectorAll('.queue .rowwrap').length
        if (n === had) return
        had = n
        const l = document.querySelector('.queue .list'), on = l?.querySelector('.row.on')
        const a = on?.getBoundingClientRect(), b = l?.getBoundingClientRect()
        // (after the list has been scrolled to it, which happens in the same go)
        if (n) window.pieces.push({ n, playing: Boolean(a && a.bottom > b.top && a.top < b.bottom) })
      }).observe(document, { childList: true, subtree: true })
    })
    await page.reload(); await ready(page)
    await page.mouse.move(720, 450)
    const rows = (n) => until(page, (k) => document.querySelectorAll('.queue .rowwrap').length === k, n)
    const pieces = () => page.evaluate(() => window.pieces)
    const inView = () => page.evaluate(() => { const l = document.querySelector('.queue .list'), a = l.querySelector('.row.on').getBoundingClientRect(), b = l.getBoundingClientRect(); return a.bottom > b.top && a.top < b.bottom })
    const again = async (go, n) => { await page.evaluate(() => { window.pieces = [] }); await go(); await rows(n); await sleep(300); return pieces() }
    await rows(700); await sleep(500)

    for (const [name, screen] of [['Focus mode', '#foc'], ['and back in Aesthetic mode', '#aes']]) {
      const got = await again(async () => { await page.keyboard.press('f'); await page.waitForSelector(`${screen} .row`) }, 700)
      is(`${name} shows the songs up to the playing one first`, got[0]?.n, (n) => n > 400 && n < 500)
      is(`${name} then has them all`, got.at(-1)?.n, 700)
      is(`${name} has the playing song in view`, await inView())
    }
    // The songs that came later are watched like the others.
    await page.mouse.move(150, 500)
    await page.evaluate(() => { const l = document.querySelector('.queue .list'); l.scrollTop = l.scrollHeight })
    is('a song put there later moves when it comes on screen', await until(page, () => document.querySelector('.queue .list > .rowwrap:last-child').hasAttribute('data-near'), null, 3000))

    // (an early song plays now, so only the usual first piece is needed)
    await page.evaluate(() => window.fake.skip(-399)); await sleep(500)
    await page.getByRole('tab', { name: /Up next/ }).click(); await page.waitForSelector('.upn')
    const tab = await again(() => page.getByRole('tab', { name: 'Playlist' }).click(), 700)
    is('coming back from Up next starts with the first ones too', tab[0]?.n, (n) => n > 0 && n < 100)
    await page.getByRole('button', { name: 'Morning coffee' }).click(); await rows(40)
    const other = await again(() => page.getByRole('button', { name: 'Late night drive' }).click(), 700)
    is('and so does picking a long playlist again', other.find((x) => x.n > 40)?.n, (n) => n < 100)
    is('no errors', errors, [])
    await close()
  },

  // Where the side list is after one of its last songs, and when another list is picked.
  async sideListPlaces() {
    const { page, close } = await open({ playlists: [12, 300, 200, 90], index: 70, context: 'spotify:playlist:p3', songMs: 900000, settings: { mode: 'foc', playlist: 'p3', video: false } })
    await ready(page); await page.mouse.move(900, 700)
    const list = () => page.evaluate(() => { const l = document.querySelector('.list'); return [l.querySelectorAll('.rowwrap').length, Math.round(l.scrollTop)] })
    await until(page, () => document.querySelectorAll('.list .rowwrap').length === 90 && document.querySelector('.list').scrollTop > 500); await sleep(500)
    const before = await list()
    await page.evaluate(() => { window.fake.st.queue.push('spotify:track:t2000'); window.fake.skip(1) })
    await until(page, () => window.fake.cur() === 'spotify:track:t2000'); await sleep(1500)
    is('the list stays where it is when a song from elsewhere plays after one of the last', await list(), before)
    const pick = async (name, n) => { await page.getByRole('button', { name }).click(); await until(page, (n) => document.querySelectorAll('.list .rowwrap').length === n, n); await sleep(300) }
    const names = await page.evaluate(() => [...document.querySelectorAll('.pls button b, .pls button')].map((b) => b.innerText.trim()).filter(Boolean))
    is('there are playlists to pick from', names.length, (n) => n >= 3)
    await pick(names.find((n) => n.startsWith('Morning coffee')), 300)
    await pick(names.find((n) => n.startsWith('Late night drive')), 12)
    await pick(names.find((n) => n.startsWith('Morning coffee')), 300)
    await page.evaluate(() => { document.querySelector('.list').scrollTop = 9000 }); await sleep(200)
    await pick(names.find((n) => n.startsWith('Late night drive')), 12); await pick(names.find((n) => n.startsWith('Morning coffee')), 300)
    is('another list, without the playing song, starts at its top', (await list())[1], 0)
    await close()
  },

  // Songs that are on the screen stay there, whatever plays next.
  async sideSongsStayPut() {
    const { page, errors, close } = await open({ playlists: [100, 40], index: 75, songMs: 900000, settings: { mode: 'aes', playlist: 'p0', video: false } })
    await ready(page)
    // Another song plays, or (without a number) one from another playlist.
    const play = async (i) => {
      await page.evaluate((k) => window.fake.start(Array.from({ length: k === undefined ? 40 : 100 }, (_, n) => `spotify:track:t${window.fake.playlists[k === undefined ? 1 : 0].first + n}`), k || 0, `spotify:playlist:p${k === undefined ? 1 : 0}`), i)
      await until(page, (k) => [...document.querySelectorAll('.list .row')].findIndex((x) => x.matches('.on')) === k, i ?? -1)
    }
    const flip = async (to) => { await page.keyboard.press('f'); await page.waitForSelector(`${to} .row.on`) }
    // How many songs there are, and the first one you can see.
    const top = () => page.evaluate(() => { const l = document.querySelector('.list'); return [l.children.length, [...l.children].findIndex((x) => x.getBoundingClientRect().bottom > l.getBoundingClientRect().top)] })
    for (const [name, screen, other] of [['Focus', '#foc', '#aes'], ['Aesthetic', '#aes', '#foc']]) {
      for (const [what, i] of [['an early song', 5], ['a song from another playlist', undefined]]) {
        await play(75)
        // (the list starts anew, close to its end)
        if (await page.locator(screen).count()) await flip(other)
        await flip(screen)
        await until(page, () => document.querySelectorAll('.list .rowwrap').length === 100)
        await page.locator('.list').hover(); await sleep(700)
        await page.evaluate(() => {
          const l = document.querySelector('.list')
          l.scrollTop = l.scrollHeight
          window.fewest = l.children.length
          new MutationObserver(() => { window.fewest = Math.min(window.fewest, l.children.length) }).observe(l, { childList: true })
        })
        await sleep(100)
        const before = await top()
        await play(i); await sleep(400)
        is(`${name} mode keeps all songs in the list when ${what} starts`, await page.evaluate(() => window.fewest), 100)
        is(`${name} mode stays where you scrolled to when ${what} starts`, [before[1] > 75, await top()], [true, before])
      }
    }
    is('no errors', errors, [])
    await close()
  },

  // A long list in the Library only lays out the songs near the screen, and looks as long as it is.
  async librarySongBlocks() {
    const { page, errors, close } = await open({ playlists: [12, 210], playing: false, settings: { mode: 'foc' } })
    await ready(page); await page.keyboard.press('l')
    await page.getByLabel('Open Morning coffee', { exact: true }).click()
    await until(page, () => document.querySelectorAll('.detail .song').length === 210)
    await sleep(200)
    const laidOut = (i) => page.evaluate((k) => [...document.querySelectorAll('.detail .song')].at(k).checkVisibility({ contentVisibilityAuto: true }), i)
    // How far the height of the list is from its songs at full size, with 2 px between them.
    const off = (row) => page.evaluate((h) => { const l = document.querySelector('.detail .songs'), n = l.querySelectorAll('.song').length; return Math.round(Math.abs(l.getBoundingClientRect().height - (n * (h + 2) - 2))) }, row)
    is('the first songs are laid out', await laidOut(0))
    is('songs far below the screen are not', [await laidOut(100), await laidOut(-1)], [false, false])
    is('the list is still as long as all its songs', await off(56), (d) => d <= 1)
    await page.fill('.lib .filter', 'night'); await sleep(200); await page.fill('.lib .filter', ''); await sleep(200)
    is('also after filtering it', await off(56), (d) => d <= 1)
    await page.evaluate(() => { const b = document.querySelector('.libbody'); b.scrollTop = b.scrollHeight })
    is('the last song is there when you scroll to it', await until(page, () => [...document.querySelectorAll('.detail .song')].at(-1).checkVisibility({ contentVisibilityAuto: true }), null, 3000))
    // With the keyboard, across the edge of a block.
    await page.locator('.detail .song').nth(19).focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Tab')
    is('Tab goes on to the next songs', await page.evaluate(() => [...document.querySelectorAll('.detail .song')].indexOf(document.activeElement)), 20)
    is('the ring around the focused song is not cut off', await page.evaluate(() => getComputedStyle(document.activeElement.closest('.block')).contentVisibility), 'visible')
    // An album's rows are lower.
    await page.getByLabel('Back', { exact: true }).click()
    await page.fill('#libq', 'neon orchard')
    await page.locator('.lib section', { has: page.getByRole('heading', { name: 'Albums', exact: true }) }).locator('.tileopen').first().click()
    await until(page, () => document.querySelector('.detail .song .n'))
    is('an album is as long as its songs too', await off(52.6), (d) => d <= 1)
    is('no errors', errors, [])
    await close()
  },

  // The player reports every few seconds: the songs of an open list are left alone then.
  async librarySongsKept() {
    const { page, errors, close } = await open({ playlists: [12, 210], songMs: 900000 })
    await ready(page); await page.keyboard.press('l')
    await page.getByLabel('Open Morning coffee', { exact: true }).click()
    await until(page, () => document.querySelectorAll('.detail .song').length === 210)
    await sleep(1000)
    // (each row asks whether its song is lined up every time it is drawn)
    await page.evaluate(() => { window.asked = 0; const has = Set.prototype.has; Set.prototype.has = function (x) { if (String(x).startsWith('spotify:track:')) window.asked++; return has.call(this, x) } })
    const reports = await apiCalls(page, 'GET', '/me/player')
    // (coming back to the window asks the player at once, as its timer does every few seconds)
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await sleep(3000)
    is('the player has reported', await apiCalls(page, 'GET', '/me/player'), (n) => n > reports)
    is('and no song was drawn again', await page.evaluate(() => window.asked), (n) => n < 20)
    const row = (n) => page.locator('.detail .rowwrap').nth(n)
    const name = await row(3).locator('b').innerText()
    await row(3).locator('.song').click()
    is('a click still plays that song', await until(page, (x) => document.querySelector('.bar .mid b').innerText.startsWith(x), name, 3000))
    is('and marks it in the list', await until(page, (x) => document.querySelector('.detail .song.on b')?.innerText === x, name, 3000))
    await row(7).locator('.add').dispatchEvent('click')
    is('+ shows that the song is lined up', await until(page, () => document.querySelectorAll('.detail .rowwrap')[7].querySelector('.add.on'), null, 3000))
    is('no errors', errors, [])
    await close()
  },
  // Covers in the playlist bar and on the Library's tiles are asked for as they come
  // near, so hundreds of them aren't watched by the browser on every frame.
  async nearCovers() {
    const { page, errors, close } = await open({ playlists: Array(300).fill(3), settings: { mode: 'aes', video: false } })
    await ready(page)
    // Is there a picture in every cover you can see in this box?
    const seen = (sel) => until(page, (sel) => {
      const box = document.querySelector(sel).getBoundingClientRect()
      const inView = [...document.querySelectorAll(`${sel} img`)].filter((i) => { const r = i.getBoundingClientRect(); return r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom })
      return inView.length > 0 && inView.every((i) => i.complete && i.naturalWidth > 0)
    }, sel)
    const asked = (sel) => page.evaluate((sel) => document.querySelectorAll(`${sel} img[src]`).length, sel)
    const scroll = (sel, to) => page.evaluate(([sel, to]) => { const el = document.querySelector(sel); el.scrollLeft = el.scrollWidth * to; el.scrollTop = el.scrollHeight * to }, [sel, to])
    await until(page, () => document.querySelectorAll('.pls button').length === 301)
    is('the playlist bar shows its covers', await seen('.pls'))
    is('and not yet the ones far along it', await asked('.pls'), (n) => n < 40)
    is('none is left to the browser to watch', await page.evaluate(() => document.querySelectorAll('.pls img[loading]').length), 0)
    await scroll('.pls', 0.5)
    is('scrolling the bar brings the covers there', await seen('.pls'))
    await scroll('.pls', 1)
    is('also at its end', await seen('.pls'))
    // (a minimised window stops drawing the screen: nothing has a place then)
    const had = await asked('.pls')
    await page.evaluate(() => { document.querySelector('.view').hidden = true }); await sleep(200)
    is('a screen that is not drawn asks for no more', await asked('.pls'), had)
    await page.evaluate(() => { document.querySelector('.view').hidden = false })
    await page.keyboard.press('l'); await page.waitForSelector('.lib')
    is('the Library shows its covers', await seen('.libbody'))
    is('and not yet the ones far down', await asked('.libbody'), (n) => n < 150)
    for (const [to, where] of [[0.5, 'in the middle'], [1, 'at the end']]) {
      await scroll('.libbody', to)
      is(`and after scrolling there are covers ${where}`, await seen('.libbody'))
    }
    await page.locator('#libq').fill('a')
    await page.waitForSelector('.libbody .tiles.row')
    await scroll('.libbody', 1)
    is('search results have their covers', await seen('.libbody'))
    await page.evaluate(() => { const row = [...document.querySelectorAll('.libbody .tiles.row')].at(-1); row.scrollLeft = row.scrollWidth })
    is('and so does the end of a row of them', await seen('.libbody'))
    await page.locator('#libq').fill('')
    await scroll('.libbody', 0)
    is('back home the covers are there again', await seen('.libbody'))
    await page.setViewportSize({ width: 2400, height: 4000 })
    is('a much bigger window gets them all', await seen('.libbody'))
    is('no errors', errors, [])
    await close()
  },
})
