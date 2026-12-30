// Which of the timings people sent in for one song to trust. Each is a list of
// lines with their times; the first one is the song's own.
//
// Nobody can hear the song here, so they judge each other: if others agree on
// something else than the first one, they are most likely right. (On 200 songs that
// was so for 1 in 10, by up to 0.9 s.)
//
// If you change which one is picked, count NAME up in lyricsShelf.js as well.
const AGREE = 150 // ms
const LOOSE = 300 // half of the lines may differ this much and it still counts as the same
const COPY = 60 // closer than this: copied from each other, so it counts once
const BROKEN = 1000 // word times this far from the same entry's line times
const OTHER = 1500 // off by more than this: another recording (the most a good one was off is 0.99 s)

// A text without its accents, spaces and marks, to compare it with another one.
// The same words come by dozens of times for one song, so it is remembered for as
// long as that takes.
const seen = new Map()
export function plain(s) {
  let p = seen.get(s)
  if (p === undefined) seen.set(s, p = /^[\0-\x7f]*$/.test(s) ? s.toLowerCase().replace(/[^a-z0-9]+/g, '') : s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, ''))
  return p
}
export const forget = () => seen.clear()

const median = (a) => a.sort((x, y) => x - y)[a.length >> 1]

// When every line starts, by how it begins and how many times that came before.
function starts(lines) {
  const times = new Map(), often = new Map()
  for (const l of lines) {
    const k = plain(l.text).slice(0, 14)
    if (k.length < 2) continue
    const n = often.get(k) || 0
    often.set(k, n + 1)
    times.set(`${k}#${n}`, { k, time: l.time + (l.at?.[0] || 0) })
  }
  return { times, often }
}

// How much later (ms) the lines of `a` come than those of `b`, and how much that
// varies: for half of them no more than `spread`, for most no more than `most`.
// null when they have too little in common to tell.
function compare(a, b) {
  const d = []
  for (const [id, { k, time }] of a.times) if (a.often.get(k) === b.often.get(k)) d.push(time - b.times.get(id).time)
  if (d.length < 5) return null
  const off = median(d)
  const from = d.map((x) => Math.abs(x - off)).sort((x, y) => x - y)
  return { off, spread: from[from.length >> 1], most: from[Math.floor(from.length * 0.8)] }
}

// How much of the words of `a` are in `b` as well (0 to 1). A translation, the
// lyrics in other letters (as well) or only half of them are no use, however well
// timed.
const bag = (lines) => { const m = new Map(); for (const l of lines) for (const w of l.text.split(/\s+/).map(plain)) if (w) m.set(w, (m.get(w) || 0) + 1); return m }
const shared = (a, b) => { let n = 0, all = 0; for (const [w, k] of a) { all += k; n += Math.min(k, b.get(w) || 0) } return all ? n / all : 1 }

// `f` for the same list (or lists) only once.
const once = (f) => { const m = new Map(); return (a) => { if (!m.has(a)) m.set(a, f(a)); return m.get(a) } }

// People copy each other's lyrics, so the same list can be in `all` more than once.
export function choose(all) {
  const start = once(starts), against = once((a) => once((b) => compare(start(a), start(b)))), diff = (a, b) => against(a)(b)
  // Now and then a word file is plain wrong: then its own line times say so, and
  // nobody else's agree with it either.
  const good = [...new Set(all.filter((l, i) => {
    const next = all[i + 1]
    if (!l.some((x) => x.at) || !next || next.some((x) => x.at)) return true
    const d = diff(l, next)
    if (!d || (Math.abs(d.off) < BROKEN && d.spread < BROKEN)) return true
    return all.some((m, j) => { const e = j !== i + 1 && !m.some((x) => x.at) && diff(l, m); return e && Math.abs(e.off) <= AGREE && e.spread <= LOOSE })
  }))]
  // All against the first; null when it isn't the same words.
  const bags = good.map(bag), from = good.map((l, i) => (!i ? { off: 0, spread: 0 } : shared(bags[0], bags[i]) < 0.7 || shared(bags[i], bags[0]) < 0.5 ? null : diff(l, good[0])))
  const voters = []
  good.forEach((_, i) => {
    if (from[i] && Math.abs(from[i].off) <= OTHER && from[i].spread < BROKEN && !voters.some((j) => { const d = diff(good[i], good[j]); return d && Math.abs(d.off) < COPY && d.spread < COPY })) voters.push(i)
  })
  const near = (a, b) => a === b || (Math.abs(from[a].off - from[b].off) <= AGREE && (diff(good[a], good[b])?.most ?? Infinity) < BROKEN)
  const votes = voters.map((i) => voters.filter((j) => near(i, j)).length), most = Math.max(...votes)
  let best = 0
  if (most > 1 && votes[0] < most) {
    const far = (i) => voters.reduce((n, j) => n + Math.min(1500, Math.abs(from[i].off - from[j].off)), 0)
    best = voters.filter((_, n) => votes[n] === most).sort((a, b) => far(a) - far(b))[0]
  }
  if (good[best].some((x) => x.at)) return good[best]
  // The moment of every word, from an entry whose lines come at the same time.
  const words = good.map((l, i) => ({ l, d: from[i] && l.some((x) => x.at) && diff(l, good[best]) }))
    .filter((x) => x.d && Math.abs(x.d.off) <= AGREE && x.d.spread <= LOOSE).sort((a, b) => Math.abs(a.d.off) - Math.abs(b.d.off))[0]
  return words ? words.l : good[best]
}
