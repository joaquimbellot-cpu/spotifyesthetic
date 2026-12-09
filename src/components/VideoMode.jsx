import { useEffect, useRef, useState } from 'react'
import { Buttons, Progress } from './Controls.jsx'
import { Icon } from './Icons.jsx'
import { VideoBg } from './VideoBg.jsx'
import { getLyrics, lineAt } from '../lyrics.js'
import { hasYoutubeKey } from '../youtube.js'

// One small subtitle line, like captions on a video.
function Subtitle({ p }) {
  const [ly, setLy] = useState(null)
  const [i, setI] = useState(-1)
  const pRef = useRef(p)
  pRef.current = p
  useEffect(() => {
    let live = true
    setLy(null); setI(-1)
    getLyrics(p.track).then((r) => live && setLy(r))
    return () => { live = false }
  }, [p.track?.uri])
  useEffect(() => {
    if (!ly?.lines.length) return
    const id = setInterval(() => setI(lineAt(ly.lines, pRef.current.positionNow())), 150)
    return () => clearInterval(id)
  }, [ly])
  const text = ly?.lines[i]?.text
  if (!text) return null
  return <p className="vsub" key={i}>{text}</p>
}

// Video mode: the music video big and clear, with controls that fade away.
export function VideoMode({ p, set, liked, toggleLike, onExit, openLib }) {
  const [status, setStatus] = useState(hasYoutubeKey() ? 'searching' : 'nokey')
  const [idle, setIdle] = useState(false)
  const [subs, setSubs] = useState(set.lyrics)
  const timer = useRef(0)
  const t = p.track

  const wake = () => {
    setIdle(false)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setIdle(true), 2500)
  }
  useEffect(() => { wake(); return () => clearTimeout(timer.current) }, [])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'c' || e.key === 'C') setSubs((s) => !s); wake() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <main id="vid" className={idle ? 'idle' : ''} onPointerMove={wake} onPointerDown={wake} aria-label="Video mode">
      {status !== 'nokey' && <VideoBg p={p} full offsetSec={set.videoOffset} onStatus={setStatus} />}
      {status !== 'found' && (
        <div className="vmsg">
          {t?.image && <img src={t.image} alt="" />}
          <p>
            {status === 'nokey' && 'Music videos need a YouTube key. Add it in the .env file (or under “Your keys” in the Aesthetic Player app), then restart.'}
            {status === 'searching' && 'Finding the music video…'}
            {status === 'none' && 'No music video found for this song.'}
          </p>
        </div>
      )}
      {subs && status === 'found' && <Subtitle p={p} />}
      <div className="vtop">
        <div className="vtitle"><b>{t?.name || 'Nothing playing'}</b><span>{t?.artists}</span></div>
        <div className="vtools">
          <button className="chip" onClick={() => setSubs((s) => !s)} aria-pressed={subs}>Lyrics · C</button>
          <button className="chip" onClick={openLib}>Browse · L</button>
          <button className="chip" onClick={onExit}>Exit video · V</button>
        </div>
      </div>
      <div className="vbar">
        <Buttons p={p} />
        <Progress p={p} />
        <button className={`like${liked ? ' on' : ''}`} onClick={toggleLike} aria-label="Like" disabled={!t}><Icon name="heart" /></button>
      </div>
    </main>
  )
}
