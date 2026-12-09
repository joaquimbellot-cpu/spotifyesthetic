import { Icon } from './Icons.jsx'
import { fmt, useTick } from '../util.js'

export function Buttons({ p }) {
  return (
    <div className="ctl">
      <button onClick={p.prev} aria-label="Previous"><Icon name="prev" /></button>
      <button onClick={p.toggle} className="pp" aria-label={p.paused ? 'Play' : 'Pause'}><Icon name={p.paused ? 'play' : 'pause'} /></button>
      <button onClick={p.next} aria-label="Next"><Icon name="next" /></button>
    </div>
  )
}

export function Progress({ p }) {
  useTick(250)
  const d = p.track?.duration || 1
  const pos = p.positionNow()
  const pct = (pos / d) * 100
  return (
    <div className="prog">
      <span>{fmt(pos)}</span>
      <input type="range" min="0" max="1000" value={Math.round(pct * 10)} style={{ '--p': `${pct}%` }}
        aria-label="Seek" onChange={(e) => p.seek((e.target.value / 1000) * d)} />
      <span>{fmt(d)}</span>
    </div>
  )
}

export function Line({ p }) {
  useTick(500)
  const pct = p.track ? (p.positionNow() / p.track.duration) * 100 : 0
  return <div className="fline"><i style={{ width: `${pct}%` }} /></div>
}
