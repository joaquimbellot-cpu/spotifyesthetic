// Word times for lyrics that only say when each line starts, borrowed from what other
// people sent in for the same song. Their entry can begin a bit earlier or later, break
// its lines somewhere else, or be of a longer or shorter version. So only its rhythm is
// used, for the words that both have, and put where the line is sung here.
//
// If you change this, count NAME up in lyricsShelf.js as well.
import { plain } from './lyricsPick.js'
import { sings, sungWords } from './words.js'

const FAR = 8000 // ms: the same words this far apart are another time they are sung
const NEAR = 400 // lines that are off by about as much as those around them
const AROUND = 3 // how many lines before and after are "around"
const ENOUGH = 0.95 // of the words have their moment: no need to look any further
// Less steady than this: sung differently. (Measured on 200 songs: from here on 1 word in
// 10 is half a second off or more, below it 1 in 3, worse than working it out in sung.js.)
const STEADY = 0.6
const CARELESS = 180 // ms: when the same line sung again differs this much
const MOST = 4e6 // words × words to compare: far more than any song, but it would hold up the app

// All words of some lyrics in a row: { p, t, by, l, k }, word `k` of line `l`, which
// starts at `by`. `t` is null when only the line's own time is known.
export function inRow(lines) {
  const out = []
  lines.forEach((line, l) => {
    if (!sings(line.text)) return
    // (Of words written without a space between them, only the first has the time.)
    const ws = sungWords(line.text), at = line.bits?.length === ws.length ? line.bits : line.at && ws.map((w, k) => (ws[k - 1]?.tok === w.tok ? null : line.at[w.tok]))
    ws.forEach((w, k) => out.push({ p: plain(w.text), t: Number.isFinite(at?.[k]) ? line.time + at[k] : k ? null : line.time, by: line.time, l, k }))
  })
  return out
}

// Which word of `b` each word of `a` is, in the same order (-1: none). Words that match
// in a row count for more than ones here and there. `far`: the times say nothing.
function match(a, b, far) {
  const n = a.length, m = b.length, W = m + 1, score = new Int16Array((n + 1) * W)
  for (let i = 1; i <= n; i++) {
    const x = a[i - 1], before = a[i - 2]?.p
    for (let j = 1; j <= m; j++) {
      const y = b[j - 1], at = i * W + j, skip = Math.max(score[at - W], score[at - 1])
      score[at] = x.p === y.p && (far || Math.abs(x.by - y.by) < FAR) ? Math.max(skip, score[at - W - 1] + (j > 1 && before === b[j - 2].p ? 3 : 2)) : skip
    }
  }
  const to = new Int32Array(n).fill(-1)
  for (let i = n, j = m; i > 0 && j > 0;) {
    const s = score[i * W + j]
    if (s === score[(i - 1) * W + j]) i--
    else if (s === score[i * W + j - 1]) j--
    else to[--i] = --j
  }
  // One word by itself, between words that don't match, is a coincidence.
  const alone = (i) => a[i].k === 0 && a[i + 1]?.l !== a[i].l
  return to.map((j, i) => (j >= 0 && (alone(i) || (i > 0 && j > 0 && to[i - 1] === j - 1) || to[i + 1] === j + 1) ? j : -1))
}

const median = (list) => [...list].sort((x, y) => x - y)[list.length >> 1]

// When the words of `a` are sung, going by `b` (both from inRow): a time for each, null
// where `b` doesn't know, and how steady the two are: which part of the lines is off by
// about as much as the lines around it. The same recording is steady, a live one isn't.
export function borrow(a, b, far) {
  const to = match(a, b, far), off = new Map()
  a.forEach((w, i) => { const t = w.k === 0 && to[i] >= 0 ? b[to[i]].t : null; if (t !== null) off.set(w.l, w.by - t) })
  const lines = [...new Set(a.map((w) => w.l))], shift = new Map()
  let steady = 0
  lines.forEach((l, n) => {
    const own = off.get(l), near = lines.slice(Math.max(0, n - AROUND), n + AROUND + 1).filter((x) => off.has(x)).map((x) => off.get(x))
    if (!near.length) return
    const mid = median(near), ok = own !== undefined && Math.abs(own - mid) < NEAR
    if (ok) steady++
    // Both the line's start and that of the lines around it say where it is. When they
    // don't agree, something was cut out or put in between, and only its own counts.
    if (own !== undefined) shift.set(l, ok ? (own + mid) / 2 : own)
    else if (near.filter((x) => Math.abs(x - mid) < NEAR).length > Math.max(1, near.length / 2)) shift.set(l, mid)
  })
  return {
    times: a.map((w, i) => { const t = to[i] >= 0 ? b[to[i]].t : null; return t === null || !shift.has(w.l) ? null : t + shift.get(w.l) }),
    steady: off.size ? steady / off.size : 0,
  }
}

