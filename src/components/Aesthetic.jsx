import { useCallback, useEffect, useRef, useState } from 'react'
import { BigArt } from './BigArt.jsx'
import { Clock } from './Clock.jsx'
import { ColourBg } from './ColourBg.jsx'
import { Buttons, ConnBadge, Progress } from './Controls.jsx'
import { Glide } from './Glide.jsx'
import { Icon } from './Icons.jsx'
import { Lyrics } from './Lyrics.jsx'
import { Queue } from './Queue.jsx'
import { VideoBg } from './VideoBg.jsx'
import { hasYoutubeKey } from '../youtube.js'
import { useStays } from '../sideList.js'
import { RINGS } from './Settings.jsx'

// One of the buttons at the top. Its key is in the tooltip.
const Tool = ({ icon, name, hint, onClick }) => <button className="tool" onClick={onClick} title={hint} aria-label={name}><Icon name={icon} /><span>{name}</span></button>

// The last song's colours, to start from when you come back from another screen.
let lastTone = null

export function Aesthetic({ p, set, setSet, liked, toggleLike, openSettings, toFocus, toLyrics, queueProps, windowShown, flipSongs, editingBar }) {
  // Video layout on/off. While the next song's video is being found or loaded,
  // keep the layout as it is, so it doesn't jump back and forth between songs.
  const [mvOn, setMvOn] = useState(false)
  const onVideoStatus = useCallback((st) => {
    if (st === 'playing') setMvOn(true)
    else if (st === 'none') setMvOn(false)
  }, [])
  // The glow at the edge is the start of the background's colour. A black and
  // white cover has no accent of its own, so everything else takes it too.
  const [tone, setTone] = useState(lastTone)
  const onTone = useCallback((x) => { lastTone = x; setTone(x) }, [])
  const glow = tone ? { '--acc': tone.glow } : undefined
  const cardRef = useRef(null)
  const raf = useRef(0)
  // While the window is minimized or hidden, nobody sees the video: let the
  // YouTube player go (it is the biggest memory user) and bring it back on return.
  const useVideo = set.video && hasYoutubeKey() && windowShown
  const mv = useVideo && mvOn
  const t = p.track
  // The cover in a wide window with black around it. A music video fills the screen already.
  const big = Boolean(set.bigArt && !mv && t?.image)
  // The songs at the side: gone completely while the cover is big.
  const side = set.songs && !big
  const songsThere = useStays(side)
  // The words on the big cover have a switch of their own.
  const bigWords = set.bigLyrics ?? set.lyrics, words = big ? bigWords : set.lyrics
  const ringAt = Math.max(0, RINGS.findIndex(([k]) => k === set.ring))
  const setBig = (bigArt) => { onLeave(); setSet((s) => ({ ...s, bigArt })) }
  // On the words of the big cover a click makes it small again too, as everywhere on the picture.
  // (Not while their style menu is open: a click beside one of its buttons may land on them.)
  const onWords = (e) => { if (e.target.closest('.lyrics') && !e.target.closest('button') && !e.currentTarget.querySelector('.vibetag.open')) setBig(false) }

  // The next song's pictures are fetched while this one plays, so they're there
  // as soon as it starts. (Not right away: while you're skipping, it isn't the
  // next one.) Held, not decoded, until the ones after them are fetched.
  const ahead = useRef([])
  const next = windowShown ? p.upcoming?.uri : null
  useEffect(() => {
    const u = p.upcoming
    if (!next || !u) return
    const id = setTimeout(() => {
      // Asked for the same way as they will be: the background reads its pixels.
      ahead.current = [[u.thumb || u.image, 'anonymous'], [u.cover || u.image], [set.bigArt && u.image],
        // The bar's small one last: it is often the same picture as the background's,
        // and the one asked for last is the one the page has at hand.
        [u.small || u.image]]
        .filter(([url]) => url).map(([url, cors]) => Object.assign(new Image(), cors && { crossOrigin: cors }, { src: url }))
    }, 5000)
    return () => clearTimeout(id)
  }, [t?.uri, next, set.bigArt])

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
      <ColourBg src={t?.thumb || t?.image} tint={set.clock} onTone={onTone} />
      {useVideo && <VideoBg p={p} offsetSec={set.videoOffset} onStatus={onVideoStatus} sharp={set.videoSharp} />}
      {mv && <div className="mvshade" />}
      <BigArt src={t?.image} open={big} card={cardRef} light={tone?.light} words={bigWords} />
      {set.glow && !big && <div className={`glow${tone?.many ? ' many' : ''}${mv ? '' : ' calm'}`} style={glow} />}
      <main id="aes" className={`${mv ? 'mvon' : ''}${set.songs ? '' : ' nosongs'}${set.lyrics ? '' : ' nolyrics'}${big ? ' big' : ''}`} aria-label="Aesthetic mode" style={tone?.own ? undefined : glow} onClick={big ? onWords : undefined}>
        <div className="top">
          <Clock colour={set.clockSong ? tone?.clock : undefined} />
          {/* The buttons show for a moment, also after hiding the songs, then only with the mouse at the top. */}
          <div className="tools" key={set.songs}>
            <ConnBadge p={p} output={set.output} />
            <div className="toolbar">
              {!set.songs && !big && <Tool icon="songs" name="Songs" hint="Bring the songs back (H)" onClick={flipSongs} />}
              <Tool icon="mic" name="Lyrics" hint="Only the lyrics (K)" onClick={toLyrics} />
              <Tool icon="focus" name="Focus" hint="Focus mode (F)" onClick={toFocus} />
              <Tool icon="tune" name="Style" hint="Style and settings" onClick={openSettings} />
            </div>
          </div>
        </div>
        {/* It stays big while there is no song yet, because then you have to pick one. */}
        {songsThere && <Queue p={p} covers {...queueProps} float={{ shrink: set.songsShrink, hold: !t || editingBar, leaving: !side, onHide: flipSongs }} />}
        <section className="stage" onPointerMove={big ? undefined : onMove} onPointerLeave={onLeave}>
          {t ? (
            <div className="card" ref={cardRef} role="button" tabIndex={big ? -1 : 0} aria-label="Make the cover big" title="Make the cover big"
              onClick={() => setBig(true)} onKeyDown={(e) => { if (e.key === 'Enter') setBig(true) }}>
              <img src={t.cover || t.image} alt="" />
              <b>{t.name}</b><span>{t.artists}</span>
            </div>
          ) : (
            <div className="card empty"><b>Nothing playing</b><span>{set.songs ? 'Pick a playlist on the left' : 'Press L to pick something'}</span></div>
          )}
          {big && <button className="unbig" onClick={() => setBig(false)} aria-label="Make the cover small again" title="Make the cover small again (Esc)" />}
        </section>
        {words ? <Lyrics p={p} edit={mv || set.editStyle} vibeOn={set.vibe} offsetMs={-set.lyricsDelay * 1000} /> : <section className="lyrics" />}
        <Glide big={big}>
          <Buttons p={p} modes />
          <div className="mid">
            {t?.image ? <img src={t.small || t.image} alt="" /> : <i />}
            <div><b>{!t ? 'Not playing' : big ? t.name : `${t.name} · ${t.artists}`}</b>{big && <small>{t.artists}</small>}<Progress p={p} /></div>
          </div>
          <div className="right">
            <button className={`like${liked ? ' on' : ''}`} onClick={toggleLike} aria-label="Like" disabled={!t}><Icon name="heart" /></button>
            <button onClick={() => setSet((s) => ({ ...s, [big ? 'bigLyrics' : 'lyrics']: !words }))} aria-label="Show or hide lyrics" aria-pressed={words} title={words ? 'Hide the lyrics' : 'Show the lyrics'}><Icon name="lyrics" /></button>
            {big && <button className={ringAt ? 'on' : ''} onClick={() => setSet((s) => ({ ...s, ring: RINGS[(ringAt + 1) % RINGS.length][0] }))} aria-label="Ring of light" title={`Ring of light: ${RINGS[ringAt][1]}`}><Icon name="ring" /></button>}
            <Icon name="vol" />
            <input type="range" min="0" max="100" value={p.volume} style={{ '--p': `${p.volume}%` }} aria-label="Volume" onChange={(e) => p.setVol(+e.target.value)} />
          </div>
        </Glide>
      </main>
      {set.ring !== 'off' && <div className={`ringlight ${set.ring}`} style={glow} aria-hidden="true" />}
    </>
  )
}
