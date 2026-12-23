import { Fragment } from 'react'
import { isRtl } from '../words.js'

const LETTER = /\p{L}/u

// Draws the words of a line one after another. In plain text the browser puts
// an English phrase in a Hebrew or Arabic line (or the other way round) in the
// right order by itself, but not when every word is a box of its own: such a
// phrase gets a span with its own direction.
//   words  [{ text }]      draw(word, k)  one word, with a key
//   gap(k) what comes between word k and the next one, if anything
//   rtl    the direction of the whole line, when these are only a part of it
export function inOrder(words, draw, gap, rtl) {
  const put = (k) => (gap ? <Fragment key={k}>{draw(words[k], k)}{gap(k)}</Fragment> : draw(words[k], k))
  if (!rtl && !words.some((w) => isRtl(w.text))) return words.map((_, k) => put(k))
  const own = words.map((w) => (LETTER.test(w.text) ? isRtl(w.text) : null))
  const base = rtl ?? own.find((x) => x !== null)
  // A bare number goes with the words around it when those agree.
  const way = own.map((x, k) => x ?? (() => { const a = own.slice(0, k).findLast((y) => y !== null), b = own.slice(k).find((y) => y !== null); return a === b ? a : base })())
  const out = []
  for (let a = 0, b; a < words.length; a = b) {
    for (b = a + 1; b < words.length && way[b] === way[a]; b++);
    const ks = Array.from({ length: b - a }, (_, j) => a + j)
    if (way[a] === base) out.push(...ks.map(put))
    else {
      const last = ks.pop()
      out.push(<span key={`r${a}`} dir={way[a] ? 'rtl' : 'ltr'}>{ks.map(put)}{draw(words[last], last)}</span>)
      if (gap) out.push(<Fragment key={`g${a}`}>{gap(last)}</Fragment>)
    }
  }
  return out
}
