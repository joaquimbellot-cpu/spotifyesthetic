import { useEffect, useMemo, useRef, useState } from 'react'
import { LyricStage } from './LyricStage.jsx'
import { Night } from './Night.jsx'
import { Step, Toggle } from './Settings.jsx'
import { BACKGROUNDS, FONTS, LYRIC_DEFAULTS, STYLES, lookFor } from '../lyricStyles.js'
import { buildSong } from '../sung.js'
import { hasYoutubeKey } from '../youtube.js'

const TABS = [['style', 'Style'], ['text', 'Text'], ['colour', 'Colours'], ['timing', 'Timing']]
const COLOURS = ['#ffffff', '#14120e', '#ffe45c', '#ff9f43', '#ff4d4d', '#ff7ac6', '#b18cff', '#5b9bff', '#4be3c1', '#c6ff3a']

// What the little previews sing. When you point at one, it plays.
const DEMO = buildSong([
  { time: 0, end: 1500, text: 'turn it up louder', at: [100, 450, 750, 1000] },
  { time: 1900, end: 4100, text: 'let every word shine', at: [0, 450, 950, 1450] },
])
const LOOP = 4700
const STILL = 4000

function Tile({ st, set, art, on, pick }) {
  const [play, setPlay] = useState(false)
  const from = useRef(0)
  const now = useMemo(() => (play ? () => (performance.now() - from.current) % LOOP : () => STILL), [play])
  // The style's own look, or your colours when you've picked some.
  const look = useMemo(() => lookFor(st, set, art), [st, set.lyText, set.lyKey, set.lyBg, set.lyBgColour, art])
  const go = () => { from.current = performance.now(); setPlay(true) }
  return (
    <button className={`lytile${on ? ' on' : ''}`} aria-pressed={on} title={st.about} onClick={pick}
      onPointerEnter={go} onPointerLeave={() => setPlay(false)} onFocus={go} onBlur={() => setPlay(false)}>
      <span className={`lythumb b-${look.bg}`} style={{ '--t': look.text, '--c1': look.alt, '--c2': look.key, ...(look.colour ? { background: look.colour } : null) }}>
        {look.bg === 'night' && <Night still />}
        <LyricStage style={st} song={DEMO} now={now} wake={play} look={look} size={st.tile || 100} font={FONTS.find((f) => f.id === set.lyFont)} textCase={set.lyCase} still={!play} />
      </span>
      <b>{st.name}</b>
    </button>
  )
}

function Swatches({ label, value, auto, onPick }) {
  const own = value && !COLOURS.includes(value)
  return (
    <div className="lysw" role="group" aria-label={label}>
      <button className={`auto${value ? '' : ' on'}`} aria-pressed={!value} onClick={() => onPick(null)} style={{ '--c': auto }}>Auto</button>
      {COLOURS.map((c) => <button key={c} className={c === value ? 'on' : ''} aria-pressed={c === value} style={{ '--c': c }} onClick={() => onPick(c)} aria-label={`${label} ${c}`} />)}
      <label className={`pick${own ? ' on' : ''}`} title="Pick any colour" style={own ? { '--c': value } : undefined}>
        <input type="color" value={value || auto} onChange={(e) => onPick(e.target.value)} aria-label={`${label}: pick any colour`} />
      </label>
    </div>
  )
}

