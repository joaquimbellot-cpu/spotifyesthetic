// Connects the player to the mini player in the desktop app's top bar (Ubuntu)
// or tray (Windows). Does nothing in a normal browser.
import { useEffect, useRef } from 'react'
import { api } from './spotify/api.js'

const bridge = () => window.desktop?.topbar

export function useTopbar(p) {
  const pRef = useRef(p)
  pRef.current = p

  // Report what is playing whenever it changes.
  useEffect(() => {
    const b = bridge()
    if (!b) return
    const t = p.track
    b.publish({
      loggedIn: true,
      paused: p.paused,
      position: p.positionNow(),
      device: p.device?.name || '',
      track: t ? { uri: t.uri, name: t.name, artists: t.artists, album: t.album, image: t.mini, duration: t.duration } : null,
    })
  }, [p.track?.uri, p.paused, p.position, p.at, p.device?.name])

  // Answer its button presses and searches.
  useEffect(() => {
    const b = bridge()
    if (!b) return
    const stop = b.serve(async (kind, payload) => {
      const pl = pRef.current
      if (kind === 'search') {
        // (the mini player gives up after 8 s)
        const r = await api('/search', { query: { q: payload, type: 'track', limit: 8 }, patience: 7 })
        return {
          tracks: (r?.tracks?.items || []).filter(Boolean).map((t) => ({
            uri: t.uri,
            name: t.name,
            artists: (t.artists || []).map((a) => a.name).join(', '),
            album: t.album?.name || '',
            albumUri: t.album?.uri || '',
            duration: t.duration_ms,
            thumb: t.album?.images?.at(-1)?.url || '',
          })),
        }
      }
      if (kind === 'cmd') {
        if (payload?.type === 'toggle') pl.toggle()
        else if (payload?.type === 'next') pl.next()
        else if (payload?.type === 'prev') pl.prev()
        else if (payload?.type === 'play' && /^spotify:track:\w+$/.test(payload.uri || '')) pl.playTrack(payload.uri, /^spotify:album:\w+$/.test(payload.albumUri || '') ? payload.albumUri : undefined)
        else throw new Error('Unknown command')
        return true
      }
      throw new Error('Unknown request')
    })
    return () => { stop(); bridge()?.publish({ loggedIn: false }) }
  }, [])
}
