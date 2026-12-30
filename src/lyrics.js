// Synced lyrics from LRCLIB (https://lrclib.net), a free community database.
// Many songs also have the moment every single word is sung ("word timing").
import { PACKED, rushed, sungWords } from './words.js'
import { choose, forget, plain } from './lyricsPick.js'
import { careless, lend } from './lyricsLend.js'
import { putAway, takeOut } from './lyricsShelf.js'

// Anybody can send lyrics in, so odd ones must not hold up the app: only searches that
// take one pass over a line, and nothing much bigger than real lyrics. (Of 4,500 the
// biggest had 62,000 letters with all its times, 7,000 without, 156 lines and 138
// letters in a line.)
const LONGEST = 5e5
const tooMuch = (lines) => lines.length > 2000 || lines.some((l) => l.text.length > 1000) || lines.reduce((n, l) => n + l.text.length, 0) > 5e4

// A line without its [tags], from each '[' to the first ']' after it.
function noTags(s) {
  let out = '', at = 0
  for (let a, b; (a = s.indexOf('[', at)) >= 0 && (b = s.indexOf(']', a)) >= 0; at = b + 1) out += s.slice(at, a)
  return out + s.slice(at)
}

export function parseLrc(lrc) {
  if (typeof lrc !== 'string' || lrc.length > LONGEST) return []
  const lines = []
  for (const raw of lrc.split('\n')) {
    const tags = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)]
    let text = noTags(raw)
    // Now and then every word has a tag of its own: <00:12.30> Hello <00:12.80> there
    // (without spaces around them they stand between words, or inside one).
    if (text.includes('<')) text = text.replace(/<\d+:\d+(?:\.\d+)?>/g, /\s<\d+:|\d>\s/.test(text.trim()) || PACKED.test(text) ? '' : ' ').replace(/\s+/g, ' ')
    text = text.trim()
    for (const t of tags) lines.push({ time: (Number(t[1]) * 60 + Number(t[2])) * 1000, text })
  }
  return tooMuch(lines) ? [] : lines.sort((a, b) => a.time - b.time)
}

