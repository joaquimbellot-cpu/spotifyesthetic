// Draws the lyrics, and nothing else, in one of the styles of lyricStyles.js.
// It fills whatever box it is put in: all sizes are in container units, so the
// little previews in the settings are the real thing, only small.
//
// Every word is a span that gets the class "on" when it is sung; the style's
// CSS animation does the rest, with opacity and transform only.
import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { splitLines, useSung } from '../sung.js'
import { letters } from '../words.js'
import { effectsFor, languageOf } from '../effects.js'
import { opposites } from '../opposites.js'
import { isSmall, keyWord, strengths } from '../strong.js'
import { EdgeLight } from './EdgeLight.jsx'
import { inOrder } from './inOrder.jsx'
import '../lyric-stage.css'

// The same number every time for the same word, so nothing jumps when a line is drawn again.
const rnd = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x) }
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const W = memo(function W({ text, on, cls = '', style }) {
  return <span className={`wd${on ? ' on' : ''}${cls ? ` ${cls}` : ''}`} style={style}>{text}</span>
})

// Between two words, unless they are written together (Japanese, for example).
const gaps = (words) => (j) => (words[j + 1] && !words[j + 1].glue ? ' ' : '')
const dir = (line) => (line.rtl ? 'rtl' : undefined)

// Changes when the size, font or letters do, so everything measures itself again.
const Look = createContext('')

// Makes the text smaller until it fits its box (an unusually long word or
// line), again when the box or the fonts change. offsetWidth and offsetHeight
// ignore animations, so it can measure at any moment.
function useFit(ref, dep) {
  const look = useContext(Look)
  useLayoutEffect(() => {
    const el = ref.current
    const box = el?.parentElement
    if (!el || !box) return
    const run = () => {
      let f = 1
      el.style.setProperty('--fit', 1)
      const wide = () => { for (const w of el.querySelectorAll('.wd')) if (w.offsetWidth > el.clientWidth + 1) return true; return false }
      for (let n = 0; n < 24 && (el.offsetHeight > box.clientHeight + 1 || wide()); n++) el.style.setProperty('--fit', (f *= 0.92).toFixed(3))
    }
    run()
    return onResize(box, run)
  }, [dep, look])
}
function onResize(box, run) {
  // The observer also reports once as it starts, and there is nothing new to measure then.
  let width = box.clientWidth, height = box.clientHeight
  const ro = new ResizeObserver(() => {
    if (box.clientWidth === width && box.clientHeight === height) return
    width = box.clientWidth
    height = box.clientHeight
    run()
  })
  ro.observe(box)
  document.fonts?.addEventListener('loadingdone', run)
  return () => { ro.disconnect(); document.fonts?.removeEventListener('loadingdone', run) }
}

// The current line, and the one before it on its way out. That one is taken away
// once it has gone: a window that was minimised starts its way out all over again.
const GONE = 500 // the longest way out takes .45s
function Lines({ s, song, Line, ...rest }) {
  const [left, setLeft] = useState(-1) // the current line when the one before had gone
  useEffect(() => {
    const id = setTimeout(setLeft, GONE, s.i)
    return () => clearTimeout(id)
  }, [s.i])
  const show = [left === s.i ? -1 : s.prev, s.i].filter((i) => i >= 0 && !song[i].rest)
  return show.map((i) => <Line key={i} line={song[i]} i={i} k={i === s.i ? s.k : s.prevK} out={i !== s.i} {...rest} />)
}

// ---- Edit: small words small, the word that matters big and in italics ----
const EditLine = memo(function EditLine({ line, i, k, out }) {
  const ref = useRef(null)
  useFit(ref, line)
  const key = useMemo(() => keyWord(line.words), [line])
  const n = letters(line.text)
  return (
    <div className="frame">
      <p ref={ref} dir={dir(line)} className={`line a${i % 3}${out ? ' out' : ''}`} style={{ '--fs': n <= 10 ? 11 : n <= 22 ? 9 : n <= 40 ? 7.4 : 6 }}>
        {inOrder(line.words, (w, j) => <W key={j} text={w.text} on={j < k} cls={(j === key ? 'k' : isSmall(w.text) && line.words.length > 2 ? 's' : '') + (w.glue ? ' g' : '')} />)}
      </p>
    </div>
  )
})

