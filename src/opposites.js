// Finds the places where a singer sets two opposite words against each other,
// for Tunnel: "it felt so wrong and then so right", "you're hot, then you're cold".
import { PAIRS } from './opposites.words.js'
import { FILLER, SHORT, asides, isSmall, moments, plain } from './strong.js'

const set = (s) => new Set(s.split(' '))
// Words that join two opposites, and little ones that can stand between them.
const JOINS = set('and an n or nor but then to into than not no while when y o e u ni pero sino et ou mais puis ni und oder aber dann doch ma poi o mas nem depois')
const LITTLE = set('so too then just more very was were be been being im youre hes shes its were theyre your his her their tan muy eres soy es si trop tres plus es suis est so zu bist bin ist cosi troppo sei sono tao muito sou')
// A phrase that starts with one of these says little by itself ("the …, the …").
const PLAIN = set('the a an my your his her our their this that in of el la los las un una mi tu su de le les des une mon ma mes ton ta tes du os as um uma meu minha seu sua do da il lo gli i uno mio tuo di der die das den dem ein eine mein dein')
const NOT = set('not never no dont cant wont aint isnt wasnt didnt doesnt couldnt wouldnt shouldnt without nunca ni sin jamais pas sans nao sem non mai senza nicht nie kein keine ohne')
// "right now" and "right here" are not the opposite of wrong or left, and so on.
// [the words before it that rule it out, the words after it that do]
const SKIP = {
  en: {
    all: ['at', ''], right: ['all', 'now here there away back by next beside through behind before after on in where at'], left: ['whats', ''],
    last: ['at', 'night year summer week weekend time'], back: ['come get go right take bring came turn', ''],
    kind: ['what some any', 'of'], better: ['', 'be not get go believe run watch know'], good: ['', 'morning night evening luck'], bad: ['too', ''],
    hard: ['', 'to'], low: ['', 'key'], high: ['', 'school five'], close: ['', 'to your my the'], long: ['so as no how', 'as'],
    going: ['', 'to'], goin: ['', 'to'], come: ['', 'on'], hell: ['the as', 'yeah no'],
    fall: ['', 'in'], falling: ['', 'in'], fallin: ['', 'in'], fell: ['', 'in'], new: ['', 'york orleans'],
    far: ['so', ''], stand: ['cant', ''], lie: ['', 'down awake here'], lying: ['', 'down here next'], lyin: ['', 'down here next'],
    here: ['', 'we'], over: ['', 'and'], start: ['', 'up'], end: ['', 'up'], find: ['', 'out'], trust: ['', 'me'], light: ['', 'up'], shut: ['', 'up'], single: ['every', ''],
  },
}