export function LyricStylePanel({ set, setSet, close, art, style, look, vibe, timed, nudge, onNudge }) {
  const [tab, setTab] = useState('style')
  const put = (x) => setSet((s) => ({ ...s, ...x }))
  const flip = (k) => () => setSet((s) => ({ ...s, [k]: !s[k] }))
  const auto = set.lyStyle === 'auto'
  // The colours the style would use by itself, shown on the "Auto" buttons.
  const own = useMemo(() => lookFor(style, { ...set, lyText: null, lyKey: null }, art), [style, set.lyBg, set.lyBgColour, art])
  const list = useRef(null)
  useEffect(() => {
    list.current.scrollTop = 0
    list.current.querySelector('.lytile.on')?.scrollIntoView({ block: 'nearest' })
  }, [tab])
  const keys = (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!d) return
    e.preventDefault(); e.stopPropagation()
    const next = TABS[(TABS.findIndex(([id]) => id === tab) + d + TABS.length) % TABS.length][0]
    setTab(next)
    e.currentTarget.querySelector(`#lytab-${next}`)?.focus()
  }
  const changed = ['lySize', 'lyFont', 'lyCase', 'lyText', 'lyKey', 'lyBg', 'lyBgColour'].some((k) => set[k] !== LYRIC_DEFAULTS[k])
  return (
    <aside className="lypanel" aria-label="Lyric style">
      <header>
        <div className="lytabs" role="tablist" aria-label="Lyric settings" onKeyDown={keys}>
          {TABS.map(([id, name]) => <button key={id} id={`lytab-${id}`} role="tab" aria-selected={tab === id} aria-controls="lytabbody" tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>{name}</button>)}
        </div>
        <button className="x" onClick={close} aria-label="Close" title="Close (S)">✕</button>
      </header>
      <div className="lybody" id="lytabbody" role="tabpanel" aria-labelledby={`lytab-${tab}`} ref={list}>
        {tab === 'style' && (
          <>
            <button className={`lyauto${auto ? ' on' : ''}`} aria-pressed={auto} onClick={() => put({ lyStyle: 'auto' })}>
              <b>Match each song</b>
              <span>{auto && vibe ? `${vibe} song, so: ${style.name}` : 'Picks the style that suits the song’s mood'}</span>
            </button>
            <div className="lytiles">
              {STYLES.map((st) => <Tile key={st.id} st={st} set={set} art={art} on={!auto && st.id === style.id} pick={() => put({ lyStyle: st.id })} />)}
            </div>
          </>
        )}
        {tab === 'text' && (
          <>
            <h4>Size</h4>
            <div className="lysize">
              <input type="range" min="60" max="150" step="5" value={set.lySize} style={{ '--p': `${((set.lySize - 60) / 90) * 100}%` }} aria-label="Lyrics size" onChange={(e) => put({ lySize: +e.target.value })} />
              <b>{set.lySize}%</b>
            </div>
            {style.full && set.lySize > 100 && <p className="muted">{style.name} already fills the screen at 100%, so it can’t get any bigger.</p>}
            <h4>Font</h4>
            <div className="lyfonts">
              <button className={set.lyFont ? '' : 'on'} aria-pressed={!set.lyFont} onClick={() => put({ lyFont: null })} style={{ fontFamily: style.font }}>Aa<span>Style’s own</span></button>
              {FONTS.map((f) => (
                <button key={f.id} className={set.lyFont === f.id ? 'on' : ''} aria-pressed={set.lyFont === f.id} onClick={() => put({ lyFont: f.id })}
                  style={{ fontFamily: f.id, fontWeight: f.w, fontStyle: f.italic ? 'italic' : 'normal' }}>Aa<span>{f.name}</span></button>
              ))}
            </div>
            <h4>Letters</h4>
            <div className="seg wide">
              {[[null, 'Style’s own'], ['none', 'As written'], ['lowercase', 'lowercase'], ['uppercase', 'CAPITALS']].map(([v, n]) => (
                <button key={n} className={set.lyCase === v ? 'on' : ''} aria-pressed={set.lyCase === v} onClick={() => put({ lyCase: v })}>{n}</button>
              ))}
            </div>
          </>
        )}
        {tab === 'colour' && (
          <>
            <h4>Words</h4>
            <Swatches label="Words colour" value={set.lyText} auto={own.text} onPick={(c) => put({ lyText: c })} />
            <h4>Highlight</h4>
            <Swatches label="Highlight colour" value={set.lyKey} auto={own.key} onPick={(c) => put({ lyKey: c })} />
            <h4>Background</h4>
            <div className="lybgs">
              <button className={set.lyBg ? '' : 'on'} aria-pressed={!set.lyBg} onClick={() => put({ lyBg: null })}>Style’s own</button>
              {BACKGROUNDS.filter((b) => b.id !== 'video' || hasYoutubeKey()).map((b) => (
                <button key={b.id} className={set.lyBg === b.id ? 'on' : ''} aria-pressed={set.lyBg === b.id} onClick={() => put({ lyBg: b.id })}>{b.name}</button>
              ))}
            </div>
            {set.lyBg === 'colour' && <Swatches label="Background colour" value={set.lyBgColour} auto={lookFor(style, { ...set, lyBgColour: null }, art).colour} onPick={(c) => put({ lyBgColour: c })} />}
            <p className="muted">Auto takes its colours from the album cover, so they change with every song.</p>
          </>
        )}
        {tab === 'timing' && (
          <>
            <p className="muted">{timed === null ? 'This song has no timed lyrics.' : timed ? 'This song comes with the moment of every word.' : 'This song doesn’t come with the moment of every word. The others are worked out from when each line starts, so they can be a little off.'}</p>
            {onNudge && (
              <div className="opt"><span>This song’s words</span>
                <span className="step">
                  <button onClick={() => onNudge(nudge + 100)} title="The words come too late">Earlier</button>
                  <b className="by">{nudge ? `${(Math.abs(nudge) / 1000).toFixed(1)} s ${nudge > 0 ? 'earlier' : 'later'}` : 'On time'}</b>
                  <button onClick={() => onNudge(nudge - 100)} title="The words come too early">Later</button>
                </span>
              </div>
            )}
            <Step label="All songs, for wireless headphones" k="lyricsDelay" by={0.1} set={set} setSet={setSet} earlier="Lyrics earlier" later="Lyrics later" />
            <p className="muted">The timing goes back to zero every time you open the app.</p>
            <Toggle label="Always show the song’s name" on={set.lyTitle} onClick={flip('lyTitle')} />
            <Toggle label="Keep the screen on while music plays" on={set.lyAwake} onClick={flip('lyAwake')} />
          </>
        )}
        {(tab === 'text' || tab === 'colour') && changed && (
          <p><button className="chip" onClick={() => put(Object.fromEntries(['lySize', 'lyFont', 'lyCase', 'lyText', 'lyKey', 'lyBg', 'lyBgColour'].map((k) => [k, LYRIC_DEFAULTS[k]])))}>Back to the style’s own look</button></p>
        )}
      </div>
    </aside>
  )
}