// ---- Poster: rows of words, each stretched to the full width ----
function rowsFor(words, rows) {
  const total = words.reduce((n, w) => n + letters(w.text) + 1, 0)
  const out = [[]]
  let sum = 0
  words.forEach((w, j) => {
    const left = words.length - j
    if (out.at(-1).length && out.length < rows && (sum + letters(w.text) / 2 > (total / rows) * out.length || left <= rows - out.length)) out.push([])
    out.at(-1).push(j)
    sum += letters(w.text) + 1
  })
  return out
}
const PosterLine = memo(function PosterLine({ line, k, out }) {
  const look = useContext(Look)
  const ref = useRef(null)
  const key = useMemo(() => keyWord(line.words), [line])
  // The number of rows that fills the screen best.
  const rows = useMemo(() => {
    let best = null, off = Infinity
    for (let r = 1; r <= Math.min(5, line.words.length); r++) {
      const rs = rowsFor(line.words, r)
      const h = rs.reduce((n, row) => n + Math.min(0.7, 1.6 / (row.reduce((m, j) => m + letters(line.words[j].text), 0) * 0.46 + row.length * 0.2)), 0)
      const d = Math.abs(h - 0.86)
      if (d < off) { off = d; best = rs }
    }
    return best
  }, [line])
  useLayoutEffect(() => {
    const el = ref.current
    const box = el.parentElement
    const run = () => {
      const all = [...el.children]
      for (const r of all) r.style.fontSize = '100px'
      const sizes = all.map((r) => Math.min(box.clientHeight * 0.72, (box.clientWidth / r.offsetWidth) * 100))
      const lh = 1.04
      const high = sizes.reduce((n, x) => n + x * lh, 0)
      const f = Math.min(1, box.clientHeight / high)
      all.forEach((r, j) => { r.style.fontSize = `${sizes[j] * f}px` })
    }
    run()
    return onResize(box, run)
  }, [rows, look])
  return (
    <div className="frame">
      <p ref={ref} dir={dir(line)} className={`line${out ? ' out' : ''}`}>
        {rows.map((row, r) => <span className="lr" key={r}>{inOrder(row.map((j) => line.words[j]), (w, n) => <W key={n} text={w.text} on={row[n] < k} cls={(row[n] === key ? 'k' : '') + (w.glue ? ' g' : '')} />, null, line.rtl)}</span>)}
      </p>
    </div>
  )
})

// ---- Karaoke: a lit copy of each word is uncovered from left to right ----
const SingLine = memo(function SingLine({ line, k, out, next }) {
  const ref = useRef(null)
  useFit(ref, line)
  return (
    <div className="frame">
      <div ref={ref} className={`line${out ? ' out' : ''}`}>
        <p dir={dir(line)}>{inOrder(line.words, (w, j) => <span key={j} className={`wd${j < k ? ' on' : ''}${w.glue ? ' g' : ''}`} data-w={w.text} style={{ '--d': `${w.d}ms` }}>{w.text}</span>)}</p>
        <p className="then" dir="auto">{next || '\u00a0'}</p>
      </div>
    </div>
  )
})
function Sing({ s, song }) {
  return <Lines s={s} song={song} Line={SingLine} next={song[s.i + 1]?.text} />
}

