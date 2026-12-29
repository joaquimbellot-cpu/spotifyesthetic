import { useTick } from '../util.js'

// `colour`: the song's, or nothing for the one picked under Style.
export function Clock({ small, colour }) {
  useTick(1000)
  const d = new Date()
  const time = `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`
  if (small) return <div className="ftime">{time}</div>
  return (
    <div className="clock" style={colour ? { '--clock': colour } : undefined}>
      <small>{d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</small>
      <b>{time}</b>
    </div>
  )
}
