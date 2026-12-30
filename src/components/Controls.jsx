import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'
import { fmt, useTick } from '../util.js'

const REPEAT = { off: 'Repeat is off', context: 'Repeating the playlist or album', track: 'Repeating this song' }

export function Shuffle({ p }) {
  return <button onClick={p.toggleShuffle} className={`mode${p.shuffle ? ' on' : ''}`} aria-label="Shuffle" aria-pressed={p.shuffle} title={p.shuffle ? 'Shuffle is on' : 'Shuffle is off'} disabled={!p.track}><Icon name="shuffle" /></button>
}

export function Repeat({ p }) {
  return (
    <button onClick={p.cycleRepeat} className={`mode${p.repeat !== 'off' ? ' on' : ''}`} aria-label={REPEAT[p.repeat]} title={REPEAT[p.repeat]} disabled={!p.track}>
      <Icon name="repeat" />{p.repeat === 'track' && <i aria-hidden="true">1</i>}
    </button>
  )
}

// `modes` adds shuffle and repeat.
export function Buttons({ p, modes, className = '' }) {
  return (
    <div className={`ctl ${className}`}>
      {modes && <Shuffle p={p} />}
      <button onClick={p.prev} aria-label="Previous"><Icon name="prev" /></button>
      <button onClick={p.toggle} className="pp" aria-label={p.paused ? 'Play' : 'Pause'}><Icon name={p.paused ? 'play' : 'pause'} /></button>
      <button onClick={p.next} aria-label="Next" title={p.upcoming?.name ? `Next: ${p.upcoming.name}` : undefined}><Icon name="next" /></button>
      {modes && <Repeat p={p} />}
    </div>
  )
}

// `hidden`: nobody can see the bar, so it isn't moved along. It catches up as soon as it shows again.
export function Progress({ p, hidden }) {
  useTick(hidden ? null : 250)
  const d = p.track?.duration || 1
  // While you drag, only the slider moves; the music jumps once, where you let go.
  const [drag, setDrag] = useState(null)
  const bar = useRef(null)
  const seek = useRef(null)
  // The song a press on the slider began in. If another one starts while you hold, the rest of that drag means nothing.
  const held = useRef(null)
  const stale = () => held.current !== null && held.current !== p.track?.uri
  seek.current = (v) => {
    const old = stale()
    held.current = null
    setDrag(null)
    if (p.track && !old) p.seek((v / 1000) * d)
  }
  useEffect(() => {
    const el = bar.current
    const done = () => seek.current(+el.value) // the browser's own "change": when the slider is let go
    el.addEventListener('change', done)
    return () => el.removeEventListener('change', done)
  }, [])
  useEffect(() => { setDrag(null) }, [p.track?.uri])
  const pos = drag === null ? p.positionNow() : (drag / 1000) * d
  const pct = (pos / d) * 100
  return (
    <div className="prog">
      <span>{fmt(pos)}</span>
      <input ref={bar} type="range" min="0" max="1000" value={Math.round(pct * 10)} style={{ '--p': `${pct}%` }}
        aria-label="Seek" onPointerDown={() => { held.current = p.track?.uri }} onKeyDown={() => { held.current = null }}
        onChange={(e) => { if (!stale()) setDrag(+e.target.value) }} />
      <span>{fmt(d)}</span>
    </div>
  )
}

// Scaled, not sized: a new width would lay the page out again on every tick.
export function Line({ p }) {
  useTick(500)
  const pct = p.track ? (p.positionNow() / p.track.duration) * 100 : 0
  return <div className="fline"><i style={{ transform: `scaleX(${pct / 100})` }} /></div>
}

// Shows while the in-app player is connecting to Spotify, with a way to retry.
export function ConnBadge({ p, output }) {
  if (output !== 'app' || p.inAppFailed || p.connection === 'ready') return null
  const failed = p.connection === 'failed'
  return (
    <span className={`conn${failed ? ' bad' : ''}`} role="status">
      <i aria-hidden="true" />
      {failed ? "Can't reach Spotify yet" : 'Connecting to Spotify…'}
      {failed && <button className="link" onClick={p.reconnect}>Retry</button>}
    </span>
  )
}
