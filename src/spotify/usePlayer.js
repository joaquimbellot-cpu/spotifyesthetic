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
  // The in-app player gives artists as { uri }, the Web API as { id }.
  artistIds: (t.artists || []).map((a) => a.id || a.uri?.split(':')[2]).filter(Boolean),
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Spotify answers 404 ("Device not found", "No active device found") when it
// doesn't know about a player yet, or has forgotten it.
const isDeviceMissing = (e) => (e?.status === 404 && /device/i.test(e?.message || '')) || e?.reason === 'NO_ACTIVE_DEVICE'

// Hands the SDK a token, waiting for the network if it isn't up yet (for
// example when the app opens right after the computer starts or wakes up).
async function tokenForSdk() {
  for (let i = 0; ; i++) {
    try { return await getToken() } catch { await sleep(Math.min(10000, 1000 * 2 ** i)) }
  }
}

export function usePlayer(output, { fallbackContext } = {}) {
  const [deviceId, setDeviceId] = useState(null)
  // 'connecting' until Spotify knows about the in-app player, then 'ready'.
  // 'failed' after a few tries in a row didn't work (it keeps trying anyway).
  const [connection, setConnection] = useState('connecting')
  const [sdkError, setSdkError] = useState(null)
  // True when the in-app player itself failed (not just a Spotify command), so the
  // app can offer to play through the Spotify app instead. Most often on Windows
  // builds without Widevine's VMP signature.
  const [inAppFailed, setInAppFailed] = useState(false)
  const [s, setS] = useState({ track: null, paused: true, position: 0, at: Date.now(), volume: 70, device: null, context: null })
  const playerRef = useRef(null)
  const deviceRef = useRef(null)
  // The device id once Spotify lists it (commands sent before that get a 404).
  const usableRef = useRef(null)
  const reconnectRef = useRef(() => {})
  const outputRef = useRef(output)
  outputRef.current = output
  const fallbackRef = useRef(fallbackContext)
  fallbackRef.current = fallbackContext
  const local = output === 'app' && deviceId && s.device?.id === deviceId

  // 1. Start the in-app player, and keep it connected. Spotify sometimes drops
  // it (sleep, network change, an expired token) or never answers the first
  // time; each of those starts a new connection after a short wait.
  useEffect(() => {
    let player
    let cancelled = false
    let retryTimer = 0
    let watchdog = 0
    let attempts = 0
    let authRetries = 0
    let misses = 0
    const setDevice = (id) => {
      deviceRef.current = id
      if (!id) usableRef.current = null
      setDeviceId(id)
    }
    const schedule = (ms) => { clearTimeout(retryTimer); retryTimer = setTimeout(connect, ms) }
    const backoff = () => Math.min(30000, 1500 * 2 ** Math.min(attempts, 5))

    async function connect() {
      if (cancelled || !player) return
      attempts++
      if (attempts > 3) setConnection('failed')
      clearTimeout(watchdog)
      // No answer from Spotify within 15 s: drop this try and start over.
      watchdog = setTimeout(() => {
        if (cancelled || deviceRef.current) return
        player.disconnect()
        schedule(backoff())
      }, 15000)
      let ok = false
      try { ok = await player.connect() } catch { ok = false }
      if (!ok && !cancelled) { clearTimeout(watchdog); schedule(backoff()) }
    }

    reconnectRef.current = () => {
      if (!player || cancelled) return
      attempts = 0
      authRetries = 0
      setConnection('connecting')
      setDevice(null)
      player.disconnect()
      schedule(500)
    }

    loadSdk().then(() => {
      if (cancelled) return
      player = new window.Spotify.Player({
        name: 'Aesthetic Player',
        getOAuthToken: (cb) => tokenForSdk().then(cb),
        volume: 0.7,
      })
      player.addListener('ready', ({ device_id }) => {
        clearTimeout(watchdog)
        attempts = 0
        authRetries = 0
        misses = 0
        setDevice(device_id)
        setConnection('ready')
      })
      player.addListener('not_ready', () => {
        // Spotify lost this player: connect again.
        setDevice(null)
        setConnection('connecting')
        player.disconnect()
        schedule(2000)
      })
      const failed = (message) => { setInAppFailed(true); setSdkError(`Music can't play inside the app here (${message}).`) }
      player.addListener('initialization_error', ({ message }) => { clearTimeout(watchdog); setConnection('failed'); failed(message) })
      player.addListener('authentication_error', async ({ message }) => {
        // Usually a token that expired while the computer slept: get a new one and retry.
        clearTimeout(watchdog)
        setDevice(null)
        if (authRetries++ < 3) {
          await getToken({ force: true }).catch(() => {})
          player.disconnect()
          schedule(1000 * authRetries)
        } else {
          setConnection('failed')
          setSdkError(message)
        }
      })
      player.addListener('account_error', () => { clearTimeout(watchdog); setConnection('failed'); setSdkError('Playing inside the app needs Spotify Premium.') })
      player.addListener('playback_error', ({ message }) => failed(message))
      player.addListener('player_state_changed', (st) => { if (st) setS((o) => fromSdk(o, st)) })
      playerRef.current = player
      connect()
    }).catch((e) => { setConnection('failed'); setInAppFailed(true); setSdkError(e.message) })

    // Back online: if the player isn't connected, try now instead of waiting.
    const online = () => { if (!deviceRef.current) { attempts = 0; schedule(300) } }
    window.addEventListener('online', online)

    // Every 45 s, check that Spotify still lists this player. If it has quietly
    // dropped it twice in a row (it happens, with no event), connect again.
    const health = setInterval(async () => {
      const id = deviceRef.current
      if (!id || outputRef.current !== 'app') return
      const list = await sp.getDevices().catch(() => null)
      if (!list) return
      if (list.some((d) => d.id === id)) { misses = 0; return }
      if (++misses >= 2) { misses = 0; reconnectRef.current() }
    }, 45000)

    return () => {
      cancelled = true
      clearTimeout(retryTimer)
      clearTimeout(watchdog)
      clearInterval(health)
      window.removeEventListener('online', online)
      player?.disconnect()
    }
  }, [])

  // Once connected: wait until Spotify lists this player, then make it the
  // active device, so it is ready to play straight away and other apps (and the
  // mini player) see it. Music already playing somewhere else is left alone.
  useEffect(() => {
    if (!deviceId) return
    let live = true
    ;(async () => {
      for (let i = 0; i < 20 && live; i++) {
        const list = await sp.getDevices().catch(() => [])
        if (list.some((d) => d.id === deviceId)) break
        await sleep(i < 5 ? 500 : 1000)
      }
      if (!live) return
      usableRef.current = deviceId
      if (outputRef.current !== 'app') return
      const p = await sp.getPlayback().catch(() => undefined)
      if (!live || p === undefined) return
      if (p?.device?.id === deviceId || (p?.is_playing && p.device?.id)) return
      // Picks up where you left off (Spotify remembers the last song), paused.
      await sp.transfer(deviceId, false).catch(() => {})
      if (live) setTimeout(() => refreshRef.current?.(), 600)
    })()
    return () => { live = false }
  }, [deviceId])

  // Waits (at most `ms`) for the in-app player to be connected and known to Spotify.
  const waitForDevice = useCallback(async (ms = 12000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (usableRef.current && usableRef.current === deviceRef.current) return usableRef.current
      await sleep(200)
    }
    return deviceRef.current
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
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  useEffect(() => {
    refresh()
    const id = setInterval(refresh, 2500)
    return () => clearInterval(id)
  }, [refresh])

  // Which device should commands go to?
  const target = useCallback(async () => {
    if (output === 'app' && !inAppFailed) {
      // Just opened: give the in-app player a moment to connect rather than
      // failing with "no device found".
      const id = deviceRef.current && usableRef.current === deviceRef.current ? deviceRef.current : await waitForDevice()
      if (id) return id
    }
    if (s.device?.id) return s.device.id
    const devices = await sp.getDevices()
    const mine = deviceRef.current
    const other = devices.find((d) => d.type === 'Computer' && d.id !== mine) || devices.find((d) => d.id !== mine)
    if (!other) {
      if (output === 'app' && !inAppFailed) {
        reconnectRef.current()
        throw new Error('Still connecting to Spotify. Try again in a few seconds.')
      }
      throw new Error('Open the Spotify app on your computer so this player can control it.')
    }
    return other.id
  }, [output, inAppFailed, s.device, waitForDevice])

  // Sends a command to the target device. If Spotify says it doesn't know the
  // device, make it the active one and try again; if that fails too, reconnect
  // the in-app player and try once more.
  const send = useCallback(async (fn) => {
    let id = await target()
    try { return await fn(id) } catch (e) {
      if (!isDeviceMissing(e)) throw e
    }
    await sp.transfer(id, false).catch(() => {})
    await sleep(800)
    try { return await fn(id) } catch (e) {
      if (!isDeviceMissing(e) || id !== deviceRef.current) throw e
    }
    reconnectRef.current()
    await sleep(1000)
    id = await waitForDevice(15000)
    if (!id) throw new Error('Could not reach Spotify. Check your internet connection and try again.')
    return fn(id)
  }, [target, waitForDevice])

  const run = useCallback(async (fn) => {
    try { await fn(); setTimeout(refresh, 400) } catch (e) { setSdkError(e.message) }
  }, [refresh])

  const wake = () => playerRef.current?.activateElement?.()

  const controls = {
    playContext: (contextUri, offsetUri) => run(async () => {
      wake()
      await send((id) => sp.play({ deviceId: id, contextUri, offsetUri }))
    }),
    playUris: (uris, offsetUri) => run(async () => {
      wake()
      await send((id) => sp.play({ deviceId: id, uris, offsetUri }))
    }),
    shuffleContext: (contextUri, total = 0) => run(async () => {
      wake()
      await send((id) => sp.play({ deviceId: id, contextUri, offsetPosition: total > 1 ? Math.floor(Math.random() * total) : undefined }))
      await sp.setShuffle(true).catch(() => {})
    }),
    toggle: () => run(async () => {
      if (local) return playerRef.current.togglePlay()
      if (!s.paused) return sp.pause()
      wake()
      await send(async (id) => {
        if (s.device?.id === id) return sp.play({ deviceId: id })
        // Nothing playing here yet: carry on with what Spotify last played...
        try { return await sp.transfer(id, true) } catch (e) {
          // ...or, if it has nothing to carry on with, start the selected playlist.
          if (!isDeviceMissing(e) || !fallbackRef.current) throw e
          return sp.play({ deviceId: id, contextUri: fallbackRef.current })
        }
      })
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
      wake()
      const id = await waitForDevice()
      if (id) await sp.transfer(id, !s.paused)
    }),
    reconnect: () => { setSdkError(null); reconnectRef.current() },
  }

  // Position right now, smoothed between updates.
  const positionNow = () => {
    if (!s.track) return 0
    const p = s.paused ? s.position : s.position + (Date.now() - s.at)
    return Math.min(p, s.track.duration)
  }

  return { ...s, deviceId, connection, sdkError, inAppFailed, clearError: () => setSdkError(null), positionNow, refresh, ...controls }
}