// ---- Wall: the whole song, scrolling ----
const WallRow = memo(function WallRow({ line, k, state, onSeek }) {
  if (line.rest) return <p className={`lr ${state} rest`} aria-hidden="true">· · ·</p>
  return (
    <p dir={dir(line)} className={`lr ${state}`} onClick={onSeek && (() => onSeek(line.words[0].t))}>
      {state === 'now' ? line.words.map((w, j) => <span key={j}><span className={`wd${j < k ? ' on' : ''}${j === k - 1 ? ' c' : ''}`}>{w.text}</span>{gaps(line.words)(j)}</span>) : line.text}
    </p>
  )
})
function Wall({ s, song, onSeek }) {
  const look = useContext(Look)
  const ref = useRef(null)
  const unseen = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current
    const run = () => {
      const row = el.children[Math.max(0, s.i)]
      if (!row) return
      // A window minimised for a while isn't drawn, so there is nothing to measure.
      if (!el.parentElement.clientHeight) { unseen.current = true; return }
      // A line too tall for the screen: follow the word being sung instead.
      const tall = row.offsetHeight > el.parentElement.clientHeight * 0.55
      const at = (tall && row.querySelectorAll('.wd')[Math.max(0, s.k - 1)]) || row
      // Back from that, the line is simply there, not scrolled to from where it was.
      if (unseen.current) el.style.transition = 'none'
      el.style.transform = `translate3d(0,${-(row.offsetTop + (at === row ? 0 : at.offsetTop) + at.offsetHeight / 2)}px,0)`
      if (unseen.current && s.i >= 0) {
        unseen.current = false
        el.offsetHeight // takes the new place in before it may scroll again
        el.style.transition = ''
      }
    }
    run()
    return onResize(el.parentElement, run)
  }, [s.i, s.k, song, look])
  return (
    <div className="frame">
      <div ref={ref} className="roll">
        {song.map((l, i) => <WallRow key={i} line={l} k={i === s.i ? s.k : 0} state={i === s.i ? 'now' : i < s.i ? 'past' : 'next'} onSeek={onSeek} />)}
      </div>
    </div>
  )
}

// ---- Messages: each line arrives as one message and its words light up as they
// are sung. Now and then a word gets a little reaction, and once in a while
// something drifts by as well (effects.js) ----
function useSides(song) {
  return useMemo(() => {
    let me = false, n = 0
    return song.map((l, i) => {
      if (l.rest) { n = 9; return me }
      if (i && (n >= 3 || (n === 2 && rnd(i) > 0.5))) { me = !me; n = 0 }
      n++
      return me
    })
  }, [song])
}
const MANY = { rain: 7, float: 3, drip: 3, spark: 4, cross: 1 }
// What drifts around a message, or over the whole screen. It plays once.
const Bits = memo(function Bits({ fx, seed }) {
  const n = MANY[fx.move]
  return (
    <span className={`bits m-${fx.move}${/plane|rocket/.test(fx.id) ? ' up' : ''}`} aria-hidden="true">
      {Array.from({ length: n }, (_, j) => {
        const r = (x) => rnd(seed * 17 + j * 5 + x)
        const turn = ((j + 0.5) / n) * Math.PI * 2 + r(0.2)
        return <i key={j} style={{ '--j': j, '--x': (((j + 0.2 + r(0.1) * 0.6) / n) * 100).toFixed(1), '--dx': (Math.cos(turn) * (0.6 + r(0.3) * 0.6)).toFixed(2), '--dy': (Math.sin(turn) * (0.6 + r(0.4) * 0.6)).toFixed(2), '--s': (0.75 + r(0.5) * 0.4).toFixed(2), '--w': r(0.6).toFixed(2), '--r': `${Math.round((r(0.7) - 0.5) * 40)}deg` }}>{fx.bits[j % fx.bits.length]}</i>
      })}
    </span>
  )
})
const OVER = ['rain', 'cross'] // these use the whole screen
function Chat({ s, song }) {
  const sides = useSides(song)
  const effects = useMemo(() => effectsFor(song), [song])
  const ref = useRef(null)
  const newest = useRef(null)
  const lines = []
  for (let i = s.i; i >= 0 && lines.length < 7; i--) if (!song[i].rest) lines.unshift(i)
  const sung = (i) => (i === s.i ? s.k : song[i].words.length)
  const flying = lines.slice(-4).filter((i) => effects[i]?.big && sung(i) > effects[i].at)
  // A new message pushes the others up slowly. When the next one comes before it
  // has settled, the two pushes add up, so nothing jumps.
  useLayoutEffect(() => {
    const el = ref.current, was = newest.current
    newest.current = el.lastElementChild
    if (!was?.isConnected || was === newest.current || !el.animate || calm()) return
    const by = el.offsetHeight - was.offsetTop - was.offsetHeight
    if (by > 0) el.animate([{ transform: `translate3d(0,${by}px,0)` }, { transform: 'translate3d(0,0,0)' }], { duration: 650, easing: 'cubic-bezier(.25,.8,.3,1)', composite: el.getAnimations().length ? 'add' : 'replace' })
  }, [s.i, song])
  return (
    <>
      <div className="frame">
        <div ref={ref} className="thread">
          {lines.map((i, n) => {
            const k = sung(i)
            const nextI = lines[n + 1]
            const fx = effects[i]?.shows && k > effects[i].at ? effects[i] : null
            return (
              <p key={i} dir={dir(song[i])} className={`bub ${sides[i] ? 'me' : 'you'}${nextI === undefined || sides[nextI] !== sides[i] ? ' tail' : ''}${fx?.big ? ` t-${fx.id}` : ''}${fx?.bubble ? ` fx-${fx.bubble}` : ''}`}>
                {inOrder(song[i].words, (w, j) => <W key={j} text={w.text} on={j < k} />, gaps(song[i].words))}
                {fx && <span className="stick" aria-hidden="true">{fx.icon}</span>}
                {flying.includes(i) && !OVER.includes(fx.move) && <Bits fx={fx} seed={i} />}
              </p>
            )
          })}
        </div>
      </div>
      {flying.filter((i) => OVER.includes(effects[i].move)).map((i) => <Bits key={i} fx={effects[i]} seed={i} />)}
    </>
  )
}

