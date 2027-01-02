import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BgArt } from './BgArt.jsx'
import { Buttons, ConnBadge, Progress, Repeat, Shuffle } from './Controls.jsx'
import { Icon } from './Icons.jsx'
import { LyricStage } from './LyricStage.jsx'
import { LyricStylePanel } from './LyricStylePanel.jsx'
import { Night } from './Night.jsx'
import { Tool } from './Tool.jsx'
import { VideoBg } from './VideoBg.jsx'
import { loadCover } from '../cover.js'
import { AUTO, FONTS, lookFor, styleOf } from '../lyricStyles.js'
import { buildSong, useSung } from '../sung.js'
import { FAILED, useLyrics, useVibe } from '../useLyrics.js'
import { artOf, getPick, VIBES } from '../vibe.js'
import { hasYoutubeKey } from '../youtube.js'

const NO_LINES = []

// True once the mouse and keyboard have been still for a while.
function useIdle(ms) {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    let id
    const wake = () => { setIdle(false); clearTimeout(id); id = setTimeout(() => setIdle(true), ms) }
    const on = ['pointermove', 'pointerdown', 'keydown', 'focusin']
    wake()
    for (const e of on) window.addEventListener(e, wake)
    return () => { clearTimeout(id); for (const e of on) window.removeEventListener(e, wake) }
  }, [ms])
  return idle
}

// True with the mouse at the top of the screen, as high as in Aesthetic mode. Not
// with :hover, as there: a strip that feels the mouse would lie over words you can click.
function useAtTop() {
  const [top, setTop] = useState(false)
  useEffect(() => {
    const at = (e) => setTop(e.clientY < 96)
    const out = (e) => { if (e.pointerType === 'mouse') setTop(false) } // (a finger leaves after every tap)
    const page = document.documentElement
    window.addEventListener('pointermove', at); window.addEventListener('pointerdown', at); page.addEventListener('pointerleave', out)
    return () => { window.removeEventListener('pointermove', at); window.removeEventListener('pointerdown', at); page.removeEventListener('pointerleave', out) }
  }, [])
  return top
}

// Keeps the computer from turning the screen off while you're reading along.
function useScreenOn(on) {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return
    let lock = null, live = true
    // The browser drops it whenever the window is hidden, so ask again after.
    const get = () => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock.request('screen').then((l) => { if (live) { lock?.release(); lock = l } else l.release() }).catch(() => {})
    }
    get()
    document.addEventListener('visibilitychange', get)
    return () => { live = false; document.removeEventListener('visibilitychange', get); lock?.release().catch(() => {}) }
  }, [on])
}

function useFullscreen() {
  const [full, setFull] = useState(Boolean(document.fullscreenElement))
  useEffect(() => {
    const f = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', f)
    return () => document.removeEventListener('fullscreenchange', f)
  }, [])
  const ours = useRef(null) // our own request for full screen, which may still be on its way
  const flip = () => {
    if (document.fullscreenElement) { ours.current = null; document.exitFullscreen()?.catch?.(() => {}) }
    else ours.current = Promise.resolve(document.documentElement.requestFullscreen()).catch(() => {})
  }
  // The other screens have no button to leave it, so it ends with this one.
  useEffect(() => () => { ours.current?.then(() => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}) }) }, [])
  return [full, flip]
}

function useArt(url) {
  const [art, setArt] = useState(null)
  useEffect(() => loadCover(url, (img) => setArt(artOf(img)), () => setArt(null)), [url])
  return art
}

// The line being sung, for screen readers: the drawing itself is many loose words.
const WHOLE_LINE = { early: true, lead: 0 }
function Spoken({ song, now, wake }) {
  const { i } = useSung(song, now, wake, WHOLE_LINE)
  return <p className="sr" aria-live="polite">{song[i]?.text}</p>
}

