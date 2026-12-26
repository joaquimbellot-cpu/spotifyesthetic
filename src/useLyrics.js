import { useCallback, useEffect, useState } from 'react'
import { USUAL, getLyrics, getNudge, setNudge } from './lyrics.js'
import { getGenres, lyricSignals, readArt, scoreVibe } from './vibe.js'

// The playing song's lyrics (null while they are being looked up) and how much
// earlier or later you've set them, for every screen that shows lyrics.
export function useLyrics(p) {
  const [ly, setLy] = useState(null)
  const [nudge, setNudgeState] = useState(USUAL)
  const uri = p.track?.uri

  useEffect(() => {
    let live = true
    setLy(null)
    setNudgeState(uri ? getNudge(uri) : USUAL)
    getLyrics(p.track).then((r) => live && setLy(r))
    return () => { live = false }
  }, [uri])

  // Fetch the next song's lyrics while this one plays, so they're there from its
  // first word. (Not right away: while you're skipping, it isn't the next one.)
  useEffect(() => {
    if (!p.upcoming?.duration) return
    const id = setTimeout(() => getLyrics(p.upcoming), 5000)
    return () => clearTimeout(id)
  }, [p.upcoming?.uri])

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