// ---- Typewriter: a page that fills up line by line ----
function pageOf(song, i, size) {
  // A page starts after a long rest or when the one before is full.
  let start = 0, n = 0
  for (let j = 0; j <= i && j < song.length; j++) {
    if (song[j].rest) { start = j + 1; n = 0 } else if (n === size) { start = j; n = 1 } else n++
  }
  const lines = []
  for (let j = start; j < song.length && lines.length < size && !song[j].rest; j++) lines.push(j)
  return { start, lines }
}
// How long (ms) typing one letter of this word takes.
const typeStep = (word) => Math.min(42, (word.d * 0.8) / [...word.text].length)
function Typed({ word, on }) {
  const letters = [...word.text]
  const step = typeStep(word)
  return <span className={`wd${on ? ' on' : ''}`}>{letters.map((c, j) => <i key={j} style={{ '--at': `${Math.round(j * step)}ms` }}>{c}</i>)}</span>
}
const PageLine = memo(function PageLine({ line, k, cursor }) {
  return (
    <p dir={dir(line)} className="lr">
      {cursor && k === 0 && <span className="cursor" />}
      {inOrder(line.words, (w, j) => (
        <span className="cell" key={j}>
          <Typed word={w} on={j < k} />
          {cursor && j === k - 1 && <span className="cursor run" style={{ '--n': [...w.text].length, '--run': `${Math.round(typeStep(w) * [...w.text].length)}ms` }} />}
        </span>
      ), gaps(line.words))}
    </p>
  )
})
function Page({ s, song }) {
  const ref = useRef(null)
  const { start, lines } = pageOf(song, Math.max(0, s.i), 5)
  const shown = lines.length > 0 && s.i >= 0
  useFit(ref, shown && song[start])
  if (!shown) return null
  return (
    <div className="frame" key={start}>
      <div ref={ref} className="page">
        {lines.map((i) => <PageLine key={i} line={song[i]} k={i < s.i ? song[i].words.length : i === s.i ? s.k : 0} cursor={i === s.i} />)}
      </div>
    </div>
  )
}

// ---- Neon: unlit tubes under lit ones, and a light that runs around the screen ----
const NeonLine = memo(function NeonLine({ line, i, k, out }) {
  const ref = useRef(null)
  useFit(ref, line)
  const key = useMemo(() => keyWord(line.words), [line])
  const n = letters(line.text)
  return (
    <div className="frame">
      <p ref={ref} dir={dir(line)} className={`line${out ? ' out' : ''}`} style={{ '--fs': n <= 14 ? 10 : n <= 30 ? 8 : 6.4 }}>
        {inOrder(line.words, (w, j) => <span key={j} className={`wd${j < k ? ' on' : ''}${j === key ? ' k' : ''}${w.glue ? ' g' : ''} f${(i + j) % 3}`} data-w={w.text}>{w.text}</span>)}
      </p>
    </div>
  )
})

