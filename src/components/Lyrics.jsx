import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getLyrics, getNudge, lineAt, setNudge } from '../lyrics.js'
import { LEAD, STAGGER, VIBES, getGenres, getPick, lyricSignals, readArt, scoreVibe, setPick, vibeColors } from '../vibe.js'

const wordClass = (k, n) => `w${n > 2 && k % 3 === 1 ? ' s' : ''}${n > 1 && k === n - 1 ? ' k' : ''}`

// Words of one line. Each word animates in on the GPU (opacity + transform only),
// one after another; the delays are set once when the line appears.
const Line = memo(function Line({ text, delays, out }) {
  const words = text.split(/\s+/).filter(Boolean)
  return (
    <p className={`cur${out ? ' out' : ''}`} aria-hidden={out || undefined}>
      {words.map((w, k) => <span key={k} className={wordClass(k, words.length)} style={{ animationDelay: `${delays[k] ?? 0}ms` }}>{w}</span>)}
    </p>
  )
})

// A line whose words' real moments are known: each word comes in, with the
// vibe's own animation, when it is sung. `ghost` shows the whole line faintly
// first, so you can read ahead and sing along.
//
// It asks where the song is each time and sleeps until the next word is due, so
// pausing, seeking and Spotify correcting its position need no special care.
const SungLine = memo(function SungLine({ line, now, wake, ghost, lead }) {
  const words = line.text.split(/\s+/).filter(Boolean)
  const [on, setOn] = useState(0)
  useEffect(() => {
    let id
    const tick = () => {
      const t = now() + lead - line.time
      let k = 0
      while (k < line.at.length && line.at[k] <= t) k++
      // Spotify's position is corrected by a few hundredths every so often: a word
      // that is out stays out unless the song really went back.
      setOn((o) => (k < o && t > line.at[o - 1] - BACK ? o : k))
      const next = line.at[k]
      id = setTimeout(tick, next === undefined ? 250 : Math.min(250, Math.max(8, next - t)))
    }
    tick()
    return () => clearTimeout(id)
  }, [line, now, wake, lead])
  const spans = (cls) => words.map((w, k) => <span key={k} className={cls(k)}>{w}</span>)
  return (
    <>
      {ghost && <p className="cur ghost" aria-hidden="true">{spans((k) => `${wordClass(k, words.length)}${k < on ? ' gone' : ''}`)}</p>}
      <p className="cur sung">{spans((k) => `${wordClass(k, words.length)}${k < on ? '' : ' wait'}`)}</p>
    </>
  )
})

// How far back (ms) the song must go before a word or line is taken away again.
const BACK = 400

