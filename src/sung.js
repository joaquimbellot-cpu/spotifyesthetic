// The lyrics as single words with their moments, for the lyrics-only screen,
// and a hook that says which word the singer is at.
import { useEffect, useState } from 'react'
import { showTimes } from './lyrics.js'

const SINGS = /[\p{L}\p{N}]/u

// About how long a word takes to sing. Only used to share out a line's time
// between its words when nobody has timed them.
const weight = (w) => 170 + 48 * Math.min(w.length, 12)

// [{ time, show, text, words: [{ text, t, d }], from, rest }]
//   t     when the word starts (ms into the song), d how long it lasts
//   from  how many words the song has before this line
//   rest  nobody sings here
export function buildSong(lines) {
  let from = 0
  let over = 0 // when the line before is done
  return showTimes(lines || []).map((l, i, all) => {
    const text = SINGS.test(l.text) ? l.text.trim() : ''
    const next = all[i + 1]?.time ?? l.time + 5000
    const ws = text.split(/\s+/).filter(Boolean)
    const room = Math.max(300, next - l.time)
    let times = l.at?.length === ws.length ? l.at.map((x) => l.time + x) : null
    let end = l.at && l.end ? l.end : next
    if (!times) {
      const sum = ws.reduce((n, w) => n + weight(w), 0)
      const use = Math.min(room * 0.88, sum * 1.15)
      let at = l.time
      times = ws.map((w) => { const t = at; at += (weight(w) / sum) * use; return t })
      end = at
    }
    const words = ws.map((w, k) => ({ text: w, t: times[k], d: Math.min(1400, Math.max(90, (times[k + 1] ?? Math.max(end, times[k] + 200)) - times[k])) }))
    const show = l.show ?? (ws.length ? Math.min(l.time, Math.max(l.time - 400, over + 60)) : l.time)
    over = Math.max(over, ws.length ? Math.max(times.at(-1), Math.min(end, next)) : l.time)
    const line = { time: l.time, show, text, words, from, rest: !words.length, timed: Boolean(l.at) }
    from += words.length
    return line
  })
}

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
      return { ...l, words, text: words.map((w) => w.text).join(' '), from: l.from + a, time: c ? words[0].t : l.time, show: c ? words[0].t : l.show }
    })
  })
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