function Neon({ s, song, still, look }) {
  const strong = useMemo(() => strengths(song, languageOf(song)), [song])
  // The light swells on the strong words.
  const beat = s.k > 0 && strong[s.i]?.[s.k - 1] ? `${s.i}-${s.k}` : null
  return <><EdgeLight still={still} beat={beat} one={look.key} two={look.alt} light={look.light} /><Lines s={s} song={song} Line={NeonLine} /></>
}

// ---- Constellation: every word is a star, joined to the one before it ----
function skyOf(line, i) {
  const n = line.words.length
  const cols = n <= 3 ? n : Math.min(4, Math.ceil(Math.sqrt(n * 1.5)))
  const rows = Math.ceil(n / cols)
  const longest = Math.max(...line.words.map((w) => letters(w.text)))
  const at = line.words.map((_, j) => {
    const r = Math.floor(j / cols)
    const inRow = r === rows - 1 ? n - r * cols : cols
    const seed = i * 31 + j
    const x = (((j % cols) + 0.5) / inRow) * 100 + (rnd(seed) - 0.5) * (18 / cols)
    return { r, x: line.rtl ? 100 - x : x, y: 13 + ((r + 0.5) / rows) * 72 + (rnd(seed + 0.3) - 0.5) * (rows === 1 ? 34 : 40 / rows) }
  })
  // Each star is joined to the one before it. The first of a row is joined to
  // whichever star above it can be reached without crossing out another word.
  const wide = (j) => (letters(line.words[j].text) / longest) * (40 / cols) + 1.5
  const crossed = (a, b) => at.reduce((sum, p, j) => {
    for (let t = 0.04; t < 1; t += 0.04) { const down = a.y + (b.y - a.y) * t - p.y; if (down > 3.5 && down < 16 && p !== a && Math.abs(a.x + (b.x - a.x) * t - p.x) < wide(j)) return sum + 1 }
    return sum
  }, 0)
  const links = at.map((b, j) => {
    if (!j) return -1
    if (at[j - 1].r === b.r) return j - 1
    const up = at.map((_, m) => m).filter((m) => at[m].r === b.r - 1)
    const cost = (m) => crossed(at[m], b) * 100 + Math.hypot(at[m].x - b.x, at[m].y - b.y)
    return up.reduce((best, m) => (cost(m) < cost(best) ? m : best))
  })
  return { at, links, cols, fs: `min(calc(var(--u) * 5.2), calc(${(74 / cols / Math.max(3, longest * 0.72)).toFixed(2)}cqw * var(--size)))` }
}
const StarLine = memo(function StarLine({ line, i, k, out }) {
  const ref = useRef(null)
  const look = useContext(Look)
  const { at, links, fs, cols } = useMemo(() => skyOf(line, i), [line, i])
  const key = useMemo(() => keyWord(line.words), [line])
  useLayoutEffect(() => {
    const el = ref.current
    const run = () => {
      // No word wider than its part of the sky.
      el.style.setProperty('--fit', 1)
      const words = [...el.querySelectorAll('.wd span')]
      const wide = Math.max(...words.map((w) => w.offsetWidth))
      const fit = Math.min(1, (el.clientWidth / cols) * 0.93 / (wide || 1))
      el.style.setProperty('--fit', fit.toFixed(3))
      const em = parseFloat(getComputedStyle(el).fontSize), gap = em * 0.34
      // Everything is read before the first line is changed: a read after that lays the page out again.
      const width = el.clientWidth, height = el.clientHeight, halves = words.map((w) => w.offsetWidth / 2 + em * 0.2)
      for (const ln of el.querySelectorAll('.ln')) {
        const a = at[ln.dataset.a], b = at[ln.dataset.b]
        const dx = ((b.x - a.x) / 100) * width, dy = ((b.y - a.y) / 100) * height, long = Math.hypot(dx, dy)
        // A word hangs below its star. A line that leaves or arrives there stops short of it.
        const past = (half) => (Math.abs(dx / dy) * em * 0.4 < half ? Math.min((em * 1.75) / (Math.abs(dy) / long), half / (Math.abs(dx) / long || 1e-6)) : 0)
        const from = Math.max(gap, dy > 0 ? past(halves[ln.dataset.a]) : 0), to = Math.max(gap, dy < 0 ? past(halves[ln.dataset.b]) : 0)
        ln.style.width = `${Math.max(0, long - from - to).toFixed(1)}px`
        ln.style.setProperty('--g', `${from.toFixed(1)}px`)
        ln.style.setProperty('--turn', `${Math.atan2(dy, dx).toFixed(4)}rad`)
      }
    }
    run()
    return onResize(el, run)
  }, [line, look, cols, at])
  return (
    <div className={`frame sky${out ? ' out' : ''}`}>
      <div ref={ref} className="push" style={{ '--fs': fs }}>
        {links.map((a, b) => a >= 0 && <i key={b} className={`ln${b < k ? ' on' : ''}`} data-a={a} data-b={b} style={{ left: `${at[a].x}%`, top: `${at[a].y}%` }} />)}
        {line.words.map((w, j) => (
          <span key={j} className={`wd${j < k ? ' on' : ''}${j === key ? ' k' : ''}`} style={{ left: `${at[j].x}%`, top: `${at[j].y}%` }}><b aria-hidden="true" /><span>{w.text}</span></span>
        ))}
      </div>
    </div>
  )
})