// How carefully word times were made: a line that is sung again has about the same
// rhythm, so how much does it differ (ms, for half of the words)? null when too little is
// sung twice. Where two people's word times differ, a third one's agree with the more even
// ones twice as often.
export function uneven(row) {
  const first = new Map(), off = []
  for (let i = 0, j; i < row.length; i = j) {
    for (j = i; j < row.length && row[j].l === row[i].l; j++);
    const ws = row.slice(i, j)
    if (ws.length < 4 || ws.some((w) => w.t === null)) continue
    const key = ws.map((w) => w.p).join(' '), times = ws.map((w) => w.t - ws[0].t), was = first.get(key)
    if (was) times.forEach((t, k) => k && off.push(Math.abs(t - was[k])))
    else first.set(key, times)
  }
  return off.length > 12 ? median(off) : null
}
export const careless = (lines) => uneven(inRow(lines)) > CARELESS

// `lines` with the moments of their words filled in as far as the others know them, the
// best of those first. `others`: [{ lines, far }], `far` for one of another length.
// A generator, so that the screen can move on in between (as in lyrics.js).
export function* lend(lines, others) {
  const a = inRow(lines), own = a.map((w) => (w.k || lines[w.l].at || lines[w.l].bits ? w.t : null)), odd = uneven(a)
  let have = own
  const known = () => have.filter((t) => t !== null).length
  const wanted = a.filter((w) => w.k).length
  if (!wanted) return lines
  const offers = []
  for (const { lines: theirs, far } of others) {
    const b = inRow(theirs)
    if (a.length * b.length > MOST) continue
    const { times, steady } = borrow(a, b, far)
    const more = times.filter((t, i) => t !== null && a[i].k).length / wanted
    if (steady >= STEADY) offers.push({ times, more, steady, odd: uneven(b), rank: more * steady - (far ? 0.15 : 0) })
    yield
  }
  offers.sort((x, y) => y.rank - x.rank)
  // Careless ones make way for much better ones of nearly the same recording, and only
  // fill what those don't know.
  const better = odd > CARELESS && offers.filter((x) => x.more > 0.8 && x.steady > 0.75 && x.odd !== null && x.odd < odd * 0.6).sort((x, y) => x.odd - y.odd)[0]
  if (better) { have = a.map(() => null); offers.unshift(better, { times: own }) }
  for (const { times } of offers) {
    if (known() >= a.length * ENOUGH) break
    fill(lines, a, have, times)
  }
  const out = lines.map((l) => ({ ...l }))
  a.forEach((w, i) => { if (have[i] !== null) (out[w.l].bits ||= [])[w.k] = have[i] - w.by })
  a.forEach((w) => { const { bits } = out[w.l]; if (bits) { delete out[w.l].at; bits[w.k] ??= null } })
  return out
}

// Whole lines at a time: the words of one line come from the one that knows most of them,
// and the next one only fills what is between them. Not what comes after the next line (or
// pause) has begun: those words would never be seen. (sung.js can move one a bit forward.)
function fill(lines, a, have, times) {
  for (let i = 0, j; i < a.length; i = j) {
    for (j = i; j < a.length && a[j].l === a[i].l; j++);
    const by = a[i].by, next = lines[a[i].l + 1]?.time ?? Infinity
    for (let k = i; k < j; k++) {
      const t = times[k]
      if (have[k] !== null || t === null || t < by - 300 || t > next + 100) continue
      let low = -Infinity, high = Infinity
      for (let x = i; x < j; x++) if (have[x] !== null) { if (x < k) low = Math.max(low, have[x]); else high = Math.min(high, have[x]) }
      if (t > low && t < high) have[k] = Math.max(by, t)
    }
  }
}