// One YAML value on one line: "…", '…' or bare. undefined = not something this
// small reader understands.
function scalar(v) {
  if (v[0] === '"') { try { return JSON.parse(v) } catch { return undefined } }
  if (v[0] === "'") return /^'(?:[^']|'')*'$/.test(v) ? v.slice(1, -1).replace(/''/g, "'") : undefined
  return /^[|>&*!%@`[{]/.test(v) ? undefined : v
}

// LRCLIB sends word timing as a small YAML (now and then JSON) file:
//   lines: [{ text, start_ms, end_ms, words: [{ text, start_ms, end_ms }] }]
// This reads just that shape. Anything it doesn't expect makes it give up
// (null), and the words' times are then borrowed or worked out (see picking).
export function readLyricsfile(src) {
  if (typeof src !== 'string' || src.length > LONGEST) return null
  let lines = []
  if (/^\s*\{/.test(src)) {
    try { lines = JSON.parse(src).lines } catch { return null }
  } else {
    let inLines = false, line = null, word = null, wordsAt = -1, wordAt = -1
    for (const raw of src.split('\n')) {
      if (!raw.trim() || raw[0] === '#') continue
      const m = /^( *)(- +)?([a-z_]+):(|\s.*)$/s.exec(raw), val = m?.[4].trim()
      if (!inLines) { if (m && !m[1] && !m[2] && m[3] === 'lines') { if (val && val !== '[]') return null; inLines = !val } continue }
      if (m && !m[1] && !m[2]) break // the next part of the file
      if (!m) return null
      const at = m[1].length, col = at + (m[2]?.length || 0)
      if (m[2]) {
        if (line && wordsAt >= 0 && at >= wordsAt) { word = {}; wordAt = at; line.words.push(word) }
        else { line = {}; lines.push(line); word = null; wordsAt = -1 }
      }
      if (!line) return null
      if (word && col <= wordAt) { word = null; wordsAt = -1 }
      if (!word && m[3] === 'words') { line.words = []; wordsAt = val ? -1 : col; if (val && val !== '[]') return null; continue }
      const o = word || line
      if (m[3] === 'text') { if ((o.text = scalar(val)) === undefined) return null }
      else if (m[3] === 'start_ms' || m[3] === 'end_ms') o[m[3]] = val === 'null' ? null : Number(val)
    }
  }
  if (!Array.isArray(lines)) return null
  const ok = (x) => x && typeof x.text === 'string' && Number.isFinite(x.start_ms)
  lines = lines.filter(ok)
  return tooMuch(lines) ? null : lines.map((l) => ({ ...l, words: Array.isArray(l.words) && l.words.every(ok) ? l.words : [] }))
}

// The moment each word on screen starts, from LRCLIB's pieces (a piece can be
// half a word). null when they don't spell the same line, or make no sense.
export function wordTimes(text, pieces, shown = text.split(/\s+/).filter(Boolean)) {
  if (!pieces?.length) return null
  const all = []
  for (const p of pieces) for (const c of plain(p.text)) all.push([c, p.start_ms])
  const out = []
  let k = 0
  for (const w of shown) {
    const t = plain(w)
    out.push(all[Math.min(k, all.length - 1)]?.[1])
    for (const c of t) if (all[k++]?.[0] !== c) return null
  }
  if (k !== all.length || !out.length) return null
  for (let j = 1; j < out.length; j++) if (out[j] < out[j - 1]) return null
  return out
}

// The word file as lyrics lines: { time, text, at } where `at` says when each
// word starts, counted from the start of the line, and `bits` the same for the
// words of sungWords() where those differ. Neither for a line whose words come
// impossibly fast. LRCLIB's word file is made separately from the plain synced
// lyrics (its own lines, its own times), so here it is used whole. (lend() then
// only borrows the rhythm of the words. It leaves `bits` for every line, with
// null for the words that nobody knows.) null if it isn't good enough.
const GAP = 5000
export function wordLines(file) {
  const sung = file?.filter((l) => plain(l.text))
  if (!sung?.length) return null
  const lines = []
  let timed = 0
  sung.sort((a, b) => a.start_ms - b.start_ms).forEach((l, i) => {
    const text = l.text.trim(), next = sung[i + 1]?.start_ms ?? Infinity
    let at = wordTimes(text, l.words), end = Number.isFinite(l.end_ms) ? l.end_ms : null
    if (at) timed++
    // (Then the line doesn't end when they do either, but after about as long as it takes.)
    if (at && rushed(at, next - l.start_ms)) { end = Math.max(end, Math.min(next, l.start_ms + at.length * 300)); at = null }
    const from0 = (x) => Math.max(0, x - l.start_ms)
    const ws = at && sungWords(text)
    const prev = lines.at(-1)
    // Nobody sings for a while: show the ♪ instead of an old line.
    if (prev?.end && l.start_ms - prev.end > GAP) lines.push({ time: prev.end + 600, text: '' })
    lines.push({ time: l.start_ms, text, end, at: at && at.map(from0), ...(at && ws.some((w, k) => w.tok !== k) ? { bits: wordTimes(text, l.words, ws.map((w) => w.text))?.map(from0) } : null) })
  })
  if (lines.at(-1).end) lines.push({ time: lines.at(-1).end + 600, text: '' })
  return timed >= sung.length * 0.5 ? lines : null
}

// LRCLIB answers within a second as a rule. After this long it counts as failed.
// (More the next time, in case it is just very busy.)
const GIVE_UP = 10000, GIVE_UP_AGAIN = 30000
const ask = async (what, limit, query) => {
  const res = await fetch(`https://lrclib.net/api/${what}?${new URLSearchParams(query)}`, { signal: AbortSignal.timeout(limit) })
  if ([400, 404, 422].includes(res.status)) return null // it doesn't have this song, or can't look for it
  if (!res.ok) throw new Error(`LRCLIB error ${res.status}`)
  return res.json()
}
// The name without what other people leave out when they send lyrics in.
const shortName = (name) => name.replace(/\s+[-–(\[]\s*(?:\d{4}\s+)?(?:digital(?:ly)?\s+)?remaster.*$/i, '').replace(/\s+[([](?:feat|ft|with)\b[^)\]]*[)\]]/i, '').trim() || name