// ---- Tunnel: a few words at a time, always in the same place, that sink away
// when the next ones come. Now and then a strong one hits (strong.js), and two
// opposites answer each other (opposites.js) ----

// Words that are sung quickly come in together: a new picture for every one of
// them is too much to look at for long. A word that hits is by itself.
//   [{ from, words, hit, i, side, twin }]
//   from  how many words the song has before it
//   side  0 the first of two opposites, 1 the second   twin  where the other one is
//   between  the words sung between those two: where the second one is
// A line that comes in as a whole (sung.js) is one group, in a few rows. Nobody
// knows when its strong words are sung, so they don't hit but have a colour.
//   rows  which words each row has   n  letters in the longest   top  how large
//   mark  the words with a colour: 2 the first of two opposites, 1 the others
const clean = (t) => (/\p{L}\.\p{L}/u.test(t) ? t : t.replace(/^["“«(\[]+|[,.;:…"”»)\]]+$/gu, '')) // “hot,” is hot, a.m. stays a.m.
function clusters(song) {
  const lang = languageOf(song), pairs = opposites(song, lang), strong = strengths(song, lang, pairs)
  const size = (g) => g.words.reduce((n, w) => n + letters(w.text) + 1, -1)
  const all = song.flatMap((line, i) => {
    if (line.whole) {
      const rows = rowsFor(line.words, Math.min(4, Math.ceil(letters(line.text) / 20))), wide = (row) => size({ words: row.map((k) => line.words[k]) })
      const n = Math.max(...rows.map(wide)), top = [11, 10, 8.6, 7.4][rows.length - 1]
      const mark = line.words.map((_, k) => (pairs.some(({ a }) => a.i === i && a.k === k) ? 2 : strong[i][k] ? 1 : 0))
      return [{ from: line.from, words: line.words, hit: 0, i, line, rows, n, top, mark, tall: rows.length * top }]
    }
    const out = []
    line.words.forEach((w, k) => {
      const g = out.at(-1), hit = strong[i][k]
      if (g && !hit && !g.hit && g.words.length < 4 && size(g) + letters(w.text) < 16 && w.t - g.words[0].t < 850) g.words.push(w)
      else out.push({ from: line.from + k, words: [w], hit, i, line })
    })
    // One quick word left over goes with the ones before it.
    for (let n = out.length - 1; n > 0; n--) {
      const g = out[n], o = out[n - 1], end = out[n + 1]?.words[0].t ?? g.words.at(-1).t + g.words.at(-1).d
      if (!g.hit && !o.hit && end - g.words[0].t < 420 && size(o) + size(g) < 19) { o.words.push(...g.words); out.splice(n, 1) }
    }
    return out
  })
  for (const { a, b } of pairs) {
    if (song[a.i].whole || song[b.i].whole) continue
    const [x, y] = [a, b].map(({ i, k }) => all.findIndex((g) => g.from === song[i].from + k))
    const words = [x, y].map((n) => ({ ...all[n].words[0], text: clean(all[n].words[0].text) }))
    const wide = Math.max(3, ...words.map((w) => letters(w.text))) // both get the same size
    Object.assign(all[x], { words: [words[0]], side: 0, twin: y, wide }); Object.assign(all[y], { words: [words[1]], side: 1, twin: x, wide })
    for (let n = x + 1; n < y; n++) all[n].between = y
  }
  return all
}

