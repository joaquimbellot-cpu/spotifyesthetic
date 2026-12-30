import { useCallback, useEffect, useRef, useState } from 'react'
import { getLyrics, getNudge, setNudge } from './lyrics.js'
import { getQueue } from './spotify/api.js'
import { toTrack } from './spotify/usePlayer.js'
import { getGenres, lyricSignals, readArt, scoreVibe } from './vibe.js'

export const FAILED = 'Can’t reach the lyrics right now. Trying again…'

// The playing song's lyrics (null while they are being looked up) and how much
// earlier or later you've set them, for every screen that shows lyrics. `vibes`:
// whether that screen shows them the way each song feels (useVibe).
export function useLyrics(p, vibes) {
  const [ly, setLy] = useState(null)
  const [nudge, setNudgeState] = useState(0)
  const uri = p.track?.uri

  useEffect(() => {
    let live = true, timer = 0, tries = 0, busy = false
    setLy(null)
    setNudgeState(uri ? getNudge(uri) : 0)
    // Again when LRCLIB couldn't be reached: a little later, each time waiting twice
    // as long, or at once when the network is back.
    const go = async () => {
      clearTimeout(timer)
      busy = true
      const r = await getLyrics(p.track, tries > 0)
      busy = false
      if (!live) return
      setLy((o) => (o?.failed && r?.failed && (o.plain || !r.plain) ? o : r)) // (nothing new)
      timer = r?.failed ? setTimeout(go, Math.min(600000, 2000 * 2 ** tries++)) : 0
    }
    const online = () => { if (timer) { tries = 0; if (!busy) go() } }
    go()
    window.addEventListener('online', online)
    return () => { live = false; clearTimeout(timer); window.removeEventListener('online', online) }
  }, [uri])

  const vibesRef = useRef(vibes)
  vibesRef.current = vibes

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
      if (!live || !t?.duration) return
      getLyrics(t)
      if (vibesRef.current) getGenres(t) // or it starts in the look of the song before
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
