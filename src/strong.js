// Which words of a line matter most, for the styles that make them stand out.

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

// How strong each word of the song is, line by line:
//   0 ordinary   1 stands out   2 the last one of its line   3 the last one of a verse
// A verse ends where nobody sings for a while after the line. `lang` is the
// song's language: "die" and "hell" are everyday words in German.
export function strengths(song, lang = 'en') {
  const sung = song.filter((l) => !l.rest)
  const gaps = sung.slice(1).map((l, i) => l.words[0].t - sung[i].words.at(-1).t).filter((g) => g > 0).sort((a, b) => a - b)
  const usual = gaps[gaps.length >> 1] || 1500
  return song.map((line, i) => {
    const n = line.words.length
    if (!n) return []
    const out = Array(n).fill(0)
    const next = song[i + 1]
    out[n - 1] = !next || next.rest || next.words[0].t - line.words[n - 1].t > Math.max(3200, usual * 2.2) ? 3 : 2
    const shouts = line.text !== line.text.toUpperCase()
    const long = (w) => w.d / (170 + 48 * Math.min(w.text.length, 12)) // held longer than it takes to say
    const score = line.words.map((w) => {
      const b = bare(w.text)
      return (LOUD.has(plain(w.text)) && (lang === 'en' || !/^(die|hell)$/.test(b)) ? 2 : 0) + (line.timed && long(w) > 1.9 ? 1.5 : 0) + (shouts && b.length > 2 && w.text === w.text.toUpperCase() && w.text !== w.text.toLowerCase() ? 2 : 0) +
        (/!/.test(w.text) ? 1.5 : 0) + (b.length > 8 ? 1.2 : 0) - (isSmall(w.text) ? 1.5 : 0)
    })
    // The strongest first, and never two close together: then none would stand out.
    for (const k of score.map((_, k) => k).filter((k) => score[k] >= 1.2 && k < n - 2).sort((a, b) => score[b] - score[a]))
      if (!out.slice(Math.max(0, k - 3), k + 4).some((x) => x === 1)) out[k] = 1
    return out
  })
}