// How a word is looked up: "l'amour" is amour, but "I'll" is not ill, and where the
// accent makes it another word it counts: "né" is not "ne", "sì" is not "si".
const ARTICLE = /^\W*(?:[ldjcmtsn]|qu|dell|all|dall|nell|sull|un)['’](?=\p{L})/iu
function entry(text, lang) {
  if (lang === 'en' && SHORT.test(text)) return ''
  const t = lang === 'fr' || lang === 'it' ? text.replace(ARTICLE, '') : text, p = plain(t)
  return p.length < 3 && /\p{M}/u.test(t.normalize('NFD')) ? t.toLowerCase().normalize('NFC').replace(/[^\p{L}]/gu, '') : p
}

const tables = {}
// For every word, the words it can stand against, and which list they are from.
function table(lang) {
  if (tables[lang]) return tables[lang]
  const map = (tables[lang] = new Map())
  const forms = (side) => side.split(' ').flatMap((w) => { const [stem, ...ends] = w.split('-'); return (ends.length ? ends : ['']).map((e) => entry(stem + e, lang)) })
  for (const [n, list] of (PAIRS[lang] || []).entries()) for (const pair of list.trim().split(/\|\s*/)) {
    const [a, b] = pair.split(':').map(forms)
    for (const x of a) for (const y of b) for (const [p, q] of [[x, y], [y, x]]) {
      if (!map.has(p)) map.set(p, new Map())
      if (!map.get(p).has(q)) map.get(p).set(q, n + 1)
    }
  }
  return map
}

// How much speaks for the words at `m` and `n` being set against each other, and
// not just being sung in the same breath.
function proof(all, m, n) {
  const a = all[m], b = all[n], between = all.slice(m + 1, n), lines = b.line - a.line
  let p = lines ? 1 - lines : 1, same = 0
  // "wrong and then so right", "day and night"
  if (between.length <= 6 && between.every((w) => isSmall(w.text) || JOINS.has(w.b) || LITTLE.has(w.b))) p += between.some((w) => JOINS.has(w.b)) || (!between.length && /,$/.test(a.text)) ? 2 : 1
  // the same words around both: "so wrong, so right", "good times, bad times"
  const x = all[m - 1], y = all[n - 1], u = all[m + 1], v = all[n + 1]
  if (x && n - 1 > m && x.b && x.b === y.b && x.line === a.line && y.line === b.line) same += n - 2 > m && all[m - 2]?.b === all[n - 2].b ? 3 : PLAIN.has(x.b) ? 1 : 2
  if (u && v && u !== b && u.b === v.b && u.line === a.line && v.line === b.line) same += isSmall(u.text) ? 1 : 2
  // both at the start or at the end of their lines
  if (lines && ((a.last && b.last) || (!a.k && !b.k))) p += 1
  if (between.length > 8 && !same) p -= 1
  return p + same
}

// Two words that are opposites only because the song says so:
//   "I'm broke but I'm happy"     the same words around a "but"
//   "not broken, just bent"
//   "it's love, not war"          but not "oh baby, not tonight"
const BUT = { en: 'but', es: 'pero', fr: 'mais', pt: 'mas', it: 'ma', de: 'aber' }
const JUST = set('but just only its sino solo sondern nur mais juste')
const SMALLER = set('a an the un una une ein eine um uma so just really')
const EMPTY = /^(?:(?:no|any)thing?|ok|okay|sure|right|maybe|please|sorry|babe|baby|girl|boy|honey|darling)$/ // "nothing but" means only
const IS = set('is was are were be been am im its youre hes shes were theyre thats this es soy eres son somos era est suis sommes sont cest etait e sou sao sei sono siamo ist bin bist sind war')
const WHEN = set('now tonight today anymore again yet here there like this that')
function said(all, lang) {
  const out = [], big = (w) => w && !isSmall(w.text) && !NOT.has(w.b) && !JUST.has(w.b) && !EMPTY.test(w.b) && !FILLER.test(w.b) && w.b.length > 2
  const ends = (w) => w.last || /[,.;!?)]$/.test(w.text)
  const skip = (n) => (all[n] && SMALLER.has(all[n].b) ? n + 1 : n)
  all.forEach((w, n) => {
    const to = (m, k) => { const a = all[m], b = all[k]; if (m >= 0 && big(a) && big(b) && a.b !== b.b && a.line === b.line && ends(b)) out.push({ a, b, m, n: k, level: 1, p: 3 }) }
    if (w.b === BUT[lang] && n > 1 && all[n + 1] && !w.last) {
      const more = SMALLER.has(all[n - 2].b)
      for (const len of [1, 2]) { // "I'm … but I'm …", "I am … but I am …"
        const k = skip(n + 1 + len), from = n - 1 - more - len
        if (more === (k > n + 1 + len) && all.slice(n + 1, n + 1 + len).every((x, j) => all[from + j]?.b === x.b)) to(n - 1, k)
      }
    }
    if (w.b === 'not' || w.b === 'aint' || w.b === 'isnt') {
      const m = skip(n + 1), j = m + 1
      if (all[j] && JUST.has(all[j].b)) to(m, skip(j + 1))
      const is = all[n - 2] && all[n - (SMALLER.has(all[n - 2].b) ? 3 : 2)]
      if (n && /,$/.test(all[n - 1].text) && is && IS.has(is.b) && !WHEN.has(all[m]?.b)) to(n - 1, m)
    }
  })
  return out
}

const FAR = 9000 // no longer than this (ms) between the two,
const AGAIN = 7000 // this long before the same two pop again,
const NEXT = 400 // and a moment to breathe before two others

function candidates(song, lang = 'en') {
  let line = -1
  const at = moments(song)
  const all = song.flatMap((l, i) => {
    if (!l.rest) line++
    // What somebody sings in the background doesn't count, unless it's the whole line.
    const behind = asides(l.words), heard = l.words.map((w, k) => ({ i, k, line, t: at[i][k], text: w.text, b: plain(w.text), look: entry(w.text, lang) })).filter((w) => !behind[w.k] || behind.every(Boolean))
    if (heard.length) heard.at(-1).last = true
    return heard
  })
  const map = table(lang), found = []
  const skip = Object.fromEntries(Object.entries(SKIP[lang] || {}).map(([w, x]) => [w, x.map(set)]))
  const out = all.map((w, n) => { const s = Object.hasOwn(skip, w.b) && skip[w.b]; return s && ((w.k && s[0].has(all[n - 1]?.b)) || (!w.last && s[1].has(all[n + 1]?.b))) })
  all.forEach((b, n) => {
    const against = !out[n] && map.get(b.look)
    for (let m = n - 1; against && m >= 0 && b.t - all[m].t < FAR && b.line - all[m].line < 3; m--) {
      const level = !out[m] && against.get(all[m].look)
      if (level) found.push({ a: all[m], b, m, n, level, p: proof(all, m, n) })
    }
  })
  return [...found, ...said(all, lang)]
}
const enough = ({ a, b, level, p }) => p >= (level === 1 ? 1 : level === 2 ? (a.line === b.line ? 1 : 2) : 3)

// [{ a: { i, k }, b: { i, k } }]: line i, word k. Never two that cross each other.
export function opposites(song, lang = 'en') {
  const found = candidates(song, lang).filter(enough)
  // Two words in one line belong together before two in different ones.
  found.sort((x, y) => (x.b.line - x.a.line) - (y.b.line - y.a.line) || (y.p - y.level) - (x.p - x.level) || (x.n - x.m) - (y.n - y.m) || x.n - y.n)
  const out = []
  for (const x of found) if (!out.some((y) => x.a.t < y.b.t + NEXT && y.a.t < x.b.t + NEXT)) out.push(x)
  out.sort((x, y) => x.n - y.n)
  const seen = new Map()
  return out.filter(({ a, b }) => {
    const both = [a.b, b.b].sort().join(' '), ok = !(a.t - seen.get(both) < AGAIN)
    if (ok) seen.set(both, b.t)
    return ok
  })
}
