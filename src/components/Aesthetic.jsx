import { useCallback, useRef, useState } from 'react'
import { BgArt } from './BgArt.jsx'
import { Clock } from './Clock.jsx'
import { Buttons, ConnBadge, Progress } from './Controls.jsx'
import { Icon } from './Icons.jsx'
import { Lyrics } from './Lyrics.jsx'
import { Queue } from './Queue.jsx'
import { VideoBg } from './VideoBg.jsx'
import { hasYoutubeKey } from '../youtube.js'
import { useStays } from '../sideList.js'

export function Aesthetic({ p, set, setSet, liked, toggleLike, openSettings, toFocus, toLyrics, queueProps, windowShown, flipSongs, editingBar }) {
  // Video layout on/off. While the next song's video is being found or loaded,
  // keep the layout as it is, so it doesn't jump back and forth between songs.
  const [mvOn, setMvOn] = useState(false)
  const onVideoStatus = useCallback((st) => {
    if (st === 'playing') setMvOn(true)
    else if (st === 'none') setMvOn(false)
  }, [])
  const cardRef = useRef(null)
  const raf = useRef(0)
  // While the window is minimized or hidden, nobody sees the video: let the
  // YouTube player go (it is the biggest memory user) and bring it back on return.
  const useVideo = set.video && hasYoutubeKey() && windowShown
  const mv = useVideo && mvOn
  const t = p.track
  const songsThere = useStays(set.songs)

  // Tilt the album card toward the mouse without re-rendering anything.
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(() => {
      const el = cardRef.current
      if (el) el.style.transform = `rotateY(${x * 30}deg) rotateX(${-y * 20}deg)`
    })
  }
  const onLeave = () => { cancelAnimationFrame(raf.current); if (cardRef.current) cardRef.current.style.transform = '' }

  return (
    <>
      <BgArt src={t?.thumb || t?.image} />
      {useVideo && <VideoBg p={p} offsetSec={set.videoOffset} onStatus={onVideoStatus} sharp={set.videoSharp} />}
      {mv && <div className="mvshade" />}
      {set.glow && <div className="glow" />}
      <main id="aes" className={`${mv ? 'mvon' : ''}${set.songs ? '' : ' nosongs'}${set.lyrics ? '' : ' nolyrics'}`} aria-label="Aesthetic mode">
        <div className="top">
          <Clock />
          {/* The buttons show for a moment, also after hiding the songs, then only with the mouse at the top. */}
          <div className="tools" key={set.songs}>
            <ConnBadge p={p} output={set.output} />
            {!set.songs && <button className="chip" onClick={flipSongs}>Songs · H</button>}
            <button className="chip" onClick={toLyrics}>Lyrics · K</button>
            <button className="chip" onClick={toFocus}>Focus mode · F</button>
            <button className="chip" onClick={openSettings}>Style</button>
          </div>
        </div>
        {/* It stays big while there is no song yet, because then you have to pick one. */}
        {songsThere && <Queue p={p} covers {...queueProps} float={{ shrink: set.songsShrink, hold: !t || editingBar, leaving: !set.songs, onHide: flipSongs }} />}
        <section className="stage" onPointerMove={onMove} onPointerLeave={onLeave}>
          {t ? (
            <div className="card" ref={cardRef}>
              <img src={t.cover || t.image} alt="" />
              <b>{t.name}</b><span>{t.artists}</span>
            </div>
          ) : (
            <div className="card empty"><b>Nothing playing</b><span>{set.songs ? 'Pick a playlist on the left' : 'Press L to pick something'}</span></div>
          )}
        </section>
        {set.lyrics ? <Lyrics p={p} edit={mv || set.editStyle} vibeOn={set.vibe} offsetMs={-set.lyricsDelay * 1000} /> : <section className="lyrics" />}
        <div className="bar">
          <Buttons p={p} modes />
          <div className="mid">
            {t?.image ? <img src={t.small || t.image} alt="" /> : <i />}
            <div><b>{t ? `${t.name} · ${t.artists}` : 'Not playing'}</b><Progress p={p} /></div>
          </div>
          <div className="right">
            <button className={`like${liked ? ' on' : ''}`} onClick={toggleLike} aria-label="Like" disabled={!t}><Icon name="heart" /></button>
            <button onClick={() => setSet((s) => ({ ...s, lyrics: !s.lyrics }))} aria-label="Show or hide lyrics"><Icon name="lyrics" /></button>
            <Icon name="vol" />
            <input type="range" min="0" max="100" value={p.volume} style={{ '--p': `${p.volume}%` }} aria-label="Volume" onChange={(e) => p.setVol(+e.target.value)} />
          </div>
        </div>
      </main>
    </>
  )
}