const FADE = [1, 0.3, 0.16, 0.07, 0], PAIR = [1, 0.45, 0.2, 0.08, 0]
const TALL = [11, 18, 25] // as --big in the CSS
const tall = (g) => g.tall || TALL[g.hit]
// Where every word on screen is: { x, y, em, deep, seen }, from the newest back.
// The new words are always in the middle. The old ones sink away above them, or
// below, a whole line the same way, each clear of the one in front of it.
// The first of two opposites waits above until the second one comes, then lights
// up again right over it, and they sink away together.
function places(all, now) {
  const out = new Map(), hit = all[now].hit, edge = [0, 0].fill(tall(all[now]) * 0.46 + (all[now].rows ? 3 : 1.4))
  const near = (deep) => 1 + deep * 0.5, x = (g, deep) => (rnd(g.i) - 0.5) * 7 * near(deep)
  const put = (n, deep, seen, down) => {
    const g = all[n], half = (tall(g) * 0.46) / near(deep)
    out.set(n, { x: x(g, deep), y: (down ? 1 : -1) * (edge[down] + half) * near(deep), em: 0, deep, seen })
    edge[down] += half * 2 + (g.rows ? 2.4 : 1.2)
  }
  out.set(now, { x: 0, y: 0, em: 0, deep: 0, seen: 1 })
  if (all[now].between) put(all[all[now].between].twin, 1, 0.42, 0)
  for (let n = now, age = 0; n >= Math.max(0, now - 4); n--, age++) {
    const g = all[n], dim = age && hit ? 0.6 : 1
    if (g.side === 1 && !age) {
      out.set(n, { x: 0, y: 0, em: 0.2, deep: 0, seen: 1 }) // a little lower, to leave room above it
      out.set(g.twin, { x: 0, y: 0, em: -0.76 * near(0.3), deep: 0.3, seen: 0.95 })
      edge[0] += TALL[1] / near(0.3)
    } else if (g.side === 1) {
      // They are stacked by how big they really are (em), so both fit at any text size.
      const [d, e] = [age + 1, age + 1.2], seen = PAIR[age] * dim
      out.set(n, { x: x(g, d), y: -edge[0] * near(d), em: -0.46, deep: d, seen })
      out.set(g.twin, { x: x(g, e), y: -(edge[0] + 0.5) * near(e), em: -0.92 * (near(e) / near(d)) - 0.46, deep: e, seen })
      edge[0] += TALL[1] * 0.92 * (1 / near(d) + 1 / near(e)) + 1.7
    } else if (age && g.side !== 0) put(n, age, g.between <= now ? 0 : FADE[age] * dim, g.between ? 1 : g.i % 2)
  }
  return out
}