// When a line should be on screen. With word timing it comes up a little before
// it is sung, as soon as the line before it is over, to give time to read it.
const EARLY = 700
function showTimes(lines) {
  return lines.map((l, i) => {
    if (!l.at) return l
    const prev = lines[i - 1]
    const free = prev?.at ? Math.max(prev.end ?? 0, prev.time + prev.at.at(-1) + 350) : l.time
    return { ...l, show: Math.min(l.time, Math.max(l.time - EARLY, free)) }
  })
}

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
// another one for this song (remembered), go back to the automatic guess, or
// move this song's lyrics a bit earlier or later when they don't fit the singing.
// With vibes switched off it only has the timing, and hides until you point at
// the lyrics.
function VibeTag({ uri, auto, pick, onPick, nudge, onNudge, vibes }) {
  const [open, setOpen] = useState(false)
  const cur = vibes ? pick || auto : null
  useEffect(() => { setOpen(false) }, [uri])
  if (!cur && !onNudge) return null
  return (
    <div className={`vibetag${open ? ' open' : ''}${cur ? '' : ' plain'}`}>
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

// Big synced lyrics. It checks the song position ten times a second but only
// re-renders when the line changes, so it stays light.
export function Lyrics({ p, edit, offsetMs = 0, vibeOn = true }) {
  const [ly, setLy] = useState(null)
  const [state, setState] = useState({ lines: null, i: -1, prev: -1, at: 0 })
  const [pick, setPickState] = useState(null)
  const [nudge, setNudgeState] = useState(0)
  const pRef = useRef(p)
  pRef.current = p
  const auto = useVibe(p.track, ly, vibeOn)

  useEffect(() => {
    let live = true
    setLy(null)
    setPickState(p.track ? getPick(p.track.uri) : null)
    setNudgeState(p.track ? getNudge(p.track.uri) : 0)
    getLyrics(p.track).then((r) => live && setLy(r))
    return () => { live = false }
  }, [p.track?.uri])

  // Fetch the next song's lyrics while this one plays, so they're there from its
  // first word. (Not right away: while you're skipping, it isn't the next one.)
  useEffect(() => {
    if (!p.upcoming?.duration) return
    const id = setTimeout(() => getLyrics(p.upcoming), 5000)
    return () => clearTimeout(id)
  }, [p.upcoming?.uri])

  // While the words pop in one by one there is nothing to read ahead, so lines
  // only change on time; with the faint line behind, they come a little early.
  const ghost = !edit
  const lines = useMemo(() => (ly?.lines.length ? showTimes(ly.lines) : []), [ly])
  const now = useCallback(() => pRef.current.positionNow() + offsetMs + nudge, [offsetMs, nudge])
  // Changes whenever Spotify reports a new position (pause, seek, resume…).
  const wake = `${p.at}${p.paused}`

  useEffect(() => {
    if (!lines.length) return
    const tick = () => {
      const pos = now()
      const i = lineAt(lines, pos + 60, ghost)
      setState((s) => {
        if (s.lines !== lines) return { lines, i, prev: -1, at: pos } // another song
        return s.i === i || (i === s.i - 1 && pos > lines[s.i].time - BACK) ? s : { lines, i, prev: s.i, at: pos }
      })
    }
    tick()
    const id = setInterval(tick, 100)
    return () => clearInterval(id)
  }, [lines, now, wake, ghost])

  // The guess is for the current song only once it has caught up; until then
  // the last song's look stays on.
  const autoNow = auto && auto.uri === p.track?.uri ? auto.vibe : null
  const vibe = vibeOn ? (pick || auto?.vibe || null) : null
  const colors = vibe ? vibeColors(vibe, auto?.art) : null
  const vstyle = colors ? { '--ly-main': colors.main, '--ly-key': colors.key, '--ly-glow': colors.glow, '--ly-dim': colors.dim } : undefined
  const cls = `lyrics${edit ? ' edit' : ''}${vibe ? ` vb v-${vibe}` : ''}`
  const tag = p.track && (
    <VibeTag uri={p.track.uri} auto={autoNow} pick={pick} vibes={vibeOn} nudge={nudge}
      onPick={(k) => { setPick(p.track.uri, k); setPickState(k) }}
      onNudge={ly?.lines.length ? (ms) => { setNudge(p.track.uri, ms); setNudgeState(ms) } : null} />
  )

  if (!p.track) return <section className="lyrics" />
  if (!ly) return <section className={cls} style={vstyle}>{tag}<p className="next">Finding lyrics…</p></section>
  if (!ly.lines.length) {
    return <section className={cls} style={vstyle}>{tag}<p className="next">{ly.plain ? 'Only unsynced lyrics found for this song' : 'No lyrics found for this song'}</p></section>
  }

  // Until the first look at a new song's lines, the last song's place in them means nothing.
  const { i, prev, at } = state.lines === lines ? state : { i: -1, prev: -1, at: 0 }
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
      <div className={`curwrap${cur?.at ? ' timed' : ''}`}>
        {prevText && <Line key={`o${prev}`} text={prevText} delays={[]} out />}
        {cur?.at
          ? <SungLine key={`c${i}`} line={cur} now={now} wake={wake} ghost={ghost} lead={vibe ? LEAD[vibe] : 80} />
          : <Line key={`c${i}`} text={text} delays={delays} />}
      </div>
      <p className="next" key={`n${i}`}>{nextLine?.text || ''}</p>
    </section>
  )
}
