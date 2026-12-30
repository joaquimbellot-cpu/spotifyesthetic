// The lyrics as single words with their moments, for every screen that shows
// lyrics, and a hook that says which word the singer is at.
//
// There is one rule for all of it: a word is there to read TOUCH before it is sung.
// A song that only has times for its lines gets no made-up times for its words:
// the whole line comes in when it starts, the way Spotify shows its lyrics. (On 143
// songs guessed words were half a second off or more 43% of the time.)
import { useEffect, useState } from 'react'
import { useWindowShown } from './util.js'
import { isRtl, letters, sings, sungWords } from './words.js'

// Just before it is sung. In a study of lyrics people stopped feeling them as in
// time at 0.3 s early and 0.2 s late (Lizé Masclef e.a., ISMIR 2021).
export const TOUCH = 100
// Styles that show the line before its words light up do so this much earlier.
const EARLY = 250
// A whole line: its words come in one right after the other, all within a moment.
const STEP = 55, RIPPLE = 420, QUICK = 260
const ripple = (n) => Math.min(STEP, RIPPLE / n)

// About how long a word takes to sing. Only used to share out time between
// words that were timed together, and between the parts of a very long line.
const weight = (w) => 170 + 48 * Math.min(letters(w.text), 12)
const total = (words) => words.reduce((n, w) => n + weight(w), 0)

// When each word starts. `at` has the known moments; words that have the same one
// were timed together and get a part of that time each. `gone` is when the next
// line takes over.
function spread(words, at, start, end, gone) {
  const times = []
  for (let a = 0, b; a < words.length; a = b) {
    const t = at[a]
    for (b = a + 1; b < words.length && at[b] <= t; b++);
    const some = words.slice(a, b), sum = total(some)
    const till = b < words.length ? at[b] : end > t ? end : null
    const use = till !== null ? till - t : Math.min(Math.max(300, gone - t) * 0.88, sum * 1.15)
    let x = t
    for (const w of some) { times.push(x); x += (weight(w) / sum) * use }
  }
  // The last words get their turn before the next line takes over, if they are
  // nearly on time then. (Two people singing at once can't both be followed.)
  for (let k = words.length - 1, by = gone - 150; k >= 0 && times[k] > by; k--, by -= 70) times[k] = Math.max(start, by, times[k] - EARLY)
  return times
}

// [{ time, show, text, words: [{ text, t, d, glue }], from, rest, timed, whole, rtl }]
//   t     when the word starts (ms into the song), d how long it lasts
//   glue  written against the word before it, without a space
//   show  when the line can be on screen, before its first word is sung
//   from  how many words the song has before this line
//   rest  nobody sings here
//   timed the words' own moments are known
//   whole only the line's own time is known, so it comes in as a whole
export function buildSong(lines) {
  let from = 0
  let over = -Infinity // when the last word of the line before starts
  return (lines || []).map((l, i, all) => {
    const text = sings(l.text) ? l.text.trim() : ''
    const next = all[i + 1]?.time ?? l.time + 5000
    const ws = sungWords(text)
    const at = l.bits?.length === ws.length ? l.bits : l.at && ws.map((w) => l.at[w.tok])
    const own = Boolean(at?.length && at.every(Number.isFinite)), known = own ? at.map((x) => l.time + x) : ws.length === 1 ? [l.time] : null
    const step = ripple(ws.length), times = known ? spread(ws, known, l.time, l.end, next) : ws.map((_, k) => l.time + k * step)
    const words = ws.map((w, k) => ({ text: w.text, glue: w.glue, t: times[k], d: own ? Math.min(1400, Math.max(90, (times[k + 1] ?? Math.max(l.end || next, times[k] + 200)) - times[k])) : QUICK }))
    const show = ws.length && next > l.time ? Math.min(l.time, Math.max(l.time - EARLY, over + 200)) : l.time
    over = words.at(-1)?.t ?? l.time
    const line = { time: l.time, show, text, words, from, rest: !words.length, timed: own && new Set(known).size >= ws.length * 0.6, whole: Boolean(ws.length && !known), rtl: isRtl(text) }
    from += words.length
    return line
  })
}

const join = (words) => words.map((w, k) => (k && !w.glue ? ' ' : '') + w.text).join('')

// For styles that show a whole line at once: lines with more words than `max`
// become a few shorter ones, so the words can stay big. One that comes in as a
// whole may have twice as many: nobody knows when its second half is sung.
export function splitLines(song, max) {
  const most = (l) => (l.whole ? max * 2 : max)
  if (song.every((l) => l.words.length <= most(l))) return song
  return song.flatMap((l, i) => {
    const n = l.words.length
    if (n <= most(l)) return [l]
    const parts = Math.ceil(n / most(l))
    const sung = l.whole && Math.min(((song[i + 1]?.time ?? Infinity) - l.time) * 0.9, total(l.words))
    return Array.from({ length: parts }, (_, c) => {
      const a = Math.round((c * n) / parts)
      let words = l.words.slice(a, Math.round(((c + 1) * n) / parts))
      if (l.whole) { const t = l.time + (a / n) * sung, step = ripple(words.length); words = words.map((w, k) => ({ ...w, t: t + k * step })) }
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
