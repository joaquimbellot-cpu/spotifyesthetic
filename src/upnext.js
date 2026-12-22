// Makes sense of Spotify's "what plays next" list, which is only half true:
//  - songs you added come first, but nothing says which ones they are;
//  - it is always filled up to 20 by going round the playlist or album again,
//    even when repeat is off and the music will really stop at the end;
//  - while one song repeats, it is that song 20 times.
// So: match the start of the list against the songs added here, and cut the rest
// where it goes round.
const artist = (t) => (typeof t.artists === 'string' ? t.artists.split(', ')[0] : t.artists?.[0]?.name) || ''
// The same song, also when Spotify swapped it for a copy with another id.
export const same = (a, b) => Boolean(a && b) && (a.uri === b.uri || (Boolean(a.name) && a.name === b.name && artist(a) === artist(b)))

// queue: Spotify's list. added: the songs added here that haven't played yet.
// base: the songs that played last from this playlist, newest first (not the
// ones added here; one added on a phone can be among them).
// order: the playlist's own order, if known. ended: the in-app player says
// nothing comes after this song.
// Gives { mine, rest, missing, end }: `mine` are the songs lined up by hand,
// here or on a phone, `missing` the ones added here that Spotify doesn't list, `end` is true when `rest` runs to the end of the playlist or album.
export function arrange({ queue, added = [], base = [], order = null, shuffle = false, repeat = 'off', ended = false }) {
  if (repeat === 'track') return { mine: added, rest: [], missing: [], end: false }
  const split = (order?.length && !shuffle && byOrder(queue, added, base, order)) || byMemory(queue, added, base)
  const mine = queue.slice(0, split.from)
  const missing = without(added, mine)
  if (ended && repeat === 'off') return { mine, rest: [], missing, end: true }
  // Shuffled, only Spotify knows the order, and it may still mix it again: show
  // the near future, and no end that might not be one.
  if (shuffle) return { mine, rest: queue.slice(split.from, Math.min(split.to, split.from + 10)), missing, end: false }
  return { mine, rest: queue.slice(split.from, split.to), missing, end: split.end }
}

// The playlist's order is known: the added songs are whatever comes before the
// point from which the list simply follows the playlist (it may leave out a few
// songs that can't be played, and goes round at the end).
// More than one reading can fit: take the one that needs the fewest surprises
// (songs added on a phone, songs taken out there, songs that can't be played).
function byOrder(queue, added, base, order) {
  let best = null
  base.forEach((b, old) => [1, 4].forEach((gap) => {
    const r = follow(queue, b, order, gap)
    if (!r) return
    const mine = queue.slice(0, r.from)
    r.odd = old + r.skipped + without(mine, added).length + 1.5 * without(added, mine).length
    if (!best || r.odd < best.odd) best = r
  }))
  return best
}
// The songs of `a` that aren't in `b`, each one counted once.
function without(a, b) {
  const left = b.slice()
  return a.filter((t) => { const i = left.findIndex((x) => same(x, t)); if (i >= 0) left.splice(i, 1); return i < 0 })
}
function follow(queue, base, order, GAP) {
  const n = order.length
  const spots = order.flatMap((t, i) => (same(t, base) ? [i] : []))
  for (let from = 0; from < queue.length; from++) {
    for (const spot of spots) {
      let at = spot, to = queue.length, end = false, i = from, skipped = 0
      for (; i < queue.length; i++) {
        let step = 1
        while (step <= GAP && !same(order[(at + step) % n], queue[i])) step++
        if (step > GAP) break
        at += step
        if (!end) skipped += step - 1
        if (at >= n && !end) { to = i; end = true }
      }
      // Songs from outside the playlist after it are Spotify's own suggestions.
      const strays = i > from && queue.slice(i).every((t) => !order.some((o) => same(o, t)))
      if (i < queue.length && !strays) continue
      if (i < queue.length && !end) return { from, to: queue.length, end: false, skipped }
      return { from, to, end: end || at === n - 1, skipped }
    }
  }
  return null
}

// The order isn't known (shuffle, an artist, a list Spotify won't share): the
// added songs are the ones remembered here, and the rest is cut as soon as a
// song comes back.
function byMemory(queue, added, base) {
  let from = 0
  for (const a of added) {
    const j = queue.findIndex((t, i) => i >= from && same(t, a))
    if (j >= 0) from = j + 1
  }
  const seen = base.slice(0, 1)
  for (let i = from; i < queue.length; i++) {
    if (seen.some((t) => same(t, queue[i]))) return { from, to: i, end: true }
    seen.push(queue[i])
  }
  return { from, to: queue.length, end: false }
}