function Tunnel({ s, song }) {
  const all = useMemo(() => clusters(song), [song])
  const at = s.i < 0 ? -1 : song[s.i].from + s.k - 1
  const now = useMemo(() => all.findLastIndex((g) => g.from <= at), [all, at])
  // The whole picture comes a little closer with a word that hits: with two
  // opposites only once, on the second one. A push that comes before the last one
  // is over adds to it, so nothing jumps.
  const { hit = 0, side } = all[now] || {}, push = hit === 2 || side === 1 ? 1.05 : hit && side !== 0 ? 1.03 : 0
  const cam = useRef(null)
  useLayoutEffect(() => {
    if (!push || calm()) return
    cam.current?.animate?.([{ transform: 'none' }, { transform: `scale(${push})`, offset: 0.25 }, { transform: 'none' }], { duration: 600 + hit * 150, easing: 'ease-in-out', composite: cam.current.getAnimations().length ? 'add' : 'replace' })
  }, [now, hit, push])
  const some = now < 0 ? [] : [...places(all, now)].sort((a, b) => a[0] - b[0])
  return (
    <div ref={cam} className="frame">
      {some.map(([n, { x, y, em, deep, seen }]) => {
        const g = all[n], w = g.words[0]
        const word = (x, j) => <W key={j} text={x.text} on={g.from + j <= at} cls={(x.glue ? 'g' : '') + ['', ' k', ' k v'][g.mark?.[j] || 0]} />
        const move = `translate(-50%,-50%) translate3d(calc(var(--u) * ${x.toFixed(1)}),calc(var(--u) * ${y.toFixed(1)}${em ? ` + ${em.toFixed(2)}em` : ''}),calc(var(--u) * ${(-deep * 30).toFixed(1)}))`
        return (
          <p key={g.from} dir={dir(g.line)} className={`grp${g.hit ? ` hit h${g.hit}` : ''}${g.side >= 0 ? ` vs v${g.side}` : ''}`} style={{ transform: move, opacity: seen, '--n': g.wide || (g.rows ? Math.max(6, g.n) : Math.max(g.hit ? 3 : 4, letters(g.words.map((x) => x.text).join(' ')))), '--top': g.top }}>
            {n === now && Array.from({ length: g.hit }, (_, j) => <em key={j} aria-hidden="true" data-w={w.text} style={{ '--j': j }} />)}
            {g.rows
              ? g.rows.map((row, r) => { const ws = row.map((k) => g.words[k]); return <span className="lr" key={r}>{inOrder(ws, (x, j) => word(x, row[j]), gaps(ws), g.line.rtl)}</span> })
              : inOrder(g.words, word, gaps(g.words))}
          </p>
        )
      })}
    </div>
  )
}

const DRAW = {
  edit: (x) => <Lines {...x} Line={EditLine} />,
  poster: (x) => <Lines {...x} Line={PosterLine} />,
  sing: Sing,
  wall: Wall,
  chat: Chat,
  type: Page,
  neon: Neon,
  stars: (x) => <Lines {...x} Line={StarLine} />,
  deep: Tunnel,
}

// `song` from buildSong(), `now()` the position in ms, `wake` changes when the
// position jumps. `look` from lookFor(). `title` shows before the first line.
// `still` holds the lights that move by themselves.
export const LyricStage = memo(function LyricStage({ style, song: whole, now, wake, look, size = 100, font, textCase, title, still, onSeek }) {
  const song = useMemo(() => (style.max ? splitLines(whole, style.max) : whole), [whole, style.max])
  const s = useSung(song, now, wake, style)
  const Draw = DRAW[style.id]
  const vars = {
    '--size': size / 100, '--t': look.text, '--k': look.key, '--ok': look.onKey, '--a': look.alt, '--v': look.versus,
    '--b': look.colour || '#101116',
    ...(font ? { '--font': font.id, '--fw': font.w, '--fst': font.italic ? 'italic' : 'normal', '--wide': font.wide || 0.85 } : null),
    ...(textCase ? { '--case': textCase } : null),
  }
  const quiet = s.i < 0 || song[s.i].rest
  return (
    <div className={`ls ls-${style.id} on-${look.bg}${look.light ? ' light' : ''}${look.own ? ' own' : ''}${quiet ? ' quiet' : ''}`} style={vars} aria-hidden="true">
      <div className="lsi">
        <Look.Provider value={`${size} ${font?.id} ${textCase}`}><Draw s={s} song={song} look={look} still={still} onSeek={onSeek} /></Look.Provider>
        {s.i < 0 && title && style.id !== 'wall' && <div key={`${title.name} ${title.artists}`} className="frame intro"><p><b dir="auto">{title.name}</b><span>{title.artists}</span></p></div>}
        {s.i >= 0 && song[s.i].rest && !['wall', 'chat'].includes(style.id) && <div className="frame"><p className="hush"><i /><i /><i /></p></div>}
      </div>
    </div>
  )
})