// The lyrics out of what LRCLIB knows: the song's own entry (may be null) and
// everything a search found. Anybody can send lyrics in, so about one song in ten
// comes half a second early or late as a whole. The other entries show which.
// It takes a moment (often a dozen entries with the time of every word), so it stops
// after each entry to let the screen move on.
const SAME = 2 // seconds: a bigger difference in length is another version of the song
const off = (x, seconds) => Math.abs(x.duration - seconds)
function* picking(own, found, seconds) {
  const far = (x) => off(x, seconds)
  const near = found.filter((x) => x.syncedLyrics && x.id !== own?.id && far(x) <= SAME)
    .sort((a, b) => (far(a) > 1) - (far(b) > 1) || Boolean(b.hasWordSync) - Boolean(a.hasWordSync) || far(a) - far(b))
  const synced = [...(own?.syncedLyrics ? [own] : []), ...near.filter((x) => far(x) <= 1 || (!own?.syncedLyrics && x === near[0]))]
  const all = [], read = new Map() // (half of them are copies: read once)
  const add = (text, how) => {
    if (!read.has(text)) read.set(text, how(text))
    if (read.get(text)?.length) all.push(read.get(text))
  }
  for (const x of synced) {
    if (x.hasWordSync) add(x.lyricsfile, (f) => wordLines(readLyricsfile(f)))
    add(x.syncedLyrics, parseLrc)
    yield
  }
  let lines = all.length ? choose(all) : []
  if (lines.length) {
    // Words without a good time get it from the others, also from another version of the song.
    if (wordsKnown(lines) < 1 || careless(lines)) {
      const others = new Map() // (half of them are copies: read once)
      for (const x of [own, ...found].filter((x) => x?.hasWordSync).sort((a, b) => far(a) - far(b))) {
        if (others.size > 7 || others.has(x.syncedLyrics)) continue
        const theirs = read.get(x.lyricsfile) || wordLines(readLyricsfile(x.lyricsfile))
        others.set(x.syncedLyrics, theirs && theirs !== lines ? { lines: theirs, far: far(x) > SAME } : null)
        yield
      }
      lines = yield* lend(lines, [...others.values()].filter(Boolean))
    }
    forget()
    return { lines, plain: null }
  }
  forget()
  // Another version's times would be wrong all the time, so without any.
  const plain = own?.plainLyrics || [...found].sort((a, b) => far(a) - far(b)).find((x) => x.plainLyrics)?.plainLyrics
  return { lines, plain: plain ? String(plain).slice(0, 5e4) : null }
}
// Which part of the words has a moment of its own (0 to 1).
export function wordsKnown(lines) {
  let all = 0, known = 0
  for (const { text, at, bits } of lines) {
    const times = bits || at
    all += Math.max(0, (times || sungWords(text)).length - 1)
    if (times) for (let k = 1; k < times.length; k++) if (Number.isFinite(times[k])) known++
  }
  return all ? known / all : 1
}
export function pickLyrics(own, found, seconds) {
  const it = picking(own, found, seconds)
  for (;;) { const { done, value } = it.next(); if (done) return value }
}
const TURN = 4 // ms of work before something else gets a turn
const turn = () => (globalThis.scheduler?.yield ? scheduler.yield() : new Promise((r) => setTimeout(r)))
async function pickInTurns(own, found, seconds) {
  const it = picking(own, found, seconds)
  for (let from = performance.now(); ;) {
    const { done, value } = it.next()
    // A copy that stands on its own: otherwise every line keeps the whole file it
    // was cut out of in memory.
    if (done) return JSON.parse(JSON.stringify(value))
    if (performance.now() - from > TURN) { await turn(); from = performance.now() }
  }
}

const wait = (ms, value) => new Promise((r) => setTimeout(r, ms, value))
const PATIENCE = 1500 // ms to wait for other answers, once one of them has lyrics
const cache = new Map() // uri -> { result, sure, on }, sure: LRCLIB answered everything we asked
function hold(uri, result, sure) {
  cache.delete(uri)
  cache.set(uri, { result, sure, on: Date.now() })
  if (cache.size > 60) cache.delete(cache.keys().next().value)
}
const busy = new Map() // uri -> the lookup under way

function remember(uri, result, sure) {
  const old = cache.get(uri)
  if (sure ? !result.lines.length && old?.result.lines.length : old?.sure || !result.lines.length) return
  hold(uri, result, sure)
  if (sure && result.lines.length) putAway(uri, result)
}

// A search gives 20 entries at most, and for a well-known song those can all be ones
// without the words' times while others have them. So when most words have none, it is
// searched in other ways too. Those find other songs as well: only the same one counts.
const FULL = 20, ENOUGH = 0.6
const enough = (r) => r.lines.length > 0 && wordsKnown(r.lines) >= ENOUGH
const alike = (a, b) => { const x = plain(a || ''), y = plain(b || ''); return Boolean(x && y) && (x.includes(y) || y.includes(x)) }

