import { useEffect, useRef, useState } from 'react'
import { findVideo, loadYouTubeApi } from '../youtube.js'

// The song's music video, muted, playing in time with Spotify behind everything.
export function VideoBg({ p, offsetSec = 0, onStatus, full }) {
  const box = useRef(null)
  const yt = useRef(null)
  const [videoId, setVideoId] = useState(null)
  const pRef = useRef(p)
  pRef.current = p

  useEffect(() => {
    let live = true
    setVideoId(null)
    onStatus?.('searching')
    findVideo(p.track).then((id) => { if (!live) return; setVideoId(id); onStatus?.(id ? 'found' : 'none') })
      .catch(() => live && onStatus?.('none'))
    return () => { live = false }
  }, [p.track?.uri])

  useEffect(() => {
    if (!videoId) return
    let player
    let cancelled = false
    loadYouTubeApi().then(() => {
      if (cancelled) return
      const el = document.createElement('div')
      box.current.replaceChildren(el)
      player = new window.YT.Player(el, {
        videoId,
        playerVars: { autoplay: 1, mute: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, iv_load_policy: 3, loop: 1, playlist: videoId },
        events: { onReady: (e) => { e.target.mute(); yt.current = e.target } },
      })
    })
    return () => { cancelled = true; yt.current = null; player?.destroy?.() }
  }, [videoId])

  // Keep the video in step with the song.
  useEffect(() => {
    const id = setInterval(() => {
      const v = yt.current
      const p = pRef.current
      if (!v?.getPlayerState) return
      const want = Math.max(0, p.positionNow() / 1000 + offsetSec)
      const dur = v.getDuration?.() || 0
      const target = dur ? want % dur : want
      if (Math.abs((v.getCurrentTime?.() || 0) - target) > 1.2) v.seekTo(target, true)
      const playing = v.getPlayerState() === 1
      if (p.paused && playing) v.pauseVideo()
      if (!p.paused && !playing) v.playVideo()
    }, 700)
    return () => clearInterval(id)
  }, [offsetSec])

  if (!videoId) return null
  return <div className={`ytbg${full ? ' full' : ''}`} ref={box} aria-hidden="true" />
}
