// Which words of a line matter most, for the styles that make them stand out.
import { letters } from './words.js'

export const bare = (w) => w.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')
// For looking a word up in a list: "Cœur," is coeur, and "he'll" is not hell.
export const plain = (w) => (/^\W*he['’]ll\b/i.test(w) ? 'he' : bare(w).replaceAll('œ', 'oe').replaceAll('ß', 'ss'))

const SMALL = new Set(('a an and are as at be but by de do el for from get got had has he her his i if im in is it its la las lo los me my no not o of on or our ' +
  'que se she so su than that the them then they this to tu un una up us was we were when will with y you your youre et le les des du mon ma je tu il en').split(' '))
export const isSmall = (w) => SMALL.has(bare(w))

// The word that matters most in a line: a long one, rather near the end.
export function keyWord(words) {
  let best = -1, score = 0
  words.forEach((w, k) => { const n = isSmall(w.text) ? 0 : bare(w.text).length + k * 0.3; if (n > score) { score = n; best = k } })
  return best
}

// Words that carry a feeling by themselves.
const LOUD = new Set(('love hate fire burn burning heart broken break fight scream shout loud louder never forever always alone crazy wild power kill dead die devil heaven hell ' +
  'money king queen star stars run fly jump bounce shake dance boom bang lightning thunder tears cry crying lost gone free alive high higher fall falling dream ' +
  'amor fuego corazon loco loca nunca siempre bailar baila grita vida muerte libre amour feu coeur jamais toujours danse folle fou liberte ' +
  'liebe herz feuer immer amore cuore fuoco sempre fogo coracao').split(' '))

// Sung to fill a gap. These never stand out, however long they are held.
const SOUNDS = 'ye+a*h* o+h* a+h* u+h* e+[hy]* a+y* he+y* ho+ wh?o+a*h* mm+ hm+ huh na+h* la+ da+ du+ do+h* ba+ ya+h* yo+ ouais hein oye gonna wanna gotta'
// Read letter by letter, keeping every place in every sound we could be at. One
// big pattern tries all the ways to cut a long "aaaa…" instead, for minutes.
const FIRST = SOUNDS.split(' ').map((sound) => {
  const steps = sound.match(/(\[\w+\]|\w)[+*?]?/g).map((p) => ({ has: p.replace(/\W/g, ''), more: /[+*]/.test(p.at(-1)), skip: /[*?]/.test(p.at(-1)) }))
  steps.forEach((s, k) => {
    let j = k + 1
    while (steps[j]?.skip) j++
    s.ends = j === steps.length
    s.next = steps.slice(s.more ? k : k + 1, j + 1)
  })
  return steps[0]
})
export function isFiller(word) {
  let at = FIRST, ends = false
  for (const c of word) {
    const here = at.filter((s) => s.has.includes(c))
    if (!here.length) return false
    ends = here.some((s) => s.ends)
    at = [...new Set(here.flatMap((s) => (s.ends ? [...s.next, ...FIRST] : s.next)))]
  }
  return ends
}

// Fewer hits are easier to look at, and each of them counts for more: this long
// (ms) between two of them, and longer before the same word hits again.
const REST = 5000, AGAIN = 30000
// Where nothing strong is sung for a while, the best word there may hit too.
const QUIET = 9000
// Words that say little by themselves, however they are sung.
const FLAT = new Set('how what who why where now here there all just like only some more too can could would will was one know say said cause way thing something dont cant wont aint didnt'.split(' '))
export const SHORT = /^\W*(?:i|you|he|she|we|they|it|that|there|what|who)['’](?:ll|ve|re|d|m|s)\W*$/i // I'll, you've

// These can carry a pause, the other small words can't.
const ONE = /^(?:me|you|us|it|her|him|toi|moi|ti|mi)$/
const say = (w) => 170 + 48 * Math.min(letters(w.text), 12) // about how long it takes to say (ms)
// About when each word of every line is sung. In a line that comes in as a whole
// (sung.js) that is a guess, good enough to tell what is close together.
export const moments = (song) => song.map((l, i) => {
  if (!l.whole) return l.words.map((w) => w.t)
  const quick = Math.min(0.85, (Math.max(300, (song[i + 1]?.time ?? Infinity) - l.time) * 0.8) / l.words.reduce((n, w) => n + say(w), 0))
  let t = l.time
  return l.words.map((w) => { const x = t; t += say(w) * quick; return x })
})
const part = (list, p) => [...list].sort((a, b) => a - b)[Math.floor(list.length * p)] ?? Infinity

// Which words are inside brackets: somebody sings those in the background.
export function asides(words) {
  let open = 0
  return words.map(({ text }) => {
    const inside = open > 0 || /[([]/.test(text)
    open = Math.max(0, open + (text.match(/[([]/g)?.length || 0) - (text.match(/[)\]]/g)?.length || 0))
    return inside
  })
}

// How strong each word of the song is, line by line:
//   0 ordinary   1 a strong word   2 the last one of a verse
// The whole song is looked at first. The ends of verses get their place, then the
// strongest words that are far enough from any other. A word is strong by what it
// says, by how it is sung, and by the silence right after it: a pause that is longer
// than usual in this song, however small. A verse ends where nobody sings for a
// while after the line. `lang` is the song's language: "die" and
// "hell" are everyday words in German. `pairs` are words that always hit
// (opposites.js); the others keep their distance from them.
export function strengths(song, lang = 'en', pairs = []) {
  const out = song.map((l) => Array(l.words.length).fill(0))
  const all = [] // every word: where it is, how strong, how long it can be seen
  const at = moments(song)
  const sung = song.map((_, i) => i).filter((i) => !song[i].rest)
  const pause = (n) => (n + 1 < sung.length ? at[sung[n + 1]][0] - at[sung[n]].at(-1) : Infinity)
  const usual = sung.slice(1).map((_, n) => pause(n)).filter((g) => g > 0).sort((a, b) => a - b)
  const long = Math.max(3200, (usual[usual.length >> 1] || 1500) * 2.2)
  // The silence after a word, and how long it has to be to stand out in this song:
  // inside a line about one in twelve does, at the end of one about one in three.
  const after = (n, k) => {
    const i = sung[n], next = at[i][k + 1] ?? at[sung[n + 1]]?.[0] ?? Infinity
    return next - at[i][k] - say(song[i].words[k])
  }
  const inLine = sung.flatMap((i, n) => (song[i].timed ? song[i].words.slice(1).map((_, k) => after(n, k)) : []))
  const breath = Math.max(250, part(inLine, 0.92)), stop = Math.max(500, part(sung.map((i, n) => after(n, song[i].words.length - 1)), 0.65))
  sung.forEach((i, n) => {
    const line = song[i], count = line.words.length
    const ends = pause(n) > long || !song[i + 1] || song[i + 1].rest
    const shouts = line.text !== line.text.toUpperCase()
    const aside = asides(line.words)
    line.words.forEach((w, k) => {
      const b = bare(w.text), last = k === count - 1
      if (!b || aside[k] || isFiller(b)) return
      const held = line.timed ? w.d / say(w) : 1 // how much longer than it takes to say
      const t = at[i][k], next = at[i][k + 1] ?? at[sung[n + 1]]?.[0] ?? Infinity
      const still = after(n, k), least = last ? stop : breath, waits = still >= least && (last || line.timed)
      const score = (waits ? (last ? 1.1 : 1.5) + Math.min(0.5, (still / least - 1) * 0.5) : 0) + (LOUD.has(plain(w.text)) && (lang === 'en' || !/^(die|hell)$/.test(b)) ? 2 : 0) + (held > 1.9 ? 1.2 : 0) + (held > 3 ? 0.6 : 0) +
        (shouts && b.length > 2 && w.text === w.text.toUpperCase() && w.text !== w.text.toLowerCase() ? 1.5 : 0) + (/!/.test(w.text) ? 0.8 : 0) +
        (b.length > 8 ? 0.8 : 0) + (last ? 0.7 : 0) - (isSmall(w.text) || SHORT.test(w.text) ? (waits && ONE.test(b) ? 0.8 : 3) : FLAT.has(b) ? 1 : 0) - (next - t < 320 ? 1 : 0)
      all.push({ i, k, b, t, score: last && ends ? 10 + (isSmall(w.text) ? 0 : 1) : score, end: last && ends })
    })
  })
  const hits = pairs.flatMap(({ a, b }) => [a, b]).map(({ i, k }) => { out[i][k] = 1; return { b: bare(song[i].words[k].text), t: at[i][k] } })
  all.sort((a, b) => b.score - a.score || a.t - b.t)
  for (const [least, rest] of [[1.6, REST], [0.6, QUIET]]) for (const w of all) {
    if (w.score < least || hits.some((h) => Math.abs(h.t - w.t) < (!w.end && h.b === w.b ? AGAIN : rest))) continue
    hits.push(w)
    out[w.i][w.k] = w.end ? 2 : 1
  }
  return out
}
