import { useTick } from '../util.js'

export function Clock({ small }) {
  useTick(1000)
  const d = new Date()
  const time = `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`
  if (small) return <div className="ftime">{time}</div>
  return (
    <div className="clock">
      <small>{d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</small>
      <b>{time}</b>
    </div>
  )
}
