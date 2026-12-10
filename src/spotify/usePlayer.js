// Playback: plays inside this app with the Web Playback SDK, or remote-controls
// another Spotify device (for example the Spotify Mac app) through Spotify Connect.
import { useCallback, useEffect, useRef, useState } from 'react'
import { getToken } from './auth.js'
import * as sp from './api.js'

function loadSdk() {
  if (window.Spotify) return Promise.resolve()
  return new Promise((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = resolve
    const s = document.createElement('script')
    s.src = 'https://sdk.scdn.co/spotify-player.js'
    s.onerror = () => reject(new Error('The in-app Spotify player could not start. Choose "Spotify app" under Style to play through the Spotify app instead.'))
    document.body.appendChild(s)
  })
}

// Spotify sometimes swaps a song for a copy of it that's available in your
// country ("relinking"); the in-app player and the Web API don't always agree on
// which of the two ids to report. Always use the original one, so the app doesn't
// think the song changed when it didn't.
const toTrack = (t) => t && {
  uri: t.linked_from?.uri || t.uri,
  id: t.linked_from?.id || t.id,
  name: t.name,
  artists: (t.artists || []).map((a) => a.name).join(', '),
  artist: t.artists?.[0]?.name || '',
  album: t.album?.name || '',
  image: t.album?.images?.[0]?.url || '',
  thumb: t.album?.images?.at(-1)?.url || '',
  duration: t.duration_ms,
}

const fromSdk = (o, st) => {
  const track = toTrack(st.track_window?.current_track) || o.track
  return {
    ...o,
    // Keep the same object while the song is the same, so nothing reloads.
    track: o.track && track && o.track.uri === track.uri ? o.track : track,
    paused: st.paused,
    position: st.position,
    at: Date.now(),
    context: st.context?.uri || o.context,
  }
}

