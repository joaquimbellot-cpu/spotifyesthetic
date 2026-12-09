import { memo, useEffect, useRef, useState } from 'react'
import { getLyrics, lineAt } from '../lyrics.js'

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

// Big synced lyrics. It checks the song position ten times a second but only
// re-renders when the line changes, so it stays light.
export function Lyrics({ p, edit, offsetMs = 0 }) {
  const [ly, setLy] = useState(null)
  const [state, setState] = useState({ i: -2, at: 0 })
  const pRef = useRef(p)
  pRef.current = p

  useEffect(() => {
    let live = true
    setLy(null)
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

  if (!p.track) return <section className="lyrics" />
  if (!ly) return <section className="lyrics"><p className="next">Finding lyrics…</p></section>
  if (!ly.lines.length) {
    return <section className="lyrics"><p className="next">{ly.plain ? 'Only unsynced lyrics found for this song' : 'No lyrics found for this song'}</p></section>
  }

  const { i, prev, at } = state
  const lines = ly.lines
  const cur = lines[i]
  const nextLine = lines[i + 1]
  const text = cur?.text || '♪'
  const n = text.split(/\s+/).filter(Boolean).length
  // Spread the words over part of the line in edit style; a quick ripple otherwise.
  const lineLen = (nextLine?.time ?? (cur?.time ?? 0) + 4000) - (cur?.time ?? 0)
  const spread = edit ? Math.min(lineLen * 0.55, 2400) : Math.min(n * 45, 400)
  const late = cur ? Math.max(0, at - cur.time) : 0
  const delays = Array.from({ length: n }, (_, k) => Math.max(0, (k / Math.max(1, n)) * spread - late))
  const prevText = prev >= 0 && prev !== i ? lines[prev]?.text : null

  return (
    <section className={`lyrics${edit ? ' edit' : ''}`} aria-live="polite">
      <p className="prev" key={`p${i}`}>{i > 0 ? lines[i - 1].text : ''}</p>
      <div className="curwrap">
        {prevText && <Line key={`o${prev}`} text={prevText} delays={[]} out />}
        <Line key={`c${i}`} text={text} delays={delays} />
      </div>
      <p className="next" key={`n${i}`}>{nextLine?.text || ''}</p>
    </section>
  )
}
