// Checks for one part of the app: see the end of dev/check.mjs.
// Getting the lyrics: from LRCLIB, and from the shelf of songs played before.
import { parseLrc, readLyricsfile, getLyrics, pickLyrics, wordsKnown } from '../../src/lyrics.js'
import { isFiller } from '../../src/strong.js'

export default ({ open, sleep, is, until }) => {
  const asked = (page) => page.evaluate(() => window.fake.calls.filter((c) => c.host === 'lrclib.net').length)
  const words = (page, ms) => until(page, () => document.querySelector('.lyrics .cur'), null, ms)
  // LRCLIB in the page: 'down', 'nosearch', or (null) as always.
  const lrclib = (page, how) => page.evaluate((x) => { window.fake.respond = x && ((u) => { if (u.hostname === 'lrclib.net' && (x === 'down' || u.pathname.endsWith('/search'))) throw new TypeError('Failed to fetch') }) }, how)
  // The same from the first moment of every page that is opened after this.
  const always = (ctx, how) => ctx.addInitScript((x) => { const t = setInterval(() => { if (!window.fake) return; clearInterval(t); window.fake.respond = x && ((u) => { if (u.hostname === 'lrclib.net' && (x === 'down' || u.pathname.endsWith('/search'))) throw new TypeError('Failed to fetch') }) }, 0); if (window.fake) window.fake.respond = (u) => { if (u.hostname === 'lrclib.net' && (x === 'down' || u.pathname.endsWith('/search'))) throw new TypeError('Failed to fetch') } }, how)
  const shelf = (page) => page.evaluate(async () => { const out = []; for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) out.push(`${n} ${decodeURIComponent(r.url.split('/').pop())}`); return out })

  // Checks that stand in for the network here have to wait for each other.
  let last = Promise.resolve()
  const alone = (f) => () => { const mine = last.then(f); last = mine.catch(() => {}); return mine }

  return {
    async lyricsOdd() {
      const quick = (f) => { const a = performance.now(); f(); return performance.now() - a < 150 }
      const many = (s, n) => s.repeat(n)
      is('odd lyrics never hold up the app', [
        quick(() => readLyricsfile(`lines:\n- text:${many(' ', 1e5)}\u2028`)), quick(() => readLyricsfile(`lines:\n- text: a${many(' ', 1e5)}b`)), quick(() => readLyricsfile(`lines:\n- text: '${many("''", 5e4)}x`)),
        quick(() => parseLrc(`[00:01.00]${many('[', 1e5)}`)), quick(() => parseLrc(`[00:01.00]]${many('[', 1e5)}`)), quick(() => parseLrc(`[00:01.00]${many('<1:', 1e5)}`)), quick(() => parseLrc(`[${many('1', 1e5)}`)),
      ], Array(7).fill(true))
      is('and far too big ones are left alone', [
        parseLrc(many('[00:01.00] a\n', 1e5)).length, parseLrc(many('[00:01.00] a\n', 2500)).length, parseLrc(`[00:01.00] ${many('la ', 500)}`).length, parseLrc(`${many('[00:01.00]', 100)} ${many('la ', 300)}`).length, parseLrc(many('[00:01.00] a line of a long song\n', 1000)).length,
        readLyricsfile(many('- text: a\n', 1e5)), readLyricsfile(`lines:\n${many('- text: a\n  start_ms: 1\n', 2500)}`)], [0, 0, 0, 0, 1000, null, null])
      const shout = `${many('a ', 260)}b`, loud = (id, duration, word) => ({ id, duration, syncedLyrics: Array.from({ length: 50 }, (_, k) => `[00:${10 + k}.00]${shout}`).join('\n'), hasWordSync: word, lyricsfile: word ? `lines:\n${Array.from({ length: 50 }, (_, k) => `- text: "${shout}"\n  start_ms: ${10000 + k * 1000}\n  words:\n${many(`  - text: "a "\n    start_ms: ${10000 + k * 1000}\n`, 260)}  - text: "b"\n    start_ms: ${10500 + k * 1000}\n`).join('')}` : null })
      const own = loud(1, 200), huge = loud(2, 230, true), began = performance.now()
      pickLyrics(own, [huge], 200)
      is('nor two with more words than any song', [readLyricsfile(huge.lyricsfile)?.length, performance.now() - began < 700], [50, true])
      is('nor does a long shout', [quick(() => isFiller(`${many('a', 40)}rgh`)), quick(() => isFiller(`${many('oh', 60)}s`)), isFiller(`${many('a', 18)}rgh`), isFiller(many('yeah', 9)), isFiller('ohhhhooo'), isFiller('mmmm'), isFiller('money'), isFiller('')], [true, true, false, true, true, true, false, false])
      is('tags inside a line are not sung', parseLrc('[ar: x]\n[00:01.00] <00:01.00> Hello <00:01.50> there<00:02.00>\n[00:05.00][00:09.50]I <3 [x[y] you\n[00:03.00]'), [
        { time: 1000, text: 'Hello there' }, { time: 3000, text: '' }, { time: 5000, text: 'I <3 you' }, { time: 9500, text: 'I <3 you' }])
      is('tags inside a word don’t break it up', ['<00:01.00>Won<00:01.20>der<00:01.40>ful <00:01.60>day', '<00:01.00>君<00:01.20>の<00:01.40>名', '<00:01.00>Hello<00:01.20>there'].map((x) => parseLrc(`[00:01.00]${x}`)[0].text), ['Wonderful day', '君の名', 'Hello there'])
      is('a word file is read as before', readLyricsfile('version: "1.0"\r\nlines:\r\n- text:   Hi: there  \r\n  start_ms: 1000\r\n  end_ms: null\r\n  words:\r\n  - text: "Hi: "\r\n    start_ms: 1000\r\n  - text: \'it\'\'s\'\r\n    start_ms: 1500\r\nmore: 1\r\n'), [
        { text: 'Hi: there', start_ms: 1000, end_ms: null, words: [{ text: 'Hi: ', start_ms: 1000 }, { text: "it's", start_ms: 1500 }] }])
      is('and still given up when it is something else', ['lines:\n- text:none\n  start_ms: 1', 'lines:\n- text: |\n  start_ms: 1', 'lines: 3', 'lines:\n  hello'].map(readLyricsfile), [null, null, null, null])
    },

    // Word times from what other people sent in for the same song.
    async lyricsBorrowed() {
      const say = ['paper boats on silver water', 'we were counting all the windows', 'nobody is home tonight', 'turn the little radio low', 'paper boats on silver water', 'every road is quiet in the rain', 'hold on the night is young', 'say my name again']
      const beat = [0, 500, 700, 1500, 1700, 2300, 2500] // when the words of a line are sung
      const stamp = (ms) => `[${String(Math.floor(ms / 60000)).padStart(2, '0')}:${((ms % 60000) / 1000).toFixed(2).padStart(5, '0')}]`
      // `place(k)` when line k starts, `times(j, k)` when its word j is sung. Without those only the line's.
      const entry = (id, duration, place, times, lines = say) => ({ id, duration, trackName: 'Song', artistName: 'Someone', plainLyrics: 'x', syncedLyrics: lines.map((l, k) => `${stamp(place(k))}${l}`).join('\n'), hasWordSync: Boolean(times),
        lyricsfile: times ? `lines:\n${lines.map((l, k) => `- text: "${l}"\n  start_ms: ${place(k)}\n  end_ms: ${place(k) + 3000}\n  words:\n${l.split(' ').map((w, j) => `  - text: "${w} "\n    start_ms: ${place(k) + times(j, k)}\n`).join('')}`).join('')}` : null })
      const own = entry(1, 200, (k) => 10000 + k * 4000)
      const words = (r) => r.lines.map((l) => l.bits && l.bits.map((x) => x === null ? null : Math.round(x)))
      const right = say.map((l) => beat.slice(0, l.split(' ').length))
      const from = (...found) => pickLyrics(own, found, 200)
      is('words are borrowed from an entry that is a second late', words(from(entry(2, 200, (k) => 11000 + k * 4000, (j) => beat[j]))), right)
      is('and from a longer version, put where the line is sung here', [words(from(entry(2, 230, (k) => 31000 + k * 4000 + (k > 3 ? 9000 : 0), (j) => beat[j]))), from(entry(2, 230, (k) => 31000 + k * 4000, (j) => beat[j])).lines.map((l) => l.time)], [right, own.syncedLyrics.split('\n').map((_, k) => 10000 + k * 4000)])
      // Its lines are twice as long.
      const pairs = say.flatMap((l, k) => (k % 2 ? [] : [`${l} ${say[k + 1]}`])), n = say.map((l) => l.split(' ').length)
      is('also when it breaks its lines somewhere else', words(from(entry(2, 205, (k) => 15000 + k * 8000, (j, k) => (j < n[2 * k] ? beat[j] : 4000 + beat[j - n[2 * k]]), pairs))), (got) => got.every((l, k) => l && l.slice(k % 2 ? 1 : 0).every((x, j) => Math.abs(x - right[k][j + (k % 2)]) <= 1)))
      is('not from one that is sung differently', [words(from(entry(2, 260, (k) => 12000 + k * 4000 + ((k * 7) % 5) * 1300, (j) => beat[j] * 2))).every((x) => !x), wordsKnown(own.syncedLyrics.split('\n').map((text) => ({ text })))], [true, 0])
      is('nor from other words', words(from(entry(2, 230, (k) => 31000 + k * 4000, (j) => beat[j], say.map((l) => l.replace(/\w+/g, (w) => `${w}x`))))).every((x) => !x), true)
      // Whole lines in a tenth of a second or so: nobody sings that.
      const rattle = (j) => j * 20, none = (x) => !x || x.slice(1).every((t) => t === null)
      is('words that come impossibly fast are not used, a careful file’s are', [words(from(entry(2, 200, (k) => 11000 + k * 4000, rattle))).every(none), words(from(entry(2, 200, (k) => 11000 + k * 4000, rattle), entry(3, 201.5, (k) => 12000 + k * 4000, (j) => beat[j])))], [true, right])
      is('also when only one line does', words(from(entry(2, 200, (k) => 11000 + k * 4000, (j, k) => (k === 3 ? rattle(j) : beat[j])))).map(none), right.map((_, k) => k === 3))
      is('a word after the next line has begun would never be seen, so it is not borrowed', words(from(entry(2, 230, (k) => 31000 + k * 4000, (j, k) => (k === 5 && j > 3 ? 4300 + j : beat[j]))))[5].map((x) => x === null), [false, false, false, false, true, true, true])
      is('nor one after a pause has', words(pickLyrics({ ...own, syncedLyrics: own.syncedLyrics.replace('\n[00:14', '\n[00:12.00]\n[00:14') }, [entry(2, 230, (k) => 31000 + k * 4000, (j) => beat[j] * 1.5)], 200))[0].map((x) => x === null), [false, false, false, true, true])
      const some = from(entry(2, 230, (k) => 31000 + k * 4000, (j) => beat[j], say.map((l, k) => (k === 2 ? 'nobody was home tonight' : l))))
      is('a word that isn’t in it stays open, the ones around it don’t', words(some)[2].map((x) => x === null), (x) => x[1] && x.length === 4)
      // Lines sung again that go all over the place: the more even one is right.
      const verse = Array.from({ length: 12 }, (_, k) => say[k % 3])
      const wild = entry(3, 200, (k) => 10000 + k * 4000, (j, k) => Math.round(beat[j] * [1, 0.4, 1.5, 0.6][Math.floor(k / 3)]), verse), even = entry(4, 230, (k) => 31000 + k * 4000, (j) => beat[j], verse)
      is('careless word times make way for careful ones', words(pickLyrics(wild, [even], 200)).slice(0, 12), verse.map((l) => beat.slice(0, l.split(' ').length)))
      is('not for ones of another recording', words(pickLyrics(wild, [entry(4, 230, (k) => 31000 + k * 4000 + (k % 4 === 3 ? 2000 : 0), (j) => beat[j], verse)], 200))[4], beat.slice(0, 6).map((x) => Math.round(x * 0.4)))
      is('but only then', [pickLyrics(even, [wild], 230), pickLyrics(wild, [], 200)].map((r) => r.lines.filter((l) => l.text)[4].at || r.lines.filter((l) => l.text)[4].bits), [beat.slice(0, 6), beat.slice(0, 6).map((x) => Math.round(x * 0.4))])
    },

    // A search gives 20 entries: when none has the words' times it asks in other ways.
    lyricsWider: alone(async () => {
      const real = globalThis.fetch, song = (n, more) => ({ uri: `wide:${n}`, name: 'Paper Boats - Remastered 2011', artist: 'Someone', album: 'Blue', duration: 200000, ...more })
      const text = Array.from({ length: 12 }, (_, k) => `line number ${'abcdefghijkl'[k]} of song`)
      const entry = (id, more, words) => ({ id, duration: 200, trackName: 'Paper Boats', artistName: 'Someone', plainLyrics: 'x', syncedLyrics: text.map((l, k) => `[00:${10 + k * 3}.00]${l}`).join('\n'), hasWordSync: Boolean(words),
        lyricsfile: words ? `lines:\n${text.map((l, k) => `- text: "${l}"\n  start_ms: ${10000 + k * 3000}\n  end_ms: ${12000 + k * 3000}\n  words:\n${l.split(' ').map((w, j) => `  - text: "${w} "\n    start_ms: ${10000 + k * 3000 + j * words}\n`).join('')}`).join('')}` : null, ...more })
      const full = Array.from({ length: 20 }, (_, k) => entry(100 + k))
      let asked = [], found = full, wide = [], album = [], ms = 0, fail = null, slow = null
      globalThis.fetch = async (url) => {
        const u = new URL(url), q = u.searchParams, what = u.pathname.endsWith('/get') ? 'get' : q.get('q') ? 'q' : q.get('album_name') ? 'album' : 'search'
        asked.push(what === 'q' ? `q=${q.get('q')}` : what)
        if (what === 'q' || what === 'album') { await sleep(slow && slow !== what ? 0 : ms); if (fail?.includes(what)) throw new TypeError('Failed to fetch') }
        return { ok: true, status: 200, json: async () => ({ get: entry(1), search: found, q: wide, album })[what] }
      }
      const second = (r) => { const l = r.lines[0]; return (l.at || l.bits)?.[1] ?? null }
      const look = async (n, more) => { asked = []; const r = second(await getLyrics(song(n, more))); await sleep(10); return [r, asked.slice(2)] }
      try {
        wide = [entry(3, null, 250)]
        is('without word times it searches once more, and has them', await look(1), [250, ['q=Paper Boats Someone']])
        is('and that is remembered', await look(1), [250, []])
        wide = [entry(3, { artistName: 'Karaoke Kings' }, 250), entry(4, { trackName: 'Another One' }, 260)]; album = [entry(5, { artistName: 'Someone, Else' }, 270)]
        is('not from another artist or song; then it searches the album', await look(2), [270, ['q=Paper Boats Someone', 'album']])
        wide = []; album = []
        is('nobody has them: the lines are still there', await look(3), [null, ['q=Paper Boats Someone', 'album']])
        is('and it doesn’t ask again', await look(3), [null, []])
        ms = 2500; wide = [entry(3, null, 250)]
        const t = Date.now()
        is('a slow answer doesn’t hold up the lyrics', [(await look(4))[0], Date.now() - t < 2200], [null, true])
        await sleep(1300)
        is('and counts the next time', await look(4), [250, []])
        ms = 0; fail = ['q', 'album']
        is('nor does one that fails', (await look(5))[0], null)
        // The first of the two found something, the second one doesn't come.
        const half = entry(3, null, 250); half.lyricsfile = half.lyricsfile.split('- text: "line number g')[0] + text.slice(6).map((l, k) => `- text: "${l}"\n  start_ms: ${28000 + k * 3000}\n`).join('')
        wide = [half]; fail = ['album']
        is('what the first one found is shown when the second one fails', await look(6), [250, ['q=Paper Boats Someone', 'album']])
        fail = null; slow = 'album'; ms = 2500
        is('or is slow', (await look(7))[0], 250)
        await sleep(1200); slow = null; ms = 0
        // Fewer than 20: that was everything there is.
        found = [entry(1), entry(2)]; wide = [entry(3, null, 250)]
        is('it doesn’t search again when the first search had everything', [await look(8), await look(8)], [[null, []], [null, []]])
        is('only for a song with something added to its title, which can be the album’s name there', await look(9, { name: 'Paper Boats - Someone Else Remix' }), [250, ['q=Paper Boats - Someone Else Remix Someone']])
      } finally { globalThis.fetch = real }
    }),

    // Without a browser: one LRCLIB that answers what and when it is told.
    lyricsAnswers: alone(async () => {
      const real = globalThis.fetch, song = (n) => ({ uri: `test:${n}`, name: `Song ${n}`, artist: 'Someone', album: 'x', duration: 200000 })
      const text = (shift) => Array.from({ length: 12 }, (_, k) => `[00:${String(10 + k * 3).padStart(2, '0')}.${String(shift).padStart(2, '0')}] line number ${k} of song`).join('\n')
      const entry = (id, shift, more) => ({ id, duration: 200, syncedLyrics: text(shift), plainLyrics: 'words', ...more })
      let calls = [], plan = {}, later = 0
      const clock = Date.now; Date.now = () => clock() + later
      globalThis.fetch = async (url) => {
        const what = new URL(url).pathname.split('/').pop(), { ms = 0, fail, status = 200, body } = plan[what]
        calls.push(what)
        await sleep(ms)
        if (fail) throw new TypeError('Failed to fetch')
        return { ok: status < 400, status, json: async () => body }
      }
      const first = (r) => r.lines[0]?.time, time = async (f) => { const a = Date.now(), r = await f; return [first(r), Date.now() - a] }
      const own = { body: entry(1, 90) }, others = { body: [entry(2, 0), entry(3, 10)] }
      try {
        plan = { get: { ...own, ms: 100 }, search: { ...others, ms: 100 } }
        const [a, b] = await Promise.all([getLyrics(song(1)), getLyrics(song(1))])
        is('two that ask for the same song share the answer', [a === b, first(a), calls.length], [true, 10100, 2])
        calls = []; plan = { get: own, search: { fail: true } }
        const early = first(await getLyrics(song(2))); await sleep(5)
        plan = { get: own, search: others }
        is('not on another screen a moment later', [first(await getLyrics(song(2))), calls.length], [10900, 2])
        later += 6 * 60e3
        const then = first(await getLyrics(song(2))); await sleep(5)
        await getLyrics(song(2))
        is('a search that failed is asked again the next time', [early, then, calls.length], [10900, 10100, 4])
        plan = { get: own, search: { fail: true } }; await getLyrics(song(3)); await sleep(5); later += 6 * 60e3
        plan = { get: { fail: true }, search: { fail: true } }
        is('and until then what was there stays', first(await getLyrics(song(3))), 10900)
        plan = { get: { fail: true }, search: { fail: true } }
        const gone = await getLyrics(song(4)); await sleep(5)
        plan = { get: { status: 404 }, search: { body: [] } }
        const none = await getLyrics(song(4))
        calls = []; await getLyrics(song(4))
        is('no network is something else than no lyrics', [gone.failed, none.failed, none.lines, calls.length], [true, undefined, [], 0])
        plan = { get: own, search: { ...others, ms: 2200 } }
        const [t1, ms1] = await time(getLyrics(song(5)))
        plan = { get: { ms: 2200, ...own }, search: others }
        const [t2, ms2] = await time(getLyrics(song(6)))
        is('a slow answer doesn’t hold up lyrics that are there', [t1, t2, ms1 < 1900, ms2 < 1900], [10900, 10000, true, true])
        await sleep(1000)
        calls = []
        is('and counts the next time', [first(await getLyrics(song(5))), first(await getLyrics(song(6))), calls.length], [10100, 10100, 0])
        plan = { get: { status: 503 }, search: { body: [{ id: 9, duration: 200, plainLyrics: 'only words' }] } }
        is('lyrics without times are shown while it looks further', await getLyrics(song(7)), { lines: [], plain: 'only words', failed: true })
        plan = { get: { body: 'odd' }, search: { body: { odd: true } } }
        is('an answer that makes no sense is no lyrics, not an error', (await getLyrics(song(8))).lines, [])
      } finally { globalThis.fetch = real; Date.now = clock }
    }),

    async lyricsBack() {
      const { page, errors, close } = await open({ position: 4500, latency: 20 })
      await words(page)
      await lrclib(page, 'down')
      await page.keyboard.press('ArrowRight'); await sleep(200); await page.keyboard.press('ArrowRight')
      is('without a connection the screen says so', await until(page, () => /Can’t reach the lyrics/.test(document.querySelector('.lyrics .next')?.innerText)))
      const n = await asked(page)
      is('and it asks again by itself', await until(page, (x) => window.fake.calls.filter((c) => c.host === 'lrclib.net').length >= x + 4, n, 9000))
      await lrclib(page, null)
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      is('back online the lyrics are there at once, in the same song', await words(page, 1500))
      const m = await asked(page); await sleep(3000)
      is('and then it stops asking', await asked(page) - m, (x) => x <= 2) // (the next song's)
      // Lyrics without times stay while it asks for the ones with.
      await page.evaluate(() => { const had = new Set(); window.fake.respond = (u) => { if (u.hostname !== 'lrclib.net') return; if (u.pathname.endsWith('/get') || had.has(u.search)) throw new TypeError('Failed to fetch'); had.add(u.search); return new Response(JSON.stringify([{ id: 5, duration: 60, plainLyrics: 'only words' }])) } })
      await page.keyboard.press('ArrowRight'); await sleep(200); await page.keyboard.press('ArrowRight'); await sleep(800)
      const text = () => page.evaluate(() => document.querySelector('.lyrics .next')?.innerText)
      await until(page, () => /unsynced/.test(document.querySelector('.lyrics .next')?.innerText)); const seen = [await text()]
      await sleep(3000); seen.push(await text())
      is('what is there stays while it asks for more', seen, Array(2).fill('Only unsynced lyrics found for this song'))
      is('no errors without a connection', errors, [])
      await close()
    },

    async lyricsStall() {
      const { page, errors, close } = await open({ position: 4500, latency: 20, paused: true })
      await words(page)
      // A connection that never answers, and time that goes ten times as fast.
      const waits = await page.evaluate(() => {
        const real = AbortSignal.timeout.bind(AbortSignal), limit = new Map(); window.waits = []
        AbortSignal.timeout = (ms) => { const s = real(ms / 10); limit.set(s, ms); return s }
        window.fake.respond = (u, m, init) => (u.hostname === 'lrclib.net' ? new Promise((_, no) => window.waits.push(limit.get(init.signal)) && init.signal.addEventListener('abort', () => no(init.signal.reason))) : undefined)
        window.fake.skip(1); window.fake.skip(1); window.fake.emit()
        return new Promise((r) => setTimeout(() => r(window.waits), 700))
      })
      is('no request waits longer than 10 s', waits, (x) => x.length >= 2 && x.every((ms) => ms === 10000))
      is('a connection that stalls counts as none', await until(page, () => /Can’t reach the lyrics/.test(document.querySelector('.lyrics .next')?.innerText)))
      await lrclib(page, null)
      is('and the lyrics come as soon as it answers', await words(page, 9000))
      is('no errors when it stalls', errors, [])
      await close()
    },

    async lyricsKept() {
      const { page, ctx, errors, close } = await open({ position: 4500, latency: 20 })
      await words(page)
      await until(page, async () => (await caches.keys()).length && (await (await caches.open('lyrics-2')).keys()).length >= 1)
      is('the lyrics are put away for the next time', (await shelf(page))[0], 'lyrics-2 spotify:track:t0')
      await page.evaluate(async () => { await (await caches.open('lyrics-0')).put('/lyrics/old', new Response('{}')) })
      await always(ctx, 'down')
      await page.reload()
      is('a song heard before has its lyrics without asking', [await words(page), await asked(page)], [true, 0])
      is('what an older version kept is thrown away', (await shelf(page)).filter((x) => x.startsWith('lyrics-0')), [])
      // A week later they are still there at once, and LRCLIB is asked again behind them.
      await page.evaluate(async () => { const box = await caches.open('lyrics-2'), at = '/lyrics/spotify%3Atrack%3At0', o = await (await box.match(at)).json(); o.on -= 8 * 24 * 3600e3; await box.put(at, new Response(JSON.stringify(o))) })
      await page.reload()
      is('after a week they still are', [await words(page), await asked(page)], [true, 0])
      is('and then it asks again', await until(page, () => window.fake.calls.filter((c) => c.host === 'lrclib.net').length >= 2, null, 9000))
      is('which never takes them away', [await words(page, 100), (await shelf(page)).includes('lyrics-2 spotify:track:t0')], [true, true])
      // Only the last few hundred songs.
      await page.evaluate(async () => { const box = await caches.open('lyrics-2'), old = await (await box.match('/lyrics/spotify%3Atrack%3At0')).text(); for (let n = 0; n < 320; n++) await box.put(`/lyrics/x${n}`, new Response(old)) })
      await lrclib(page, null)
      await page.keyboard.press('ArrowRight'); await sleep(200); await page.keyboard.press('ArrowRight'); await words(page)
      is('no more than 300 songs, the last ones', await until(page, async () => { const all = await (await caches.open('lyrics-2')).keys(); return all.length === 300 && /t2$/.test(all.at(-1).url) }))
      is('no errors with kept lyrics', errors, [])
      await close()
    },

    // The search, which finds out that a song's own times are off, failed the last time.
    async lyricsKeptUnsure() {
      const { page, errors, close } = await open({ position: 4500, latency: 20, playing: true })
      await words(page); await sleep(300)
      await page.evaluate(async () => { for (const n of await caches.keys()) await caches.delete(n) })
      await lrclib(page, 'nosearch')
      await page.keyboard.press('ArrowRight'); await sleep(200); await page.keyboard.press('ArrowRight'); await words(page); await sleep(500)
      is('lyrics that were not checked are shown but not put away', await shelf(page).then((x) => x.filter((k) => /t2$/.test(k))), [])
      is('no errors when only the search fails', errors, [])
      await close()
      // No place to keep things: just as before.
      const o = await open({ position: 4500, latency: 20, paused: true })
      await o.ctx.addInitScript(() => { Object.defineProperty(window, 'caches', { value: undefined }) })
      await o.page.reload()
      is('without a place to keep them there are lyrics all the same', [await words(o.page), o.errors], [true, []])
      await o.close()
    },

    // The artist's genres are asked for ahead as well, but only when the look needs them.
    async lyricsLookAhead() {
      const run = async (settings, away) => {
        const o = await open({ position: 4500, latency: 20, genres: ['black metal', 'doom'], settings: { video: false, ...settings } })
        const known = () => o.page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('artist-genres') || '{}')).length)
        await words(o.page); await sleep(500)
        if (away) await o.page.evaluate(() => { window.fake.respond = (u) => { if (u.hostname !== 'lrclib.net') throw new TypeError('Failed to fetch') } })
        const n = await known(); await sleep(6000); const ahead = await known() - n
        await o.page.evaluate(() => { window.fake.respond = null; window.fake.skip(1) }); await sleep(1500)
        const out = [ahead, await known() - n]; await o.close(); return out
      }
      is('the look of the next song is known when it starts', await run({ mode: 'aes', vibe: true }), [1, 1])
      is('not when the songs have no look of their own', await run({ mode: 'aes', vibe: false }), [0, 0])
      is('a moment without network then doesn’t count as no genres', await run({ mode: 'aes', vibe: true }, true), [0, 1])
    },

    async lyricsRest() {
      const { page, errors, close } = await open({ position: 4500, latency: 20 })
      await words(page)
      const vis = (v) => page.evaluate((x) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')) }, v)
      const changes = () => page.evaluate(() => new Promise((r) => { let n = 0; const o = new MutationObserver((l) => { n += l.length }); o.observe(document.querySelector('.lyrics'), { subtree: true, childList: true, attributes: true, characterData: true }); setTimeout(() => { o.disconnect(); r(n) }, 3500) }))
      is('the words move while you can see them', await changes(), (n) => n > 5)
      await vis('hidden'); await until(page, () => document.querySelector('.view').hidden, null, 20000); await sleep(300)
      is('and rest when the window has been away for a while', await changes(), 0)
      await vis('visible')
      is('back at the right line at once', await page.evaluate(async () => {
        await new Promise((r) => setTimeout(r, 300))
        const L = ['The lamps along the river start to glow', 'I count the windows on the way back home', 'Your coat is still hanging by the door', 'And every road is quiet in the rain', 'Hold on hold on the night is young', 'We were paper boats on silver water', 'Say my name and turn the radio low', 'Nothing here is heavy anymore']
        const at = window.fake.position(), text = document.querySelector('.lyrics .cur:not(.out)')?.textContent.replace(/\s+/g, '')
        return [at, at + 600].some((t) => L[Math.floor((t - 1000) / 3000) % 8].replace(/ /g, '') === text) // (a line comes up a moment early)
      }))
      is('no errors while it rests', errors, [])
      await close()
    },
  }
}
