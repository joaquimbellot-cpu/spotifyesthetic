import { useEffect, useRef, useState } from 'react'
import { findVideo, forgetVideo, knownVideo, loadYouTubeApi } from '../youtube.js'

// How long a new video may take to start before we give up on it for this song.
const START_TIMEOUT = 8000
// YouTube's player is black while it loads a video, and many videos open on a
// black frame: wait this long after it starts playing before fading it in.
const SHOW_DELAY = 350
// Matches the fade in styles.css (.ytbg): the old video fades out fully before
// the next one is loaded, so YouTube's black loading screen is never seen.
const FADE = 480
// A song that changes this soon after the last one means you're skipping through:
// wait a moment before searching, so songs you only pass don't use up the quota.
const SKIPPING = 1500
const SEARCH_WAIT = 600
// YouTube picks the video quality from the player's size: a full-screen player
// gets 1080p (or more), which takes a lot of memory to decode and keep. In
// "light" quality the player is laid out at 854×480, so YouTube sends 480p, and
// then scaled up to fill the screen. Behind the lyrics and the dark shade the
// difference is small; "sharp" keeps the full-size player.
const LIGHT_W = 854
const LIGHT_H = 480
// A seek that has to fill the buffer resumes that much behind the song, so the
// next try aims that far ahead (at most this much). If it still isn't in step,
// each further try waits twice as long, at most this long (but one that aimed
// too far is put back at once). Both in seconds.
const MAX_LEAD = 5
const MAX_WAIT = 30
// YouTube player error codes for a video that can't be played at all: 2 bad id,
// 100 removed or private, 101 and 150 embedding not allowed.
const PERMANENT_ERRORS = [2, 100, 101, 150]

