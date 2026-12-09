import { useEffect, useState } from 'react'
import { getLyrics, lineAt } from '../lyrics.js'
import { useTick } from '../util.js'

// Big synced lyrics. In "edit" style the words pop in one by one, like lyric edits.
export function Lyrics({ p, edit, offsetMs = 0 }) {
  const [ly, setLy] = useState(null)
  useEffect(() => {
    let live = true
    setLy(null)
    getLyrics(p.track).then((r) => live && setLy(r))
    return () => { live = false }
  }, [p.track?.uri])
  useTick()

  if (!p.track) return <section className="lyrics" />
  if (!ly) return <section className="lyrics"><p className="next">Finding lyrics…</p></section>
  if (!ly.lines.length) {
    return <section className="lyrics"><p className="next">{ly.plain ? 'Only unsynced lyrics found for this song' : 'No lyrics found for this song'}</p></section>
  }
  const pos = p.positionNow() + offsetMs
  const i = lineAt(ly.lines, pos)
  const cur = i >= 0 ? ly.lines[i] : null
  const nextLine = ly.lines[i + 1]
  const text = cur?.text || '♪'
  const words = text.split(/\s+/)
  const span = Math.min(((nextLine?.time ?? (cur?.time ?? 0) + 4000) - (cur?.time ?? 0)) * 0.6, 2600)
  const per = span / Math.max(1, words.length)
  return (
    <section className="lyrics" aria-live="polite">
      <p className="prev">{i > 0 ? ly.lines[i - 1].text : ''}</p>
      <p className="cur" key={i}>
        {words.map((w, k) => {
          const cls = ['w']
          if (words.length > 2 && k % 3 === 1) cls.push('s')
          if (k === words.length - 1 && words.length > 1) cls.push('k')
          if (!edit || !cur || pos >= cur.time + k * per - 40) cls.push('in')
          return <span key={k} className={cls.join(' ')}>{w}</span>
        })}
      </p>
      <p className="next">{nextLine?.text || ''}</p>
    </section>
  )
}
