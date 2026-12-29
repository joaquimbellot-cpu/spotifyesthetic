// Synced lyrics from LRCLIB (https://lrclib.net), a free community database.
// Many songs also have the moment every single word is sung ("word timing").
import { sungWords } from './words.js'
import { choose } from './lyricsPick.js'

const cache = new Map()

export function parseLrc(lrc) {
  const lines = []
  for (const raw of lrc.split('\n')) {
    const tags = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)]
    const text = raw.replace(/\[[^\]]*\]/g, '').trim()
    for (const t of tags) lines.push({ time: (Number(t[1]) * 60 + Number(t[2])) * 1000, text })
  }
  return lines.sort((a, b) => a.time - b.time)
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
// (null), and the lyrics then work line by line as they always did.
export function readLyricsfile(src) {
  if (typeof src !== 'string' || src.length > 2e6) return null
  let lines = []
  if (/^\s*\{/.test(src)) {
    try { lines = JSON.parse(src).lines } catch { return null }
  } else {
    let inLines = false, line = null, word = null, wordsAt = -1, wordAt = -1
    for (const raw of src.split('\n')) {
      if (!raw.trim() || raw[0] === '#') continue
      const m = /^( *)(- +)?([a-z_]+):(?: +(.*?))? *\r?$/.exec(raw)
      if (!inLines) { if (m && !m[1] && !m[2] && m[3] === 'lines') { if (m[4] && m[4] !== '[]') return null; inLines = !m[4] } continue }
      if (m && !m[1] && !m[2]) break // the next part of the file
      if (!m) return null
      const at = m[1].length, col = at + (m[2]?.length || 0)
      if (m[2]) {
        if (line && wordsAt >= 0 && at >= wordsAt) { word = {}; wordAt = at; line.words.push(word) }
        else { line = {}; lines.push(line); word = null; wordsAt = -1 }
      }
      if (!line) return null
      if (word && col <= wordAt) { word = null; wordsAt = -1 }
      const val = m[4] ?? ''
      if (!word && m[3] === 'words') { line.words = []; wordsAt = val ? -1 : col; if (val && val !== '[]') return null; continue }
      const o = word || line
      if (m[3] === 'text') { if ((o.text = scalar(val)) === undefined) return null }
      else if (m[3] === 'start_ms' || m[3] === 'end_ms') o[m[3]] = val === 'null' ? null : Number(val)
    }
  }
  if (!Array.isArray(lines)) return null
  const ok = (x) => x && typeof x.text === 'string' && Number.isFinite(x.start_ms)
  return lines.filter(ok).map((l) => ({ ...l, words: Array.isArray(l.words) && l.words.every(ok) ? l.words : [] }))
}

const plainText = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')

// The moment each word on screen starts, from LRCLIB's pieces (a piece can be
// half a word). null when they don't spell the same line, or make no sense.
export function wordTimes(text, pieces, shown = text.split(/\s+/).filter(Boolean)) {
  if (!pieces?.length) return null
  const all = []
  for (const p of pieces) for (const c of plainText(p.text)) all.push([c, p.start_ms])
  const out = []
  let k = 0
  for (const w of shown) {
    const t = plainText(w)
    out.push(all[Math.min(k, all.length - 1)]?.[1])
    for (const c of t) if (all[k++]?.[0] !== c) return null
  }
  if (k !== all.length || !out.length) return null
  for (let j = 1; j < out.length; j++) if (out[j] < out[j - 1]) return null
  return out
}

// The word file as lyrics lines: { time, text, at } where `at` says when each
// word starts, counted from the start of the line, and `bits` the same for the
// words of sungWords() where those differ. LRCLIB's word file is made
// separately from the plain synced lyrics (its own lines, its own times), so
// it is used whole, never mixed with them. null if it isn't good enough.
const GAP = 5000
export function wordLines(file) {
  const sung = file?.filter((l) => plainText(l.text))
  if (!sung?.length) return null
  const lines = []
  let timed = 0
  for (const l of [...sung].sort((a, b) => a.start_ms - b.start_ms)) {
    const text = l.text.trim()
    const at = wordTimes(text, l.words)
    const from0 = (x) => Math.max(0, x - l.start_ms)
    const ws = at && sungWords(text)
    if (at) timed++
    const prev = lines.at(-1)
    // Nobody sings for a while: show the ♪ instead of an old line.
    if (prev?.end && l.start_ms - prev.end > GAP) lines.push({ time: prev.end + 600, text: '' })
    lines.push({ time: l.start_ms, text, end: Number.isFinite(l.end_ms) ? l.end_ms : null, at: at && at.map(from0), ...(at && ws.some((w, k) => w.tok !== k) ? { bits: wordTimes(text, l.words, ws.map((w) => w.text))?.map(from0) } : null) })
  }
  if (lines.at(-1).end) lines.push({ time: lines.at(-1).end + 600, text: '' })
  return timed >= sung.length * 0.5 ? lines : null
}

const ask = async (what, query) => {
  const res = await fetch(`https://lrclib.net/api/${what}?${new URLSearchParams(query)}`)
  if (res.status === 404) return null // it doesn't have this song
  if (!res.ok) throw new Error(`LRCLIB error ${res.status}`)
  return res.json()
}
// The name without what other people leave out when they send lyrics in.
const shortName = (name) => name.replace(/\s+[-–(\[]\s*(?:\d{4}\s+)?(?:digital(?:ly)?\s+)?remaster.*$/i, '').replace(/\s+[([](?:feat|ft|with)\b[^)\]]*[)\]]/i, '').trim() || name

// The lyrics out of what LRCLIB knows: the song's own entry (may be null) and
// everything a search found. Anybody can send lyrics in, so about one song in ten
// comes half a second early or late as a whole. The other entries show which.
const SAME = 2 // seconds: a bigger difference in length is another version of the song
export function pickLyrics(own, found, seconds) {
  const off = (x) => Math.abs(x.duration - seconds)
  const near = found.filter((x) => x.syncedLyrics && x.id !== own?.id && off(x) <= SAME)
    .sort((a, b) => (off(a) > 1) - (off(b) > 1) || Boolean(b.hasWordSync) - Boolean(a.hasWordSync) || off(a) - off(b))
  const synced = [...(own?.syncedLyrics ? [own] : []), ...near.filter((x) => off(x) <= 1 || (!own?.syncedLyrics && x === near[0]))]
  const all = synced.flatMap((x) => [x.hasWordSync ? wordLines(readLyricsfile(x.lyricsfile)) : null, parseLrc(x.syncedLyrics)].filter((l) => l?.length))
  if (all.length) return { lines: choose(all), plain: null }
  // Another version's times would be wrong all the time, so without any.
  const plain = own?.plainLyrics || [...found].sort((a, b) => off(a) - off(b)).find((x) => x.plainLyrics)?.plainLyrics
  return { lines: [], plain: plain || null }
}

const PATIENCE = 1500 // ms to wait for the search, once the song's own entry is there
export async function getLyrics(track) {
  if (!track) return null
  if (cache.has(track.uri)) return cache.get(track.uri)
  const seconds = track.duration / 1000
  const keep = (result) => {
    cache.set(track.uri, result)
    if (cache.size > 60) cache.delete(cache.keys().next().value)
    return result
  }
  let failed = false
  const none = () => { failed = true; return null }
  const search = ask('search', { track_name: shortName(track.name), artist_name: track.artist }).catch(none)
  const own = await ask('get', { track_name: track.name, artist_name: track.artist, album_name: track.album, duration: Math.round(seconds) }).catch(none)
  const late = Symbol('late')
  const found = own?.syncedLyrics ? await Promise.race([search, new Promise((r) => setTimeout(r, PATIENCE, late))]) : await search
  if (found === late) {
    // A slow search shouldn't hold up the lyrics: it counts the next time you play it.
    search.then((x) => x && keep(pickLyrics(own, x, seconds)))
    return keep(pickLyrics(own, [], seconds))
  }
  const result = pickLyrics(own, found || [], seconds)
  // Offline is not the same as "no lyrics": ask again the next time.
  return failed && !result.lines.length ? result : keep(result)
}

// How much earlier (ms) you've set a song's lyrics to come, or later (below 0).
// 0 is the normal timing, and what every song goes back to when the app starts.
const nudges = new Map()
export const getNudge = (uri) => nudges.get(uri) ?? 0
export const setNudge = (uri, ms) => { nudges.set(uri, ms) }
try { localStorage.removeItem('lyrics-nudge') } catch { /* older versions kept them */ }