// Only the lyrics, full screen. When the mouse rests everything else fades away,
// except three bubbles: back, play/pause and skip. The panel on the right
// changes how the words are shown.
export function LyricsMode({ p, set, setSet, panel, setPanel, leave, toFocus, toAes, liked, toggleLike, windowShown }) {
  const t = p.track
  const { ly, nudge, changeNudge } = useLyrics(p, set.lyStyle === 'auto')
  const pRef = useRef(p)
  pRef.current = p
  const offset = nudge - set.lyricsDelay * 1000
  const now = useCallback(() => pRef.current.positionNow() + offset, [offset])
  const wake = `${p.at}${p.paused}`
  const song = useMemo(() => (ly?.lines.length ? buildSong(ly.lines) : NO_LINES), [ly])
  // A click or tap that only wakes the buttons does nothing else: no jump to
  // that line, and no press on a button that was hidden under the finger.
  const asleep = useRef(false)
  const [waking, setWaking] = useState(false)
  const onSeek = useCallback((ms) => { if (!asleep.current) pRef.current.seek(Math.max(0, ms - offset)) }, [offset])

  const art = useArt(t?.thumb || t?.image)
  const auto = set.lyStyle === 'auto'
  const guess = useVibe(t, ly, auto)
  // Until the guess is for this song, the last shown look stays on: not the last
  // song's guess, which your own pick may have overruled.
  const shown = useRef(null)
  const vibe = auto ? (t && getPick(t.uri)) || (guess && guess.uri === t?.uri ? guess.vibe : shown.current) : null
  shown.current = vibe
  const style = styleOf(auto ? AUTO[vibe] : set.lyStyle)
  const look = useMemo(() => lookFor(style, set, art), [style, set.lyText, set.lyKey, set.lyBg, set.lyBgColour, art])
  const font = useMemo(() => FONTS.find((f) => f.id === set.lyFont), [set.lyFont])
  const title = useMemo(() => (t ? { name: t.name, artists: t.artists } : null), [t?.uri])

  const idle = useIdle(2600) && !panel && Boolean(t) && !p.paused
  const atTop = useAtTop()
  const onPress = (e) => {
    // (the mouse always brings the buttons at the top out before it can press one, a finger doesn't)
    const bar = e.pointerType !== 'mouse' && e.target.closest('.toolbar')
    asleep.current = idle || Boolean(bar && getComputedStyle(bar).opacity < 0.5)
    if (!asleep.current) return
    setWaking(true)
    const over = () => {
      window.removeEventListener('pointerup', over); window.removeEventListener('pointercancel', over)
      setTimeout(() => setWaking(false), 350) // (the click comes after the finger is up)
    }
    window.addEventListener('pointerup', over); window.addEventListener('pointercancel', over)
  }
  // The keyboard shouldn't work a button that can't be seen, and the space bar
  // should pause again, not press the bubble you reached with Tab a while ago.
  useEffect(() => { if (idle && document.activeElement?.closest('.lyui,.lykeep')) document.activeElement.blur() }, [idle])
  const [full, flipFull] = useFullscreen()
  useScreenOn(set.lyAwake && !p.paused && windowShown)

  const video = look.bg === 'video' && hasYoutubeKey() && windowShown
  let note = null
  if (!t) note = 'Nothing is playing. Press L to pick music.'
  else if (ly && !song.length) note = ly.plain ? null : ly.failed ? FAILED : 'No lyrics found for this song'

  return (
    <main id="lyr" className={`${idle ? 'idle' : waking ? 'waking' : ''}${panel ? ' withpanel' : ''}`} aria-label="Lyrics" onPointerDownCapture={onPress}>
      <div className={`lybg b-${look.bg}`} style={look.colour ? { background: look.colour, '--t': look.text } : undefined}>
        {!look.colour && <BgArt src={t?.thumb || t?.image} />}
        {look.bg === 'night' && <Night still={p.paused || !windowShown} />}
        {video && <VideoBg p={p} offsetSec={set.videoOffset} sharp={set.videoSharp} />}
        {look.bg === 'video' && <div className="lyshade" />}
      </div>

      <div className="lystage">
        {(song.length > 0 || (t && !ly)) && <LyricStage style={style} song={song} now={now} wake={wake} look={look} size={set.lySize} font={font} textCase={set.lyCase} title={title} still={p.paused || !windowShown} onSeek={onSeek} />}
        {ly?.plain && !song.length && (
          <div className="lyplain" style={{ color: look.text }}><p className="muted">These lyrics have no timing, so they can't follow the song.</p>{ly.plain}</div>
        )}
        {note && <p className="lynote" style={{ color: look.text }}>{note}</p>}
      </div>

      <div className={`lytop${atTop ? ' attop' : ''}`}>
        {(set.lyTitle || !idle) && t && <span className="lysong" style={idle ? { color: look.text } : undefined}><b>{t.name}</b> {t.artists}</span>}
        {/* As in Aesthetic mode: there for a moment, then only with the mouse at the top. */}
        <nav className="tools lyui">
          <ConnBadge p={p} output={set.output} />
          <div className="toolbar">
            <Tool icon="picture" name="Aesthetic" hint="Aesthetic mode" onClick={toAes} />
            <Tool icon="focus" name="Focus" hint="Focus mode (F)" onClick={toFocus} />
            <Tool icon="tune" name="Style" hint="How the words look (S)" aria-label="Lyric style" aria-expanded={panel} onClick={() => setPanel(!panel)} />
            <Tool icon={full ? 'unfull' : 'full'} name={full ? 'Leave full screen' : 'Full screen'} onClick={flipFull} />
            <button className="tool x" onClick={leave} aria-label="Close the lyrics screen" title="Close (Esc)"><Icon name="x" /></button>
          </div>
        </nav>
      </div>

      <div className="lybar lyui">
        <div className="ctl"><Shuffle p={p} /></div>
        <Progress p={p} hidden={idle} />
        <div className="ctl">
          <Repeat p={p} />
          <button className={`like${liked ? ' on' : ''}`} onClick={toggleLike} aria-label="Like" disabled={!t}><Icon name="heart" /></button>
        </div>
      </div>
      <Buttons p={p} className="lykeep" />

      {panel && (
        <LyricStylePanel set={set} setSet={setSet} close={() => setPanel(false)} art={art} style={style} look={look}
          vibe={vibe && VIBES[vibe]?.label} timed={song.some((l) => !l.rest) ? song.filter((l) => l.timed).length >= song.filter((l) => !l.rest).length * 0.9 : null}
          nudge={nudge} onNudge={song.length ? changeNudge : null} />
      )}
      <Spoken song={song} now={now} wake={wake} />
    </main>
  )
}
