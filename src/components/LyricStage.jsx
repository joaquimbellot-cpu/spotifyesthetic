// Draws the lyrics, and nothing else, in one of the styles of lyricStyles.js.
// It fills whatever box it is put in: all sizes are in container units, so the
// little previews in the settings are the real thing, only small.
//
// Every word is a span that gets the class "on" when it is sung; the style's
// CSS animation does the rest, with opacity and transform only.
import { createContext, memo, useContext, useLayoutEffect, useMemo, useRef } from 'react'
import { splitLines, useSung } from '../sung.js'
import { letters } from '../words.js'
import { inOrder } from './inOrder.jsx'
import '../lyric-stage.css'

const bare = (w) => w.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')
// The same number every time for the same word, so nothing jumps when a line is drawn again.
const rnd = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x) }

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
  const ro = new ResizeObserver(run)
  ro.observe(box)
  document.fonts?.addEventListener('loadingdone', run)
  return () => { ro.disconnect(); document.fonts?.removeEventListener('loadingdone', run) }
}

// The current line, and the one before it on its way out.
function Lines({ s, song, Line, ...rest }) {
  const show = [s.prev, s.i].filter((i) => i >= 0 && !song[i].rest)
  return show.map((i) => <Line key={i} line={song[i]} i={i} k={i === s.i ? s.k : s.prevK} out={i !== s.i} {...rest} />)
}

// ---- Edit: small words small, the word that matters big and in italics ----
const SMALL = new Set(('a an and are as at be but by de do el for from get got had has he her his i if im in is it its la las lo los me my no not o of on or our ' +
  'que se she so su than that the them then they this to tu un una up us was we were when will with y you your youre et le les des du mon ma je tu il en').split(' '))
function keyWord(words) {
  let best = -1, score = 0
  words.forEach((w, k) => { const b = bare(w.text); const n = SMALL.has(b) ? 0 : b.length + k * 0.3; if (n > score) { score = n; best = k } })
  return best
}
const EditLine = memo(function EditLine({ line, i, k, out }) {
  const ref = useRef(null)
  useFit(ref, line)
  const key = useMemo(() => keyWord(line.words), [line])
  const n = letters(line.text)
  return (
    <div className="frame">
      <p ref={ref} dir={dir(line)} className={`line a${i % 3}${out ? ' out' : ''}`} style={{ '--fs': n <= 10 ? 11 : n <= 22 ? 9 : n <= 40 ? 7.4 : 6 }}>
        {inOrder(line.words, (w, j) => <W key={j} text={w.text} on={j < k} cls={(j === key ? 'k' : SMALL.has(bare(w.text)) && line.words.length > 2 ? 's' : '') + (w.glue ? ' g' : '')} />)}
      </p>
    </div>
  )
})

