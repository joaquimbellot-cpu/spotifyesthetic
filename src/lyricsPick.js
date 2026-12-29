// Which of the timings people sent in for one song to trust. Each is a list of
// lines with their times; the first one is the song's own.
//
// Nobody can hear the song here, so they judge each other: if others agree on
// something else than the first one, they are most likely right. (On 200 songs that
// was so for 1 in 10, by up to 0.9 s.)
const AGREE = 150 // ms
const COPY = 60 // closer than this: copied from each other, so it counts once
const BROKEN = 1000 // word times this far from the same entry's line times

const plain = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')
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
// varies. null when they have too little in common to tell.
function compare(a, b) {
  const d = []
  for (const [id, { k, time }] of a.times) if (a.often.get(k) === b.often.get(k)) d.push(time - b.times.get(id).time)
  if (d.length < 5) return null
  const off = median(d)
  return { off, spread: median(d.map((x) => Math.abs(x - off))) }
}

export function choose(all) {
  const own = all.map(starts)
  // Now and then a word file is plain wrong: not when its own line times say so.
  const good = all.filter((l, i) => {
    const next = all[i + 1]
    if (!l.some((x) => x.at) || !next || next.some((x) => x.at)) return true
    const d = compare(own[i], own[i + 1])
    return !d || (Math.abs(d.off) < BROKEN && d.spread < BROKEN)
  })
  const key = good.map((l) => own[all.indexOf(l)])
  const from = key.map((k, i) => (i ? compare(k, key[0]) : { off: 0, spread: 0 })) // all against the first
  const voters = []
  good.forEach((_, i) => {
    if (from[i] && !voters.some((j) => { const d = compare(key[i], key[j]); return d && Math.abs(d.off) < COPY && d.spread < COPY })) voters.push(i)
  })
  const near = (a, b) => Math.abs(from[a].off - from[b].off) <= AGREE
  const votes = voters.map((i) => voters.filter((j) => near(i, j)).length), most = Math.max(...votes)
  let best = 0
  if (most > 1 && votes[0] < most) {
    const far = (i) => voters.reduce((n, j) => n + Math.min(1500, Math.abs(from[i].off - from[j].off)), 0)
    best = voters.filter((_, n) => votes[n] === most).sort((a, b) => far(a) - far(b))[0]
  }
  if (good[best].some((x) => x.at)) return good[best]
  // The moment of every word, from an entry whose lines come at the same time.
  const words = good.map((l, i) => ({ l, d: l.some((x) => x.at) && compare(key[i], key[best]) }))
    .filter((x) => x.d && Math.abs(x.d.off) <= AGREE && x.d.spread <= 2 * AGREE).sort((a, b) => Math.abs(a.d.off) - Math.abs(b.d.off))[0]
  return words ? words.l : good[best]
}
