import { memo, useEffect, useRef, useState } from 'react'
import { getLyrics, lineAt } from '../lyrics.js'
import { STAGGER, VIBES, getGenres, getPick, lyricSignals, readArt, scoreVibe, setPick, vibeColors } from '../vibe.js'

// Words of one line. Each word animates in on the GPU (opacity + transform only),
// one after another; the delays are set once when the line appears.
const Line = memo(function Line({ text, delays, out }) {
  const words = text.split(/\s+/).filter(Boolean)
  return (
    <p className={`cur${out ? ' out' : ''}`} aria-hidden={out || undefined}>
      {words.map((w, k) => {
        const cls = ['w']
        if (words.length > 2 && k % 3 === 1) cls.push('s')
        if (k === words.length - 1 && words.length > 1) cls.push('k')
        return <span key={k} className={cls.join(' ')} style={{ animationDelay: `${delays[k] ?? 0}ms` }}>{w}</span>
      })}
    </p>
  )
})

// Works out the song's vibe once its lyrics are in: lyrics + cover colours +
// artist genres. Keeps the last song's look until the new one is known, so
// the style doesn't flash back to the default between songs.
function useVibe(track, ly, on) {
  const [v, setV] = useState(null)
  useEffect(() => {
    if (!on || !track || !ly) return
    let live = true
    Promise.all([readArt(track.thumb || track.image), getGenres(track)]).then(([art, genres]) => {
      if (!live) return
      const r = scoreVibe({ lyr: lyricSignals(ly), art, genres, title: track.name })
      setV({ uri: track.uri, ...r, art })
    })
    return () => { live = false }
  }, [on, track?.uri, ly])
  return on ? v : null
}

// Small tag that says which vibe the lyrics are showing; click it to pick
// another one for this song (remembered), or go back to the automatic guess.
function VibeTag({ uri, auto, pick, onPick }) {
  const [open, setOpen] = useState(false)
  const cur = pick || auto
  useEffect(() => { setOpen(false) }, [uri])
  if (!cur) return null
  return (
    <div className={`vibetag${open ? ' open' : ''}`}>
      <button className="vt" onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Lyrics style for this song">
        <i aria-hidden="true">{VIBES[cur].icon}</i>{VIBES[cur].label}{!pick && <small>auto</small>}
      </button>
      {open && (
        <div className="vtpick" role="group" aria-label="Lyrics style">
          {Object.entries(VIBES).map(([k, x]) => (
            <button key={k} className={k === cur ? 'on' : ''} onClick={() => { onPick(k === auto ? null : k); setOpen(false) }}>
              <i aria-hidden="true">{x.icon}</i>{x.label}{k === auto && <small>auto</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Big synced lyrics. It checks the song position ten times a second but only
// re-renders when the line changes, so it stays light.
export function Lyrics({ p, edit, offsetMs = 0, vibeOn = true }) {
  const [ly, setLy] = useState(null)
  const [state, setState] = useState({ i: -2, at: 0 })
  const [pick, setPickState] = useState(null)
  const pRef = useRef(p)
  pRef.current = p
  const auto = useVibe(p.track, ly, vibeOn)

  useEffect(() => {
    let live = true
    setLy(null)
    setPickState(p.track ? getPick(p.track.uri) : null)
    getLyrics(p.track).then((r) => live && setLy(r))
    return () => { live = false }
  }, [p.track?.uri])

  useEffect(() => {
    if (!ly?.lines.length) return
    const tick = () => {
      const pos = pRef.current.positionNow() + offsetMs
      const i = lineAt(ly.lines, pos)
      setState((s) => (s.i === i ? s : { i, prev: s.i, at: pos }))
    }
    tick()
    const id = setInterval(tick, 100)
    return () => clearInterval(id)
  }, [ly, offsetMs])

  // The guess is for the current song only once it has caught up; until then
  // the last song's look stays on.
  const autoNow = auto && auto.uri === p.track?.uri ? auto.vibe : null
  const vibe = vibeOn ? (pick || auto?.vibe || null) : null
  const colors = vibe ? vibeColors(vibe, auto?.art) : null
  const vstyle = colors ? { '--ly-main': colors.main, '--ly-key': colors.key, '--ly-glow': colors.glow, '--ly-dim': colors.dim } : undefined
  const cls = `lyrics${edit ? ' edit' : ''}${vibe ? ` vb v-${vibe}` : ''}`
  const tag = vibeOn && p.track && (
    <VibeTag uri={p.track.uri} auto={autoNow} pick={pick}
      onPick={(k) => { setPick(p.track.uri, k); setPickState(k) }} />
  )

  if (!p.track) return <section className="lyrics" />
  if (!ly) return <section className={cls} style={vstyle}>{tag}<p className="next">Finding lyrics…</p></section>
  if (!ly.lines.length) {
    return <section className={cls} style={vstyle}>{tag}<p className="next">{ly.plain ? 'Only unsynced lyrics found for this song' : 'No lyrics found for this song'}</p></section>
  }

  const { i, prev, at } = state
  const lines = ly.lines
  const cur = lines[i]
  const nextLine = lines[i + 1]
  const text = cur?.text || '♪'
  const n = text.split(/\s+/).filter(Boolean).length
  // Spread the words over part of the line in edit style; otherwise a ripple
  // whose speed suits the vibe (quick for hype, slow for sad songs).
  const lineLen = (nextLine?.time ?? (cur?.time ?? 0) + 4000) - (cur?.time ?? 0)
  const [perWord, most] = vibe ? STAGGER[vibe] : [45, 400]
  const spread = edit ? Math.min(lineLen * 0.55, 2400) : Math.min(n * perWord, most, lineLen * 0.5)
  const late = cur ? Math.max(0, at - cur.time) : 0
  const delays = Array.from({ length: n }, (_, k) => Math.max(0, (k / Math.max(1, n)) * spread - late))
  const prevText = prev >= 0 && prev !== i ? lines[prev]?.text : null

  return (
    <section className={cls} style={vstyle} aria-live="polite">
      {tag}
      <p className="prev" key={`p${i}`}>{i > 0 ? lines[i - 1].text : ''}</p>
      <div className="curwrap">
        {prevText && <Line key={`o${prev}`} text={prevText} delays={[]} out />}
        <Line key={`c${i}`} text={text} delays={delays} />
      </div>
      <p className="next" key={`n${i}`}>{nextLine?.text || ''}</p>
    </section>
  )
}
