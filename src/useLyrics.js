import { useCallback, useEffect, useState } from 'react'
import { getLyrics, getNudge, setNudge } from './lyrics.js'
import { getQueue } from './spotify/api.js'
import { toTrack } from './spotify/usePlayer.js'
import { getGenres, lyricSignals, readArt, scoreVibe } from './vibe.js'

// The playing song's lyrics (null while they are being looked up) and how much
// earlier or later you've set them, for every screen that shows lyrics.
export function useLyrics(p) {
  const [ly, setLy] = useState(null)
  const [nudge, setNudgeState] = useState(0)
  const uri = p.track?.uri

  useEffect(() => {
    let live = true
    setLy(null)
    setNudgeState(uri ? getNudge(uri) : 0)
    getLyrics(p.track).then((r) => live && setLy(r))
    return () => { live = false }
  }, [uri])

  // Fetch the next song's lyrics while this one plays, so they're there from its
  // first word. (Not right away: while you're skipping, it isn't the next one.)
  // On another device only Spotify's queue knows which one that is.
  const next = p.upcoming?.duration ? p.upcoming.uri : null, ask = !next && !p.local && !p.paused
  useEffect(() => {
    if (!uri || !(next || ask)) return
    let live = true
    const id = setTimeout(async () => {
      let t = p.upcoming
      if (!next) { const q = await getQueue().catch(() => null); t = q?.current?.uri === uri ? toTrack(q.queue[0]) : null }
      if (live && t?.duration) getLyrics(t)
    }, next ? 5000 : 8000)
    return () => { live = false; clearTimeout(id) }
  }, [uri, next, ask])

  const changeNudge = useCallback((ms) => { setNudge(uri, ms); setNudgeState(ms) }, [uri])
  return { ly, nudge, changeNudge }
}

// Works out the song's vibe once its lyrics are in: lyrics + cover colours +
// artist genres. Keeps the last song's look until the new one is known, so
// the style doesn't flash back to the default between songs.
export function useVibe(track, ly, on) {
  const [v, setV] = useState(null)
  useEffect(() => {
    if (!on || !track || !ly) return
    let live = true
    Promise.all([readArt(track.thumb || track.image), getGenres(track)]).then(([art, genres]) => {
      if (!live) return
      const r = scoreVibe({ lyr: lyricSignals(ly), art, genres, title: track.name })
      setV({ uri: track.uri, ...r, art })
    })
    return () => { live = false }
  }, [on, track?.uri, ly])
  return on ? v : null
}