export function usePlayer(output) {
  const [deviceId, setDeviceId] = useState(null)
  const [sdkError, setSdkError] = useState(null)
  // True when the in-app player itself failed (not just a Spotify command), so the
  // app can offer to play through the Spotify app instead. Most often on Windows
  // builds without Widevine's VMP signature.
  const [inAppFailed, setInAppFailed] = useState(false)
  const [s, setS] = useState({ track: null, paused: true, position: 0, at: Date.now(), volume: 70, device: null, context: null })
  const playerRef = useRef(null)
  const deviceRef = useRef(null)
  deviceRef.current = deviceId
  const local = output === 'app' && deviceId && s.device?.id === deviceId

  // 1. Start the in-app player.
  useEffect(() => {
    let player
    let cancelled = false
    loadSdk().then(() => {
      if (cancelled) return
      player = new window.Spotify.Player({
        name: 'Aesthetic Player',
        getOAuthToken: (cb) => getToken().then(cb),
        volume: 0.7,
      })
      player.addListener('ready', ({ device_id }) => setDeviceId(device_id))
      player.addListener('not_ready', () => setDeviceId(null))
      const failed = (message) => { setInAppFailed(true); setSdkError(`Music can't play inside the app here (${message}).`) }
      player.addListener('initialization_error', ({ message }) => failed(message))
      player.addListener('authentication_error', ({ message }) => setSdkError(message))
      player.addListener('account_error', () => setSdkError('Playing inside the app needs Spotify Premium.'))
      player.addListener('playback_error', ({ message }) => failed(message))
      player.addListener('player_state_changed', (st) => { if (st) setS((o) => fromSdk(o, st)) })
      player.connect()
      playerRef.current = player
    }).catch((e) => { setInAppFailed(true); setSdkError(e.message) })
    return () => { cancelled = true; player?.disconnect() }
  }, [])

  // 2. Poll Spotify for what is playing anywhere (keeps Connect mode in sync).
  const refresh = useCallback(async () => {
    try {
      const p = await sp.getPlayback()
      // Playing inside this app: the in-app player knows best what is playing.
      // The Web API runs a second or so behind it, so when a song ends and the
      // next one starts, it would briefly report the old song again and the
      // screen would flick back to it (and reload its video and lyrics).
      if (deviceRef.current && (!p || p.device?.id === deviceRef.current)) {
        const st = await Promise.resolve(playerRef.current?.getCurrentState?.()).catch(() => null)
        if (st) {
          setS((o) => ({ ...fromSdk(o, st), volume: p?.device?.volume_percent ?? o.volume, device: p?.device || o.device }))
          return
        }
      }
      if (!p) { setS((o) => ({ ...o, device: null })); return }
      setS((o) => ({
        ...o,
        track: toTrack(p.item) || o.track,
        paused: !p.is_playing,
        position: p.progress_ms ?? 0,
        at: Date.now(),
        volume: p.device?.volume_percent ?? o.volume,
        device: p.device,
        context: p.context?.uri || null,
      }))
    } catch { /* network hiccup: try again next tick */ }
  }, [])
  useEffect(() => {
    refresh()
    const id = setInterval(refresh, 2500)
    return () => clearInterval(id)
  }, [refresh])

  // Which device should commands go to?
  const target = useCallback(async () => {
    if (output === 'app' && deviceId) return deviceId
    if (s.device?.id) return s.device.id
    const devices = await sp.getDevices()
    const mac = devices.find((d) => d.type === 'Computer' && d.id !== deviceId) || devices.find((d) => d.id !== deviceId)
    if (!mac) throw new Error('Open the Spotify app on your computer so this player can control it.')
    return mac.id
  }, [output, deviceId, s.device])

  const run = useCallback(async (fn) => {
    try { await fn(); setTimeout(refresh, 400) } catch (e) { setSdkError(e.message) }
  }, [refresh])

  const controls = {
    playContext: (contextUri, offsetUri) => run(async () => {
      playerRef.current?.activateElement?.()
      await sp.play({ deviceId: await target(), contextUri, offsetUri })
    }),
    playUris: (uris, offsetUri) => run(async () => {
      playerRef.current?.activateElement?.()
      await sp.play({ deviceId: await target(), uris, offsetUri })
    }),
    shuffleContext: (contextUri, total = 0) => run(async () => {
      playerRef.current?.activateElement?.()
      const id = await target()
      await sp.play({ deviceId: id, contextUri, offsetPosition: total > 1 ? Math.floor(Math.random() * total) : undefined })
      await sp.setShuffle(true).catch(() => {})
    }),
    toggle: () => run(async () => {
      if (local) return playerRef.current.togglePlay()
      if (s.paused) {
        playerRef.current?.activateElement?.()
        const id = await target()
        if (s.device?.id !== id && s.track) await sp.transfer(id, true)
        else await sp.play({ deviceId: id })
      } else await sp.pause()
    }),
    next: () => run(() => (local ? playerRef.current.nextTrack() : sp.next())),
    prev: () => run(() => (local ? playerRef.current.previousTrack() : sp.previous())),
    seek: (ms) => {
      setS((o) => ({ ...o, position: ms, at: Date.now() }))
      run(() => (local ? playerRef.current.seek(ms) : sp.seek(ms)))
    },
    setVol: (pct) => {
      setS((o) => ({ ...o, volume: pct }))
      run(() => (local ? playerRef.current.setVolume(pct / 100) : sp.setVolume(pct)))
    },
    moveHere: () => run(async () => {
      playerRef.current?.activateElement?.()
      if (deviceId) await sp.transfer(deviceId, !s.paused)
    }),
  }

  // Position right now, smoothed between updates.
  const positionNow = () => {
    if (!s.track) return 0
    const p = s.paused ? s.position : s.position + (Date.now() - s.at)
    return Math.min(p, s.track.duration)
  }

  return { ...s, deviceId, sdkError, inAppFailed, clearError: () => setSdkError(null), positionNow, refresh, ...controls }
}
