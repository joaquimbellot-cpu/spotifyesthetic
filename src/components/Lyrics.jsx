import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { RISE } from '../lyricStyles.js'
import { TOUCH, buildSong, useSung } from '../sung.js'
import { VIBES, getPick, setPick, vibeColors } from '../vibe.js'
import { FAILED, useLyrics, useVibe } from '../useLyrics.js'
import { inOrder } from './inOrder.jsx'

const NO_LINES = []
const PAUSE = [{ text: '♪' }]
const wordClass = (k, n) => `w${n > 2 && k % 3 === 1 ? ' s' : ''}${n > 1 && k === n - 1 ? ' k' : ''}`

// One line: each word comes in, with the vibe's own animation (opacity and
// transform only), when it is sung; in a song that only has a time for each line
// they come in together. `k` says how many are there. `ghost` shows the whole
// line faintly first, so you can read ahead and sing along.
const Line = memo(function Line({ line, k, out, ghost }) {
  const words = line.rest ? PAUSE : line.words, n = words.length, on = line.rest ? 1 : k
  const spans = (cls) => inOrder(words, (w, j) => <span key={j} className={`${wordClass(j, n)}${w.glue ? ' g' : ''}${cls(j)}`}>{w.text}</span>)
  return (
    <>
      {ghost && !out && !line.rest && <p dir="auto" className="cur ghost" aria-hidden="true">{spans((j) => (j < on ? ' gone' : ''))}</p>}
      <p dir="auto" className={`cur sung${out ? ' out' : ''}`} aria-hidden={out || undefined}>{spans((j) => (j < on ? '' : ' wait'))}</p>
    </>
  )
})

// Small tag that says which vibe the lyrics are showing; click it to pick
// another one for this song (remembered), go back to the automatic guess, or
// move this song's lyrics a bit earlier or later when they don't fit the singing.
// With vibes switched off it only has the timing. It hides until you point at the
// lyrics, and closes by itself a moment after the mouse has left them.
function VibeTag({ uri, auto, pick, onPick, nudge, onNudge, vibes }) {
  const [open, setOpen] = useState(false)
  const cur = vibes ? pick || auto : null
  const ref = useRef(null)
  useEffect(() => { setOpen(false) }, [uri])
  useEffect(() => {
    const box = open && ref.current?.closest('.lyrics')
    if (!box) return
    let id
    const back = () => clearTimeout(id)
    const away = (e) => { back(); if (e.pointerType === 'mouse') id = setTimeout(() => setOpen(false), 1500) }
    box.addEventListener('pointerenter', back)
    box.addEventListener('pointerleave', away)
    return () => { back(); box.removeEventListener('pointerenter', back); box.removeEventListener('pointerleave', away) }
  }, [open])
  if (!cur && !onNudge) return null
  return (
    <div ref={ref} className={`vibetag${open ? ' open' : ''}${cur ? '' : ' plain'}`}>
      <button className="vt" onClick={() => setOpen((o) => !o)} aria-expanded={open} title={cur ? 'Lyrics style and timing for this song' : 'Lyrics timing for this song'}>
        {cur ? <><i aria-hidden="true">{VIBES[cur].icon}</i>{VIBES[cur].label}{!pick && <small>auto</small>}</> : 'Timing'}
      </button>
      {open && cur && (
        <div className="vtpick" role="group" aria-label="Lyrics style">
          {Object.entries(VIBES).map(([k, x]) => (
            <button key={k} className={k === cur ? 'on' : ''} onClick={() => { onPick(k === auto ? null : k); setOpen(false) }}>
              <i aria-hidden="true">{x.icon}</i>{x.label}{k === auto && <small>auto</small>}
            </button>
          ))}
        </div>
      )}
      {open && onNudge && (
        <div className="vtnudge" role="group" aria-label="Lyrics timing for this song">
          <span>Words</span>
          <button onClick={() => onNudge(nudge + 100)} title="The words come too late">Earlier</button>
          <span className="by">{nudge ? `${(Math.abs(nudge) / 1000).toFixed(1)} s ${nudge > 0 ? 'earlier' : 'later'}` : 'On time'}</span>
          <button onClick={() => onNudge(nudge - 100)} title="The words come too early">Later</button>
        </div>
      )}
    </div>
  )
}