// ---- One by one ----
const OneWord = memo(function OneWord({ text, big }) {
  const ref = useRef(null)
  useFit(ref, text)
  const n = letters(text)
  return <div className="frame"><p ref={ref} className="line" style={{ '--fs': Math.min(26, 92 / Math.max(3, n * 0.62)) }}><W text={text} on cls={big ? 'k' : ''} /></p></div>
})
function One({ s, song }) {
  const line = song[s.i]
  const w = line?.words[s.k - 1]
  const key = useMemo(() => (line ? keyWord(line.words) : -1), [line])
  return w ? <OneWord key={`${s.i}-${s.k}`} text={w.text} big={s.k - 1 === key} /> : null
}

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
  useLayoutEffect(() => {
    const el = ref.current
    const run = () => {
      const row = el.children[Math.max(0, s.i)]
      if (!row) return
      // A line too tall for the screen: follow the word being sung instead.
      const tall = row.offsetHeight > el.parentElement.clientHeight * 0.55
      const at = (tall && row.querySelectorAll('.wd')[Math.max(0, s.k - 1)]) || row
      el.style.transform = `translate3d(0,${-(row.offsetTop + (at === row ? 0 : at.offsetTop) + at.offsetHeight / 2)}px,0)`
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

// ---- Messages: lines as chat bubbles; the other person answers every so often ----
function useSides(song) {
  return useMemo(() => {
    let me = false, n = 0
    return song.map((l, i) => {
      if (l.rest) { n = 9; return me }
      if (i && (n >= 2 || (n === 1 && rnd(i) > 0.55))) { me = !me; n = 0 }
      n++
      return me
    })
  }, [song])
}
function Chat({ s, song }) {
  const sides = useSides(song)
  const ref = useRef(null)
  const high = useRef(0)
  const lines = []
  for (let i = s.i; i >= 0 && lines.length < 9; i--) if (!song[i].rest) lines.unshift(i)
  // New bubbles push the others up smoothly.
  useLayoutEffect(() => {
    const el = ref.current
    const h = el.offsetHeight, by = h - high.current
    high.current = h
    if (by > 0 && by < h && el.animate && !calm()) el.animate([{ transform: `translate3d(0,${by}px,0)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' })
  })
  return (
    <div className="frame">
      <div ref={ref} className="thread">
        {lines.map((i, n) => {
          const k = i === s.i ? s.k : song[i].words.length
          const nextI = lines[n + 1]
          return (
            <p key={i} dir={dir(song[i])} className={`bub ${sides[i] ? 'me' : 'you'}${nextI === undefined || sides[nextI] !== sides[i] ? ' tail' : ''}`}>
              {k ? inOrder(song[i].words.slice(0, k), (w, j) => <W key={j} text={w.text} on />, gaps(song[i].words)) : <span className="typing" aria-hidden="true"><i /><i /><i /></span>}
            </p>
          )
        })}
      </div>
    </div>
  )
}
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// ---- Typewriter and Notebook: a page that fills up line by line ----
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
const PageLine = memo(function PageLine({ line, k, typed, cursor, i }) {
  const key = useMemo(() => keyWord(line.words), [line])
  return (
    <p dir={dir(line)} className="lr" style={{ '--r': `${(rnd(i) - 0.5) * 1.6}deg` }}>
      {cursor && k === 0 && <span className="cursor" />}
      {inOrder(line.words, (w, j) => (
        <span className="cell" key={j} style={{ '--d': `${Math.min(520, Math.max(160, w.d))}ms` }}>
          {typed ? <Typed word={w} on={j < k} /> : <W text={w.text} on={j < k} cls={j === key ? 'k' : ''} />}
          {cursor && j === k - 1 && <span className="cursor run" style={{ '--n': [...w.text].length, '--run': `${Math.round(typeStep(w) * [...w.text].length)}ms` }} />}
        </span>
      ), gaps(line.words))}
    </p>
  )
})
function Page({ s, song, size, typed }) {
  const ref = useRef(null)
  const { start, lines } = pageOf(song, Math.max(0, s.i), size)
  const shown = lines.length > 0 && s.i >= 0
  useFit(ref, shown && song[start])
  if (!shown) return null
  return (
    <div className="frame" key={start}>
      <div ref={ref} className="page">
        {lines.map((i) => <PageLine key={i} i={i} line={song[i]} typed={typed} k={i < s.i ? song[i].words.length : i === s.i ? s.k : 0} cursor={typed && i === s.i} />)}
      </div>
    </div>
  )
}

// ---- Cut-out: paper scraps ----
const CutLine = memo(function CutLine({ line, k, out }) {
  const ref = useRef(null)
  useFit(ref, line)
  const n = letters(line.text)
  return (
    <div className="frame">
      <p ref={ref} dir={dir(line)} className={`line${out ? ' out' : ''}`} style={{ '--fs': n <= 14 ? 9 : n <= 30 ? 7 : 5.6 }}>
        {inOrder(line.words, (w, j) => {
          const g = line.from + j
          // Never the same scrap twice in a row.
          const look = (g * 5 + Math.floor(rnd(Math.floor(g / 6)) * 6)) % 6
          return (
            <span key={j} className={`wd scrap p${look} e${g % 4}${j < k ? ' on' : ''}`} style={{ '--r': `${(rnd(g) - 0.5) * 11}deg`, '--y': `${(rnd(g + 0.5) - 0.5) * 0.28}em` }}>
              <span>{w.text}</span>
            </span>
          )
        })}
      </p>
    </div>
  )
})

// ---- Neon: unlit tubes under lit ones ----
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

// ---- Constellation ----
const StarLine = memo(function StarLine({ line, i, k, out }) {
  const ref = useRef(null)
  const look = useContext(Look)
  const { at, fs, cols } = useMemo(() => {
    const n = line.words.length
    const cols = n <= 3 ? n : Math.min(4, Math.ceil(Math.sqrt(n * 1.5)))
    const rows = Math.ceil(n / cols)
    const at = line.words.map((_, j) => {
      const r = Math.floor(j / cols)
      const inRow = r === rows - 1 ? n - r * cols : cols
      const seed = i * 31 + j
      const x = (((j % cols) + 0.5) / inRow) * 100 + (rnd(seed) - 0.5) * (14 / cols)
      return {
        x: line.rtl ? 100 - x : x,
        y: 10 + ((r + 0.5) / rows) * 74 + (rnd(seed + 0.3) - 0.5) * (rows === 1 ? 34 : 40 / rows),
      }
    })
    const longest = Math.max(...line.words.map((w) => letters(w.text)))
    return { at, fs: `min(calc(var(--u) * 5.6), calc(${(78 / cols / Math.max(3, longest * 0.62)).toFixed(2)}cqw * var(--size)))`, cols }
  }, [line, i])
  // No word wider than its part of the sky.
  useLayoutEffect(() => {
    const el = ref.current
    const run = () => {
      el.style.setProperty('--fit', 1)
      const wide = Math.max(...[...el.querySelectorAll('.wd span')].map((w) => w.offsetWidth))
      el.style.setProperty('--fit', Math.min(1, (el.clientWidth / cols) * 0.93 / (wide || 1)).toFixed(3))
    }
    run()
    return onResize(el, run)
  }, [line, look, cols])
  return (
    <div ref={ref} className={`frame sky${out ? ' out' : ''}`} style={{ '--fs': fs }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {at.slice(1).map((b, j) => <line key={j} className={`${j + 1 < k ? 'on' : ''}${(j + 1) % cols ? '' : ' back'}`} x1={at[j].x} y1={at[j].y} x2={b.x} y2={b.y} />)}
      </svg>
      {line.words.map((w, j) => (
        <span key={j} className={`wd${j < k ? ' on' : ''}`} style={{ left: `${at[j].x}%`, top: `${at[j].y}%` }}><b aria-hidden="true" /><span>{w.text}</span></span>
      ))}
    </div>
  )
})

// ---- Wheel and Tunnel: words one after another, whatever line they are in ----
function useFlat(song) {
  return useMemo(() => song.flatMap((l) => l.words.map((w) => w.text)), [song])
}
function Wheel({ s, song }) {
  const flat = useFlat(song)
  const at = s.i < 0 ? -1 : song[s.i].from + s.k - 1
  const items = []
  for (let g = Math.max(0, at - 3); g <= Math.min(flat.length - 1, at + 3); g++) items.push(g)
  return (
    <div className="frame">
      {items.map((g) => {
        const o = g - at
        return (
          <p key={g} className={`wd${o === 0 ? ' now' : ''}`} style={{ transform: `translate(-50%,-50%) translateZ(calc(var(--u) * -30)) rotateX(${o * -24}deg) translateZ(calc(var(--u) * 30))`, opacity: [1, 0.34, 0.14, 0][Math.abs(o)] ?? 0, '--n': Math.max(4, letters(flat[g])) }}>{flat[g]}</p>
        )
      })}
    </div>
  )
}
function Tunnel({ s, song }) {
  const flat = useFlat(song)
  const at = s.i < 0 ? -1 : song[s.i].from + s.k - 1
  const items = []
  for (let g = Math.max(0, at - 8); g <= at; g++) items.push(g)
  return (
    <div className="frame">
      {items.map((g) => {
        const age = at - g
        // The newest word is close to the middle; older ones drift outwards as they sink.
        const far = 0.3 + age * 0.5
        const x = Math.cos(g * 2.4) * (17 + rnd(g) * 11) * far, y = Math.sin(g * 2.4) * (11 + rnd(g + 0.5) * 6) * far
        return (
          <p key={g} className="wd" style={{ transform: `translate(-50%,-50%) translate3d(calc(var(--u) * ${x.toFixed(1)}),calc(var(--u) * ${y.toFixed(1)}),calc(var(--u) * ${-age * 26}))`, opacity: age === 0 ? 1 : Math.max(0, 0.62 - age * 0.085), '--n': Math.max(4, letters(flat[g])) }}>
            <span className={g % 3 === 1 ? 'k' : ''}>{flat[g]}</span>
          </p>
        )
      })}
    </div>
  )
}

// ---- Subtitles ----
const FilmLine = memo(function FilmLine({ line, k, out }) {
  const ref = useRef(null)
  useFit(ref, line)
  return <div className="frame"><p ref={ref} dir={dir(line)} className={`line${out ? ' out' : ''}`}>{inOrder(line.words, (w, j) => <W key={j} text={w.text} on={j < k} cls={j === k - 1 ? 'c' : ''} />, gaps(line.words))}</p></div>
})

const DRAW = {
  edit: (x) => <Lines {...x} Line={EditLine} />,
  one: One,
  poster: (x) => <Lines {...x} Line={PosterLine} />,
  sing: Sing,
  wall: Wall,
  chat: Chat,
  type: (x) => <Page {...x} size={5} typed />,
  hand: (x) => <Page {...x} size={4} />,
  cut: (x) => <Lines {...x} Line={CutLine} />,
  neon: (x) => <Lines {...x} Line={NeonLine} />,
  stars: (x) => <Lines {...x} Line={StarLine} />,
  wheel: Wheel,
  deep: Tunnel,
  film: (x) => <Lines {...x} Line={FilmLine} />,
}

// `song` from buildSong(), `now()` the position in ms, `wake` changes when the
// position jumps. `look` from lookFor(). `title` shows before the first line.
export const LyricStage = memo(function LyricStage({ style, song: whole, now, wake, look, size = 100, font, textCase, title, onSeek }) {
  const song = useMemo(() => (style.max ? splitLines(whole, style.max) : whole), [whole, style.max])
  const s = useSung(song, now, wake, style)
  const Draw = DRAW[style.id]
  const vars = {
    '--size': size / 100, '--t': look.text, '--k': look.key, '--ok': look.onKey, '--a': look.alt,
    '--b': look.colour || '#101116',
    ...(font ? { '--font': font.id, '--fw': font.w, '--fst': font.italic ? 'italic' : 'normal', '--wide': 0.85 } : null),
    ...(textCase ? { '--case': textCase } : null),
    ...(look.ink ? { '--sc-ink': look.ink, '--sc-paper': look.pap } : null),
    ...(look.hl ? { '--sc-key': look.hl, '--sc-on': look.onKey } : null),
  }
  const quiet = s.i < 0 || song[s.i].rest
  return (
    <div className={`ls ls-${style.id} on-${look.bg}${look.light ? ' light' : ''}${quiet ? ' quiet' : ''}`} style={vars} aria-hidden="true">
      <div className="lsi">
        <Look.Provider value={`${size} ${font?.id} ${textCase}`}><Draw s={s} song={song} onSeek={onSeek} /></Look.Provider>
        {s.i < 0 && title && style.id !== 'wall' && <div key={`${title.name} ${title.artists}`} className="frame intro"><p><b dir="auto">{title.name}</b><span>{title.artists}</span></p></div>}
        {s.i >= 0 && song[s.i].rest && !['wall', 'chat'].includes(style.id) && <div className="frame"><p className="hush"><i /><i /><i /></p></div>}
      </div>
    </div>
  )
})