// Asks LRCLIB for the song's own entry and for everything a search finds. Gives
// { first, all }: the lyrics as soon as there is enough to go by, and when the rest
// is in as well (that counts the next time you play the song).
function lookUp({ uri, name, artist, album, duration }, again) {
  const seconds = duration / 1000, limit = again ? GIVE_UP_AGAIN : GIVE_UP, title = shortName(name)
  let own, found // undefined: no answer (yet)
  let last, best // which of those it went by the last time, and what came out
  const ways = [] // the other searches that make sense
  let wide = false // whether they are done
  const get = ask('get', limit, { track_name: name, artist_name: artist, album_name: album, duration: Math.round(seconds) }).then((x) => { own = x })
  const search = ask('search', limit, { track_name: title, artist_name: artist }).then((x) => {
    found = x || []
    // One that isn't full had everything there is, but for a title with something added
    // ("Song - Live"): that can be the name of the album in there.
    const full = found.length >= FULL
    if (full || /\s[-–([]/.test(title)) ways.push({ q: `${title} ${artist}` })
    if (full && album) ways.push({ track_name: title, artist_name: artist, album_name: album })
    wide = !ways.length
  })
  const both = Promise.allSettled([get, search])
  const look = async () => {
    const all = own !== undefined && found !== undefined
    last = [own, found]
    const result = await pickInTurns(own, found || [], seconds), sure = all && (wide || enough(result))
    remember(uri, result, sure)
    // Offline is not the same as "no lyrics".
    return (best = all || result.lines.length ? result : { ...result, failed: true })
  }
  const widen = async (result) => {
    for (const query of ways) {
      if (enough(result)) break
      const known = new Set(found.map((x) => x.id)), more = (await ask('search', limit, query)) || []
      const extra = more.filter((x) => !known.has(x.id) && alike(x.artistName, artist) && alike(x.trackName, title))
      if (extra.length) { found = [...found, ...extra]; result = await look() }
    }
    wide = true
    if (!enough(result)) remember(uri, result, true)
    return result
  }
  // Something slow shouldn't hold up the lyrics when they are there: one of the first two
  // answers, or the other searches after them.
  const patience = Promise.any([
    get.then(() => own?.syncedLyrics || Promise.reject()),
    search.then(() => found.some((x) => x.syncedLyrics && off(x, seconds) <= SAME) || Promise.reject()),
  ]).catch(() => both).then(() => wait(PATIENCE))
  const start = Promise.race([both, patience]).then(look)
  const all = Promise.all([start, both]).then(async ([result]) => {
    if (last[0] !== own || last[1] !== found) result = await look()
    return own === undefined || found === undefined || wide || enough(result) ? result : widen(result).catch(() => best)
  })
  const first = start.then((result) => (enough(result) ? result : Promise.race([all, patience.then(() => best)])))
  return { first, all }
}

const WEEK = 7 * 24 * 3600e3, WHILE = 5 * 60e3
const nothing = () => ({ lines: [], plain: null })

// { lines, plain }: lines with their times, or only the text when nobody knows those.
// `failed` when LRCLIB couldn't be reached: ask `again` in a while.
export async function getLyrics(track, again) {
  if (!track) return null
  const { uri } = track, old = cache.get(uri)
  // (When not everything was in, that isn't asked again on every other screen you open.)
  if (old && (old.sure || Date.now() - old.on < WHILE)) return old.result
  let job = busy.get(uri)
  if (!job) {
    let rest
    job = (old ? Promise.resolve() : takeOut(uri)).then((kept) => {
      if (kept) {
        // Heard before: there at once. After a week LRCLIB may know better, for the
        // next time. (Not right now, the song has just started.)
        hold(uri, kept.result, true)
        if (Date.now() - kept.on > WEEK) rest = wait(5000).then(() => lookUp(track).all)
        return kept.result
      }
      const asked = lookUp(track, again)
      rest = asked.all
      return asked.first
    }).catch(nothing)
    busy.set(uri, job)
    job.then(() => rest).catch(() => {}).then(() => busy.delete(uri))
  }
  if (!old) return job
  // The last time not everything was in. Those lyrics are still better than none.
  return Promise.race([job.then((r) => (r.lines.length ? r : old.result)), wait(PATIENCE, old.result)])
}

// How much earlier (ms) you've set a song's lyrics to come, or later (below 0).
// 0 is the normal timing, and what every song goes back to when the app starts.
const nudges = new Map()
export const getNudge = (uri) => nudges.get(uri) ?? 0
export const setNudge = (uri, ms) => { nudges.set(uri, ms) }
try { localStorage.removeItem('lyrics-nudge') } catch { /* older versions kept them */ }