// Big synced lyrics. They only re-render when a word is sung, so they stay light.
export function Lyrics({ p, edit, offsetMs = 0, vibeOn = true }) {
  const { ly, nudge, changeNudge } = useLyrics(p, vibeOn)
  const [pick, setPickState] = useState(null)
  const pRef = useRef(p)
  pRef.current = p
  const uri = p.track?.uri
  const auto = useVibe(p.track, ly, vibeOn)
  useEffect(() => { setPickState(uri ? getPick(uri) : null) }, [uri])

  // The guess is for the current song only once it has caught up; until then
  // the last song's look stays on (not its guess, which your own pick may have
  // overruled).
  const autoNow = auto && auto.uri === uri ? auto.vibe : null
  const want = vibeOn ? pick || autoNow : null, art = auto?.art
  const [{ vibe, art: cover }, setLook] = useState({ vibe: null, art: null })

  // While the words pop in one by one there is nothing to read ahead, so lines
  // only change on time; with the faint line behind, they come a little early.
  const ghost = !edit
  const lead = TOUCH + RISE[vibe || (edit ? 'edit' : 'plain')]
  const lines = useMemo(() => (ly?.lines.length ? buildSong(ly.lines) : NO_LINES), [ly])
  const now = useCallback(() => pRef.current.positionNow() + offsetMs + nudge, [offsetMs, nudge])
  // Changes whenever Spotify reports a new position (pause, seek, resume…).
  const { i, k, prev, prevK } = useSung(lines, now, `${p.at}${p.paused}`, { early: ghost, lead })

  // Another look starts the words' animation again, so it waits for the next line,
  // unless you picked it yourself, there was none yet or nobody is singing.
  const free = !vibe || !lines[i] || lines[i].rest
  useLayoutEffect(() => { setLook((o) => { const v = vibeOn ? want || o.vibe : null; return o.vibe === v && o.art === art ? o : { vibe: v, art } }) }, [i, uri, pick, vibeOn, free && want, free && art])

  const colors = vibe ? vibeColors(vibe, cover) : null
  const vstyle = colors ? { '--ly-main0': colors.main, '--ly-key0': colors.key, '--ly-glow': colors.glow, '--ly-dim': colors.dim } : undefined
  const cls = `lyrics${edit ? ' edit' : ''}${vibe ? ` vb v-${vibe}` : ''}`
  const tag = p.track && (
    <VibeTag uri={uri} auto={autoNow} pick={pick} vibes={vibeOn} nudge={nudge}
      onPick={(k) => { setPick(uri, k); setPickState(k) }}
      onNudge={ly?.lines.length ? changeNudge : null} />
  )

  if (!p.track) return <section className="lyrics" />
  if (!ly) return <section className={cls} style={vstyle}>{tag}<p className="next">Finding lyrics…</p></section>
  if (!lines.length) {
    return <section className={cls} style={vstyle}>{tag}<p className="next">{ly.plain ? 'Only unsynced lyrics found for this song' : ly.failed ? FAILED : 'No lyrics found for this song'}</p></section>
  }

  return (
    <section className={cls} style={vstyle} aria-live="polite">
      {tag}
      <p dir="auto" className="prev" key={`p${i}`}>{lines[i - 1]?.text || ''}</p>
      <div className="curwrap">
        {i < 0 && <p className="cur sung"><span className="w">♪</span></p>}
        {[prev, i].map((n) => lines[n] && <Line key={n} line={lines[n]} k={n === i ? k : prevK} out={n !== i} ghost={ghost} />)}
      </div>
      <p dir="auto" className="next" key={`n${i}`}>{lines[i + 1]?.text || ''}</p>
    </section>
  )
}
