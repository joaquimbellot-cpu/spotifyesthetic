// Cuts a line of lyrics into the words that are sung one after another.

const SINGS = /[\p{L}\p{N}]/u
// Writing without spaces between the words.
export const PACKED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u
// Small endings belong to the word before them (君を, not 君 を; 思い出, not
// 思 い 出), and no word starts with a half-size letter.
const ENDING = /^(?:[\p{sc=Hiragana}了着的吗呢吧]|から|まで|より|だけ|など|たい|ない|です|ます|って|では|には|とは|とも|ても|でも|なら|ので|のに|よう|てる|てた|った)$/u
const HALF = /^[ぁぃぅぇぉっゃゅょゎんァィゥェォッャュョヮンー]/u
const TAIL = /^\p{sc=Hiragana}{2}$/u
const belongs = (word, bit) => HALF.test(bit) || (word.length + bit.length <= 7 && (ENDING.test(bit) || (TAIL.test(bit) && /\p{sc=Han}$/u.test(word))))
const OPENS = /^[\p{Ps}\p{Pi}¿¡]+$/u
const WIDE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\u3000-\u303f\uff01-\uff60]/u
const RTL = /^[^\p{L}]*[\p{sc=Hebrew}\p{sc=Arabic}\p{sc=Syriac}\p{sc=Thaana}]/u

export const sings = (text) => SINGS.test(text)
// Written from right to left?
export const isRtl = (text) => RTL.test(text)
// How many letters wide a text is: a Chinese or Japanese one counts for two.
export const letters = (text) => { let n = 0; for (const c of text) n += WIDE.test(c) ? 2 : 1; return n }

// How much there is to sing in a word, about: { syl, len, wide } its syllables and
// letters, and apart from those the Chinese, Japanese and Korean ones (`wide`), of
// which each is about a syllable by itself (a kana is a shorter one).
const VOWELS = /[aeiouyàâäáãåæèéêëìíîïòóôöõøœùúûüýÿаеёиоуыэюяіїαεηιουω]+/g
const KANA = /[\p{sc=Hiragana}\p{sc=Katakana}]/gu, SIGN = /[\p{sc=Han}\p{sc=Hangul}]/gu
const count = (s, re) => s.match(re)?.length || 0
export function syllables(text) {
  const s = text.normalize('NFC').toLowerCase(), wide = count(s, SIGN) + count(s, KANA) * 0.6
  const rest = s.replace(SIGN, '').replace(KANA, '').replace(/[^\p{L}\p{N}]/gu, '')
  // (the e at the end of "time" and "times" is silent)
  return { syl: rest ? Math.max(1, count(rest.replace(/([^aeiouy])e(s|d)?$/, '$1'), VOWELS)) : 0, len: rest.length, wide }
}

// Word times nobody can sing: under a tenth of a second for each word, with time to
// spare before the next line (`room`, ms from the start of this one). In some people's
// files a whole line rattles by like that. Another file of the same song, or working the
// words out (sung.js), was closer for 9 in 10 of those lines.
export function rushed(times, room) {
  const n = times.length - 1, took = times[n] - times[0]
  return n > 2 && took > 0 && took < n * 100 && room > took * 1.8
}

let cutter
function cut(token) {
  if (!PACKED.test(token) || typeof Intl === 'undefined' || !Intl.Segmenter) return [token]
  cutter ||= new Intl.Segmenter('ja', { granularity: 'word' })
  const out = []
  for (const { segment: s } of cutter.segment(token)) {
    if (out.length && PACKED.test(out.at(-1)) && belongs(out.at(-1), s)) out[out.length - 1] += s
    else out.push(s)
  }
  return out
}

// [{ text, tok, glue }]: `tok` which part of the line (split at the spaces) the
// word comes from, `glue` no space before it. Marks that stand alone, like the
// "!" in "je t'aime !", nobody sings: they stay with the word next to them.
export function sungWords(text) {
  const out = []
  let open = ''
  text.split(/\s+/).filter(Boolean).forEach((token, tok) => {
    cut(token).forEach((bit, j, all) => {
      const alone = all.length === 1
      if (sings(bit)) { out.push({ text: open + bit, tok, glue: j > 0 && out.at(-1)?.tok === tok }); open = '' }
      else if (out.length && !OPENS.test(bit)) out.at(-1).text += (j ? '' : '\u00a0') + bit
      else open += bit + (alone ? '\u00a0' : '')
    })
  })
  if (open && out.length) out.at(-1).text += `\u00a0${open.trim()}`
  return out
}
