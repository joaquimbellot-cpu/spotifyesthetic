// The lyrics as single words with their moments, for the lyrics-only screen,
// and a hook that says which word the singer is at.
import { useEffect, useState } from 'react'
import { showTimes } from './lyrics.js'
import { isRtl, letters, sings, sungWords } from './words.js'

// About how long a word takes to sing. Only used to share out time between
// words when nobody has timed them one by one.
const weight = (w) => 170 + 48 * Math.min(letters(w.text), 12)

// When each word starts. `at` has the known moments; words that have the same
// one (or none at all) were timed together and get a part of that time each.
// `gone` is when the next line comes up, at most a moment before `next`.
function spread(words, at, start, end, next, gone) {
  const times = []
  for (let a = 0, b; a < words.length; a = b) {
    const t = at ? at[a] : start
    for (b = a + 1; b < words.length && (!at || at[b] <= t); b++);
    const sum = words.slice(a, b).reduce((n, w) => n + weight(w), 0)
    const till = b < words.length ? at[b] : at && end > t ? end : null
    // A guess that is late looks wrong, a guess that is early lets you read ahead.
    // So a line nobody timed word by word goes a bit quicker than it is usually
    // sung. (On 70 songs: 20% of the words clearly late instead of 32%, and on the
    // whole just as close.)
    const use = till !== null ? till - t : at ? Math.min(Math.max(300, gone - t) * 0.88, sum * 1.15) : Math.min(Math.max(300, next - t) * 0.8, sum * 0.85)
    let x = t
    for (let k = a; k < b; k++) { times.push(x); x += (weight(words[k]) / sum) * use }
    if (b === words.length) times.end = x
  }
  // Every word gets its turn before the next line takes over.
  for (let k = words.length - 1, by = gone - 150; at && k >= 0 && times[k] > by; k--, by -= 70) times[k] = Math.max(start, by)
  return times
}

// [{ time, show, text, words: [{ text, t, d, glue }], from, rest, timed, rtl }]
//   t     when the word starts (ms into the song), d how long it lasts
//   glue  written against the word before it, without a space
//   from  how many words the song has before this line
//   rest  nobody sings here
//   timed the words' own moments are known, not guessed
export function buildSong(lines) {
  let from = 0
  let over = 0 // when the line before is done
  return showTimes(lines || []).map((l, i, all) => {
    const text = sings(l.text) ? l.text.trim() : ''
    const next = all[i + 1]?.time ?? l.time + 5000
    const ws = sungWords(text)
    const at = l.bits?.length === ws.length ? l.bits : l.at && ws.map((w) => l.at[w.tok])
    const known = at?.length && at.every(Number.isFinite) ? at.map((x) => l.time + x) : null
    const times = spread(ws, known, l.time, l.end, next, all[i + 1]?.show ?? next)
    const words = ws.map((w, k) => ({ text: w.text, glue: w.glue, t: times[k], d: Math.min(1400, Math.max(90, (times[k + 1] ?? Math.max(l.at && l.end ? l.end : known ? next : times.end, times[k] + 200)) - times[k])) }))
    const show = l.show ?? (ws.length ? Math.min(l.time, Math.max(l.time - 400, over + 60)) : l.time)
    over = Math.max(over, ws.length ? Math.max(times.at(-1), Math.min(times.end, next)) : l.time)
    const line = { time: l.time, show, text, words, from, rest: !words.length, timed: Boolean(known) && new Set(known).size >= ws.length * 0.6, rtl: isRtl(text) }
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
// seeking and Spotify correcting its position need no special care.
export function useSung(song, now, wake, { early = false, lead = 70 } = {}) {
  const [s, set] = useState({ song: null, i: -1, k: 0, prev: -1, prevK: 0 })
  useEffect(() => {
    if (!song?.length) return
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
  }, [song, now, wake, early, lead])
  // Until the first look at a new song, the last song's place in it means nothing.
  return s.song === song ? s : { song, i: -1, k: 0, prev: -1, prevK: 0 }
}