// The song's music video, muted, playing in time with Spotify behind everything.
//
// One YouTube player is made once and reused for every song (a new player per
// song meant a new black YouTube frame each time the song changed). The video is
// only faded in once it is really playing; while it loads, or if YouTube can't
// play it, the blurred album cover behind it shows instead of a black screen.
//
// onStatus gets: 'searching', 'loading', 'playing' or 'none'.
export function VideoBg({ p, offsetSec = 0, onStatus, sharp = false }) {
  const box = useRef(null)
  const yt = useRef(null) // the YouTube player, once ready
  const want = useRef(null) // { uri, id }: the video for the current song
  const loaded = useRef(null) // the video id the player was last given
  const [shown, setShown] = useState(false)
  const pRef = useRef(p)
  pRef.current = p
  const report = useRef(onStatus)
  report.current = onStatus
  const offset = useRef(offsetSec)
  offset.current = offsetSec
  const timers = useRef({})
  const made = useRef(0) // when the player's frame was made
  const chase = useRef(null) // the seeks that haven't brought the video in step yet
  const [tries, setTries] = useState(0) // players thrown away because they never got ready

  const later = (name, ms, fn) => { clearTimeout(timers.current[name]); timers.current[name] = setTimeout(fn, ms) }
  const cancel = (name) => clearTimeout(timers.current[name])
  const songTime = () => Math.max(0, pRef.current.positionNow() / 1000 + offset.current)
  const giveUp = (w) => later('start', START_TIMEOUT, () => { if (want.current === w) report.current?.('none') })
  // A frame that failed to load (no network just after waking up) never gets ready: make a new one.
  const remake = () => { if (!yt.current && made.current) setTries((n) => n + 1) }

  // Give the player the current song's video (if it has one and the player is ready).
  const hiddenAt = useRef(0)
  const apply = () => {
    const v = yt.current
    const w = want.current
    if (!v || !w) return
    const wait = hiddenAt.current + FADE - Date.now()
    if (wait > 0) { later('apply', wait, apply); return }
    if (loaded.current === w.id) {
      // Same video as before (for example the same song again): just show it,
      // starting it first if it was paused while nothing showed.
      if (v.getPlayerState?.() === 1) reveal(w)
      else v.playVideo?.()
      return
    }
    loaded.current = w.id
    chase.current = null
    v.loadVideoById({ videoId: w.id, startSeconds: songTime() })
    v.mute()
    giveUp(w)
  }

  const reveal = (w) => {
    later('show', SHOW_DELAY, () => {
      if (want.current !== w || yt.current?.getPlayerState?.() !== 1) return
      cancel('start')
      setShown(true)
      report.current?.('playing')
    })
  }

  // 1. Make the YouTube player once, and again only if it never got ready.
  useEffect(() => {
    let dead = false
    let player
    loadYouTubeApi().then(() => {
      if (dead || !box.current) return
      const el = document.createElement('div')
      box.current.replaceChildren(el)
      made.current = Date.now()
      player = new window.YT.Player(el, {
        playerVars: { autoplay: 1, mute: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, iv_load_policy: 3 },
        events: {
          onReady: (e) => { if (dead) return; e.target.mute(); yt.current = e.target; apply() },
          onStateChange: (e) => {
            const w = want.current
            if (e.data !== 1) return
            if (w && loaded.current === w.id) reveal(w)
            // An old video that only gets going after it has faded out.
            else if (!w && Date.now() - hiddenAt.current >= FADE) e.target.pauseVideo?.()
          },
          // Hide the video. Only a video that can never play here (bad id, removed,
          // private, embedding blocked) is forgotten; other errors may pass next time.
          onError: (e) => {
            const w = want.current
            if (!w || loaded.current !== w.id) return
            if (PERMANENT_ERRORS.includes(e?.data)) forgetVideo(w.uri)
            loaded.current = null
            cancel('start'); cancel('show')
            setShown(false)
            report.current?.('none')
          },
        },
      })
    })
    return () => {
      dead = true
      yt.current = null
      loaded.current = null
      made.current = 0
      try { player?.destroy?.() } catch { /* already gone */ }
    }
  }, [tries])

  useEffect(() => {
    const t = timers.current
    window.addEventListener('online', remake)
    return () => { window.removeEventListener('online', remake); Object.values(t).forEach(clearTimeout) }
  }, [])

  const last = useRef(null) // the last song change: { uri, at }
  // 2. A new song: fade the old video out at once, then find and load the new one.
  useEffect(() => {
    let live = true
    const t = p.track
    want.current = null
    cancel('start'); cancel('show'); cancel('apply'); cancel('search')
    setShown(false)
    hiddenAt.current = Date.now()
    // Once it has faded out, the old video stops playing unless this song has one:
    // unseen, it would go on decoding and streaming.
    later('rest', FADE, () => { if (!want.current) yt.current?.pauseVideo?.() })
    if (Date.now() - made.current > START_TIMEOUT) remake()
    if (!t) { report.current?.('none'); return }
    report.current?.('searching')
    // However it goes, the video layout never waits longer than this for one.
    later('start', START_TIMEOUT, () => report.current?.('none'))
    const prev = last.current
    last.current = { uri: t.uri, at: Date.now() }
    const skipping = prev && prev.uri !== t.uri && Date.now() - prev.at < SKIPPING
    const search = () => findVideo(t).then((id) => {
      if (!live) return
      if (!id) { report.current?.('none'); return }
      want.current = { uri: t.uri, id }
      report.current?.('loading')
      apply()
      // Without a ready player nothing was loaded: don't keep the video layout waiting for ever.
      if (!yt.current) giveUp(want.current)
    }).catch(() => live && report.current?.('none'))
    if (skipping && !knownVideo(t.uri)) later('search', SEARCH_WAIT, search)
    else search()
    return () => { live = false; cancel('search') }
  }, [p.track?.uri])

  // Light quality: scale the small player up so it covers the window.
  useEffect(() => {
    const el = box.current
    if (sharp || !el) return
    const fit = () => el.style.setProperty('--yts', (Math.max(window.innerWidth / LIGHT_W, window.innerHeight / LIGHT_H) * 1.15).toFixed(4))
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [sharp])

  // 3. Keep the video in step with the song.
  useEffect(() => {
    const id = setInterval(() => {
      const v = yt.current
      const w = want.current
      const p = pRef.current
      if (!v?.getPlayerState || !w || loaded.current !== w.id) return
      const state = v.getPlayerState()
      if (state === -1 || state === 3 || state === 5) return // still loading
      const dur = v.getDuration?.() || 0
      const wrap = (t) => dur ? t % dur : t
      const target = wrap(songTime())
      const late = target - (v.getCurrentTime?.() || 0)
      const off = Math.abs(late) > 1.2
      const now = Date.now() / 1000
      const clock = target - now // stays put while the song just plays on
      // Start afresh once in step, while paused, and when the song has jumped.
      if (!off || p.paused || Math.abs(clock - chase.current?.clock) > 1.2) chase.current = null
      const c = chase.current
      const overshot = late < 0 && c?.lead > 0
      if (off && (!c || c.seeks < 2 || overshot || now - c.at >= Math.min(2 ** c.seeks, MAX_WAIT))) {
        const lead = c ? Math.max(0, Math.min(c.lead + late, MAX_LEAD)) : 0
        v.seekTo(wrap(songTime() + lead), true)
        if (!p.paused) chase.current = { seeks: (c?.seeks || 0) + 1, lead, at: now, clock }
      }
      const playing = state === 1
      if (p.paused && playing) v.pauseVideo()
      if (!p.paused && !playing) v.playVideo()
    }, 700)
    return () => clearInterval(id)
  }, [])

  return <div className={`ytbg${sharp ? '' : ' light'}${shown ? ' on' : ''}`} ref={box} aria-hidden="true" />
}
