// The lyrics as single words with their moments, for every screen that shows
// lyrics, and a hook that says which word the singer is at.
//
// There is one rule for all of it: a word is there to read TOUCH before it is sung.
// Most songs come with the moment of every word (lyrics.js). Where a word has none, it
// is worked out from the times around it: how long the words are, how much time the
// line has, and how fast this song is sung. Measured on 115 songs whose word times are
// reliable, half of those moments are within 0.2 s and 1 in 6 is more than half a
// second off. (Showing the whole line when it starts was that for 7 words in 10.)
import { useEffect, useState } from 'react'
import { isSmall } from './strong.js'
import { useWindowShown } from './util.js'
import { isRtl, singable, sings, sungWords, syllables } from './words.js'

// Just before it is sung. In a study of lyrics people stopped feeling them as in
// time at 0.3 s early and 0.2 s late (Lizé Masclef e.a., ISMIR 2021).
export const TOUCH = 100
// Styles that show the line before its words light up do so this much earlier.
const EARLY = 250

// How long a word takes to sing, compared with others: longer with more syllables and
// more letters, a little shorter for the small ones, and with a breath after a comma.
const COMMA = /[,;:.!?…)]\W*$/
const long = (w) => {
  const { syl, len, wide } = syllables(w.text)
  return (100 + 55 * Math.min(len, 12) + 120 * syl + 330 * wide) * (isSmall(w.text) ? 0.85 : 1)
}
const sum = (list) => list.reduce((n, x) => n + x, 0)
// The time (ms) that words take which would fill `room` and are `size` long in all.
// A line that is followed at once by the next one is sung until then; a line with a
// pause after it at the pace of the song. (Near the point where the two meet it is a
// bit less than either.)
const FULL = 0.92, BEND = 4.5
const lasts = (room, size) => ((FULL * room) ** -BEND + size ** -BEND) ** (-1 / BEND)

// How fast a song is sung: ms for each unit of long(). Best known from the words that
// have a time. Otherwise from the lines that leave the least time for theirs, because
// those have no pause after them. (Not the ones with next to none, such as a line with
// its translation at the same moment.)
function paceOf(lines) {
  const known = [], tight = []
  for (const { ws, size, at, room } of lines) {
    if (ws.length < 3) continue
    if (at?.[0] != null && at.at(-1) != null && at.at(-1) > at[0]) known.push((at.at(-1) - at[0]) / sum(size.slice(0, -1)))
    if (room > 300) tight.push(room / sum(size))
  }
  const part = (list, p) => list.sort((a, b) => a - b)[Math.floor(list.length * p)]
  if (known.length > 4) return part(known, 0.5)
  return 1.04 * (tight.length > 5 ? Math.min(3, Math.max(0.2, part(tight, 0.2))) : 1) ** 0.4
}

// When each word starts. `at` has the known moments (null: not known); words that have
// the same one were timed together. The others get their part of the time between the
// known ones. `gone` is when the next line takes over.
function spread(size, at, start, end, gone, pace) {
  const times = [], n = size.length
  for (let a = 0, b; a < n; a = b) {
    const t = a || at[0] != null ? at[a] : start
    for (b = a + 1; b < n && !(at[b] != null && at[b] > t); b++);
    const some = size.slice(a, b), all = sum(some)
    // The last ones have until the line ends, when that is known, or the next one starts.
    const use = b < n ? lasts(at[b] - t, all * pace) : end > t ? end - t : lasts(Math.max(300, gone - t), all * pace)
    let x = t
    for (const s of some) { times.push(x); x += (s / all) * use }
  }
  // The last words get their turn before the next line takes over, if they are
  // nearly on time then. (Two people singing at once can't both be followed.)
  for (let k = n - 1, by = gone - 150; k >= 0 && times[k] > by; k--, by -= 70) times[k] = Math.max(start, by, times[k] - EARLY)
  return times
}

// [{ time, show, text, words: [{ text, t, d, glue }], from, rest, timed, rtl }]
//   t     when the word starts (ms into the song), d how long it lasts
//   glue  written against the word before it, without a space
//   show  when the line can be on screen, before its first word is sung
//   from  how many words the song has before this line
//   rest  nobody sings here
//   timed the words' own moments are known
export function buildSong(lines) {
  let from = 0
  let over = -Infinity // when the last word of the line before starts
  const all = (lines || []).map((l, i, all) => {
    const text = sings(l.text) ? l.text.trim() : '', ws = sungWords(text), next = all[i + 1]?.time ?? l.time + 5000
    const at = l.bits?.length === ws.length ? l.bits : l.at && ws.map((w) => l.at[w.tok])
    return { l, text, ws, next, room: Math.max(300, next - l.time), size: ws.map((w, k) => long(w) + (k < ws.length - 1 && COMMA.test(w.text) ? 240 : 0)), at: at && at.map((x) => (Number.isFinite(x) ? l.time + x : null)) }
  })
  const pace = paceOf(all)
  return all.map(({ l, text, ws, next, size, at }) => {
    let known = at || ws.map(() => null), end = known.some((x) => x !== null) ? l.end : null
    let t = spread(size, known, l.time, end, next, pace)
    // (Words borrowed from lines that are broken off somewhere else can still be too fast.)
    const ok = singable(t, next)
    if (at && ok.includes(null)) {
      known = known.map((x, k) => (ok[k] === null ? null : x))
      if (ok.at(-1) === null) end = null
      t = spread(size, known, l.time, end, next, pace)
    }
    const words = ws.map((w, k) => ({ text: w.text, glue: w.glue, t: t[k], d: Math.min(1400, Math.max(90, (t[k + 1] ?? (end > t[k] ? end : t[k] + size[k] * pace)) - t[k])) }))
    const show = ws.length && next > l.time ? Math.min(l.time, Math.max(l.time - EARLY, over + 200)) : l.time
    over = words.at(-1)?.t ?? l.time
    const line = { time: l.time, show, text, words, from, rest: !words.length, timed: ws.length > 0 && new Set(known.filter((x) => x !== null)).size >= ws.length * 0.6, rtl: isRtl(text) }
    from += words.length
    return line
  })
}

const join = (words) => words.map((w, k) => (k && !w.glue ? ' ' : '') + w.text).join('')

// For styles that show a whole line at once: lines with more words than `max`
// become a few shorter ones, so the words can stay big.
export function splitLines(song, max) {
  if (song.every((l) => l.words.length <= max)) return song
  return song.flatMap((l) => {
    const n = l.words.length
    if (n <= max) return [l]
    const parts = Math.ceil(n / max)
    return Array.from({ length: parts }, (_, c) => {
      const a = Math.round((c * n) / parts), words = l.words.slice(a, Math.round(((c + 1) * n) / parts))
      return { ...l, words, text: join(words), from: l.from + a, time: c ? words[0].t : l.time, show: c ? words[0].t : l.show }
    })
  }).sort((a, b) => a.time - b.time) // two voices can overlap
}

// Where the song is at `t`: the line (-1 before the first one) and how many of
// its words have started. `early` counts a line from when it may come up, a
// moment before it is sung.
export function placeAt(song, t, early) {
  let i = -1
  for (let a = 0, b = song.length - 1; a <= b;) {
    const m = (a + b) >> 1
    if ((early ? song[m].show : song[m].time) <= t) { i = m; a = m + 1 } else b = m - 1
  }
  let k = 0
  if (i >= 0) while (k < song[i].words.length && song[i].words[k].t <= t) k++
  return { i, k }
}

// How far back (ms) the song must go before a word is taken away again:
// Spotify corrects its position by a few hundredths every so often.
const BACK = 400

// { i, k, prev, prevK }: the line being sung, its words so far, and the line
// that was on screen before it. Re-renders only when that changes. It asks where
// the song is each time and sleeps until the next word is due, so pausing,
// seeking and Spotify correcting its position need no special care. While the
// window is minimized or hidden it rests, and starts afresh when that is over.
const NOWHERE = { song: null, i: -1, k: 0, prev: -1, prevK: 0 }
export function useSung(song, now, wake, { early = false, lead = TOUCH } = {}) {
  const [s, set] = useState(NOWHERE)
  const shown = useWindowShown()
  useEffect(() => {
    if (!song?.length) return
    if (!shown) { set(NOWHERE); return }
    let id
    const tick = () => {
      const t = now() + lead
      const at = placeAt(song, t, early)
      set((o) => {
        if (o.song !== song) return { song, ...at, prev: -1, prevK: 0 }
        if (o.i === at.i && o.k === at.k) return o
        if (o.i > at.i || (o.i === at.i && o.k > at.k)) {
          const line = song[o.i]
          if (t > (o.k ? line.words[o.k - 1].t : early ? line.show : line.time) - BACK) return o
        }
        return o.i === at.i ? { ...o, k: at.k } : { song, ...at, prev: o.i, prevK: o.k }
      })
      const line = song[at.i + 1]
      const next = Math.min(song[at.i]?.words[at.k]?.t ?? Infinity, (early ? line?.show : line?.time) ?? Infinity)
      id = setTimeout(tick, Math.min(250, Math.max(8, next - t)))
    }
    tick()
    return () => clearTimeout(id)
  }, [song, now, wake, early, lead, shown])
  // Until the first look at a new song, the last song's place in it means nothing.
  return s.song === song ? s : NOWHERE
}
