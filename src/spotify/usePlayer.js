// Playback: plays inside this app with the Web Playback SDK, or remote-controls
// another Spotify device (for example the Spotify app on your computer) through
// Spotify Connect.
//
// Keeping music going from one song to the next is the hard part. The in-app
// player sometimes drops out (sleep, a network change, a token that expired) and
// sometimes just stalls at the end of a song without starting the next one. So:
//  - the app remembers whether you want music playing (wantPlay), separately from
//    what the player last said, so a hiccup isn't mistaken for you pressing pause;
//  - a watchdog checks every couple of seconds that music is really moving, and
//    nudges the player (resume, skip a song that won't load, reconnect) if not;
//  - after any reconnect, music carries on where it was if it was playing before.
import { useCallback, useEffect, useRef, useState } from 'react'
import { getToken, isLoggedIn } from './auth.js'
import { isDesktop } from '../config.js'
import * as sp from './api.js'
import { pollClock, soundClock } from '../clock.js'
import { pickImage } from '../util.js'

// Loads Spotify's player script. A download that stalls, or an answer that isn't
// the script, can report nothing at all: give up after a while, so boot() retries.
const sdkTags = new Set() // the script tags that have not run yet
let sdkStalls = 0
function loadSdk() {
  if (window.Spotify) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    // While a download hangs, the browser answers another tag for the same address
    // from it without asking again, so a retry needs an address of its own.
    s.src = `https://sdk.scdn.co/spotify-player.js${sdkStalls ? `?retry=${sdkStalls}` : ''}`
    const fail = () => { clearTimeout(timer); s.remove(); reject(new Error("Could not load Spotify's player")) }
    const timer = setTimeout(() => { sdkStalls++; fail() }, 30000)
    s.onload = () => sdkTags.delete(s)
    s.onerror = () => { sdkTags.delete(s); fail() }
    window.onSpotifyWebPlaybackSDKReady = () => {
      clearTimeout(timer)
      // A slow download that was given up on is still used if it ends first. Only one
      // copy may run: removing a tag doesn't stop it, moving it to another document does.
      for (const tag of sdkTags) if (tag !== document.currentScript) document.implementation.createHTMLDocument('').adoptNode(tag)
      resolve()
    }
    sdkTags.add(s)
    document.body.appendChild(s)
  })
}

// Takes Spotify's player out of the page, so that loadSdk() gets a new one. Its sound
// part lives in a hidden frame that is made once: if that could not start, no new
// connection or player made from it ever plays.
function dropSdk() {
  document.querySelectorAll('iframe[src^="https://sdk.scdn.co/"]').forEach((f) => f.remove())
  delete window.Spotify
}
const SDK_EVENTS = ['ready', 'not_ready', 'initialization_error', 'authentication_error', 'account_error', 'playback_error', 'player_state_changed', 'progress']

// The volume you chose last time (the player itself always starts at its own default).
const VOLUME = 'player-volume'
const savedVolume = () => {
  try { const v = localStorage.getItem(VOLUME); return v !== null && +v >= 0 && +v <= 100 ? +v : 70 } catch { return 70 }
}
// While music plays here the desktop app leaves a note, for when its page is loaded
// again (after a crash, or with Ctrl+R): then the music carries on. The note is gone
// once the window closes, so opening the app never starts music by itself. (Not in a
// web browser: that can refuse sound until you press something.)
const HERE = 'playing-here' // { ids: of the players this app had, at: when it was written }
const leftPlaying = () => {
  try { const v = JSON.parse(sessionStorage.getItem(HERE)); return isDesktop() && v && Date.now() - v.at < 60000 ? v : null } catch { return null }
}
const REPEAT = ['off', 'context', 'track']

// Spotify sometimes swaps a song for a copy of it that's available in your
// country ("relinking"); the in-app player and the Web API don't always agree on
// which of the two ids to report. Always use the original one, so the app doesn't
// think the song changed when it didn't.
export const toTrack = (t) => t && {
  uri: t.linked_from?.uri || t.uri,
  id: t.linked_from?.id || t.id,
  name: t.name,
  artists: (t.artists || []).map((a) => a.name).join(', '),
  artist: t.artists?.[0]?.name || '',
  // The in-app player gives artists as { uri }, the Web API as { id }.
  artistIds: (t.artists || []).map((a) => a.id || a.uri?.split(':')[2]).filter(Boolean),
  album: t.album?.name || '',
  albumUri: t.album?.uri || '',
  image: t.album?.images?.[0]?.url || '',
  thumb: t.album?.images?.at(-1)?.url || '',
  // Right-sized covers for this screen: the big album card, and the small
  // squares in the player bars.
  cover: pickImage(t.album?.images, 300),
  small: pickImage(t.album?.images, 40),
  // For the 72 px square of the mini players outside the window. GNOME keeps
  // every one it has shown until logout, so this stays at 300 px on 2x screens
  // too. (Asking for 100 also gets that one when no sizes are given.)
  mini: pickImage(t.album?.images, 100),
  duration: t.duration_ms,
}

const uriOf = (t) => t?.linked_from?.uri || t?.uri || null
const sdkUri = (st) => uriOf(st?.track_window?.current_track)
const sdkDuration = (st) => st?.duration || st?.track_window?.current_track?.duration_ms || 0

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
    shuffle: st.shuffle ?? o.shuffle,
    repeat: REPEAT[st.repeat_mode] || o.repeat,
    // The song after this one, when the in-app player knows it.
    upcoming: toTrack(st.track_window?.next_tracks?.[0]) || null,
  }
}

// What the app shows as "the device" while it plays here, when the Web API
// hasn't caught up yet (or has briefly forgotten this player).
const localDevice = (id, o) => (o.device?.id === id ? o.device : { id, name: 'Aesthetic Player', type: 'Computer', volume_percent: o.volume })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Spotify answers 404 ("Device not found", "No active device found") when it
// doesn't know about a player yet, or has forgotten it.
const isDeviceMissing = (e) => (e?.status === 404 && /device/i.test(e?.message || '')) || e?.reason === 'NO_ACTIVE_DEVICE'

// Spotify's own wording ("Device not found") means nothing to most people.
const friendly = (e) => {
  if (isDeviceMissing(e)) return 'Lost the connection to Spotify for a moment. Reconnecting, try again in a few seconds.'
  if (e?.name === 'TypeError' && /fetch|load failed|network/i.test(e.message)) return 'Could not reach Spotify. Check your internet connection and try again.'
  return e?.message || 'Something went wrong talking to Spotify.'
}

// Hands the SDK a token, waiting for the network if it isn't up yet (for
// example when the app opens right after the computer starts or wakes up).
// The SDK only asks again once the token it has stopped working, so if the
// token we have is the one it already has, get a new one rather than handing
// it the same expired token (which ends in an authentication_error and a
// reconnect, and the music stopping). Stops trying once it is `over`.
async function tokenForSdk(last, over) {
  for (let i = 0; !over(); i++) {
    try {
      const t = await getToken()
      if (t && t === last) return (await getToken({ force: true }).catch(() => t)) || t
      return t
    } catch { await sleep(Math.min(10000, 1000 * 2 ** i)) }
  }
}

// The note when the in-app player can't play here; the app hides it when the Spotify app is the output.
export const IN_APP_FAILED = "Music can't play inside the app here"
// And when something else was to play instead, but there is nothing else.
const NOWHERE = "Music can't play inside the app right now. Press play to try again, or open the Spotify app on your computer."

export function usePlayer(output, { fallbackContext } = {}) {
  const [deviceId, setDeviceId] = useState(null)
  // 'connecting' until Spotify knows about the in-app player, then 'ready'.
  // 'failed' after a few tries in a row didn't work (it keeps trying anyway).
  const [connection, setConnection] = useState('connecting')
  const [sdkError, setSdkError] = useState(null)
  // True when the in-app player itself can't play (not just a Spotify command
  // or one song failing), so the app can offer to play through the Spotify app
  // instead. Most often on Windows builds without Widevine's VMP signature.
  // It is over once music is heard here, or when it is tried again (playHere).
  const [inAppFailed, setInAppFailed] = useState(false)
  const failedRef = useRef(false) // the same, for what is still going on when it changes
  const setFailed = (v) => { failedRef.current = v; setInAppFailed(v) }
  const retriedRef = useRef(false) // it was tried again since, and nothing was heard yet
  const deadRef = useRef(false) // the song that is loaded here went wrong before you asked for it
  // True while the in-app player has a song loaded (playing or paused), so
  // commands go straight to it instead of through the Web API.
  const [sdkActive, setSdkActive] = useState(false)
  const [s, setS] = useState(() => ({ track: null, upcoming: null, paused: true, position: 0, at: Date.now(), volume: savedVolume(), device: null, context: null, shuffle: false, repeat: 'off' }))
  // What you last chose to play yourself, as opposed to what came by itself.
  const [chosen, setChosen] = useState(null) // { context, uri }
  const playerRef = useRef(null)
  const deviceRef = useRef(null)
  // The device id once Spotify lists it (commands sent before that get a 404).
  const usableRef = useRef(null)
  const sdkStateRef = useRef(null)
  // Whether you want music playing right now (as opposed to what the player
  // last reported, which can be "paused" because it stalled between songs).
  const wantPlayRef = useRef(false)
  // When a play command was last sent: for a few seconds after, the player
  // reporting "paused" is it still loading, not you pausing.
  const playAtRef = useRef(0)
  // When pause was last pressed in the app (0: something that plays was pressed since).
  // The player can be a bit behind: just after Next it may say that the new song plays,
  // and only then "paused".
  const pauseAtRef = useRef(0)
  const wantPlay = () => { wantPlayRef.current = true; playAtRef.current = Date.now(); pauseAtRef.current = 0 }
  // The last "play this" Spotify hasn't answered yet. It only counts as wanting
  // music once Spotify says yes or music is heard: until then, and after a no,
  // the watchdog would start the song that was paused here before.
  const askedRef = useRef(null)
  // The last press that starts music, answered or not (null: pause was pressed since).
  // Getting it to Spotify can take a while, above all while the player connects, so
  // before every request it looks whether it is still the last one.
  const pickRef = useRef(null)
  const isLast = (press) => pickRef.current === press
  // The song that was on when pause was pressed just after picking another: the picked
  // one can still start here a moment later, and isn't to play then.
  const lateRef = useRef(null)
  // Set when the in-app player reconnects in the middle of playing: once it's
  // back, carry on playing instead of waiting, paused, for a press of Play. It
  // stays set until that worked, through failed requests and further drops:
  // 'tried' from the first try on, when any sign of music settles it.
  // Music that played when the page was loaded again counts as that too.
  const [left] = useState(leftPlaying)
  const resumeRef = useRef(Boolean(left))
  // Device ids this app's player had before a reconnect (Spotify may still
  // report music "playing" on them for a while).
  const pastIdsRef = useRef(new Set(left?.ids))
  const reconnectRef = useRef(() => {})
  const startOverRef = useRef(() => {})
  // When you last moved the volume slider: Spotify's own idea of the volume runs
  // a moment behind, and would make the slider jump back.
  const volAtRef = useRef(0)
  const volTimer = useRef(0)
  const volLaterRef = useRef(null) // one chosen while the player here wasn't connected
  const seekAtRef = useRef(0) // when you last moved to another place in the song
  const volumeFrom = (dev, o) => (Date.now() - volAtRef.current < 4000 ? o.volume : dev?.volume_percent ?? o.volume)
  const outputRef = useRef(output)
  outputRef.current = output
  const fallbackRef = useRef(fallbackContext)
  fallbackRef.current = fallbackContext
  const sRef = useRef(s)
  sRef.current = s
  const local = Boolean(deviceId && sdkActive)
  // You chose the Spotify app, so what you play next doesn't go to the player here,
  // also while that is still the one in use. Unless you moved the music here yourself
  // since then (from Spotify on your phone, say) and it does work, or it came here
  // because the Spotify app isn't open.
  const movedHereRef = useRef(false)
  const byDefaultRef = useRef(false) // that last reason
  const notHere = () => outputRef.current !== 'app' && (failedRef.current || !movedHereRef.current)
  const letGo = () => { wantPlayRef.current = resumeRef.current = false } // no more help for the player here
  useEffect(() => { movedHereRef.current = byDefaultRef.current = false }, [output])
  useEffect(() => {
    if (!inAppFailed) return
    movedHereRef.current = false
    if (output !== 'app') letGo()
  }, [output, inAppFailed])
  // Where the sound of the in-app player is: more exact than its state (clock.js).
  const clockRef = useRef(null)
  const sound = (clockRef.current ||= soundClock())
  // And the sound of another device, by what the Web API says.
  const farRef = useRef(null)
  const far = (farRef.current ||= pollClock())

  // The same goes for shuffle and repeat, just after you pressed them.
  const modeAtRef = useRef(0)
  const withModes = (o, n) => (Date.now() - modeAtRef.current < 3000 ? { ...n, shuffle: o.shuffle, repeat: o.repeat } : n)
  // Presses of one button go out one after another: side by side, Spotify may take
  // them in the wrong order. One that a newer press has replaced is not sent.
  const modePressRef = useRef({}) // the newest press of each of the two buttons
  const setMode = async (mode, send) => {
    const [button] = Object.keys(mode)
    const before = modePressRef.current[button]
    let over
    const press = modePressRef.current[button] = { over: new Promise((r) => { over = r }) }
    const newest = () => modePressRef.current[button] === press
    const show = () => { modeAtRef.current = Date.now(); setS((o) => ({ ...o, ...mode })) }
    show()
    try {
      if (before) {
        // (Not for ever: a request that is never answered mustn't block the button.)
        await Promise.race([before.over, sleep(10000)])
        if (!newest()) return
        show() // the wait may have outlasted the 3 s above
      }
      await onActive(send)
    } catch (e) {
      if (newest()) modeAtRef.current = 0
      throw e
    } finally { over() }
  }

  // When music was last sent to the player here (0: not, or elsewhere since).
  const hereAtRef = useRef(0)
  const sendTo = async (id, fn) => {
    const note = () => { hereAtRef.current = id === deviceRef.current ? Date.now() : 0 }
    note()
    if (hereAtRef.current) deadRef.current = false
    try { const r = await fn(id); note(); return r } catch (e) { hereAtRef.current = 0; throw e }
  }

  const sdkNow = () => Promise.resolve(playerRef.current?.getCurrentState?.()).catch(() => null)

  // 1. Start the in-app player, and keep it connected and playing.
  useEffect(() => {
    let player
    let cancelled = false
    let retryTimer = 0
    let watchdog = 0
    let attempts = 0
    let authRetries = 0
    let misses = 0
    let lastToken = null
    let asks = [] // the SDK's questions for a token that have no answer yet
    let tries = 0
    let everPlayed = false // heard, that is
    let playErrors = []
    let gaveUp = false // it was found not to work here, and nothing was heard since
    let badStarts = 0
    let againTimer = 0 // not 0: a new try is about to be made
    const notAgain = () => { clearTimeout(againTimer); againTimer = 0 }
    const againIn = (ms, fn) => { notAgain(); againTimer = setTimeout(() => { againTimer = 0; fn() }, ms) }
    let lastPlayingUri = null
    let lastLocalAt = 0
    const setDevice = (id) => {
      if (deviceRef.current && deviceRef.current !== id) pastIdsRef.current.add(deviceRef.current)
      deviceRef.current = id
      if (!id) usableRef.current = null
      setDeviceId(id)
    }
    const schedule = (ms) => { clearTimeout(retryTimer); retryTimer = setTimeout(connect, ms) }
    const backoff = () => Math.min(30000, 1500 * 2 ** Math.min(attempts, 5))
    // Was music playing here when the player dropped out?
    // (Or about to again, when it drops out twice in a row.)
    const wasPlayingHere = () => Boolean(resumeRef.current) || ((wantPlayRef.current || askedRef.current) && (Boolean(sdkStateRef.current) || Date.now() - lastLocalAt < 15000))

    // The note for the next page (see leftPlaying). If the music carried on from one,
    // nothing is written for the first 20 s, except when the page is `ending` in good
    // order: should playing itself be what crashes it, the next one stays paused.
    const born = Date.now()
    const leaveNote = (ending) => {
      if (!isDesktop()) return
      const ids = [...pastIdsRef.current, deviceRef.current].filter(Boolean), dev = sRef.current.device?.id
      const here = isLoggedIn() && wasPlayingHere() && (!dev || ids.includes(dev))
      if (here && left && !ending && Date.now() - born < 20000) return
      try {
        if (here) sessionStorage.setItem(HERE, JSON.stringify({ ids: ids.slice(-5), at: Date.now() }))
        else sessionStorage.removeItem(HERE)
      } catch { /* ignore */ }
    }
    const pageEnds = () => leaveNote(true)
    try { sessionStorage.removeItem(HERE) } catch { /* ignore */ } // it is used once
    window.addEventListener('pagehide', pageEnds)
    const notes = setInterval(leaveNote, 5000)

    // Every new try to connect asks for a token. Only the newest question looks for
    // one (at once, not after the wait the last one had got to), and answers them all:
    // otherwise they pile up while there is no network, each asking on its own.
    const giveToken = async (cb) => {
      const mine = asks = [...asks, cb]
      const over = () => cancelled || asks !== mine
      const t = await tokenForSdk(lastToken, over)
      if (over()) return
      asks = []
      lastToken = t
      mine.forEach(async (answer) => answer(t)) // (async: one that fails doesn't hold up the rest)
    }

    async function connect() {
      if (cancelled || !player) return
      const mine = ++tries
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
      // (A late no to an earlier try says nothing about the newest one.)
      if (!ok && !cancelled && mine === tries) { clearTimeout(watchdog); schedule(backoff()) }
    }

    // Starts a fresh connection. `resume`: play on once reconnected (by
    // default: if music was playing here).
    const reconnect = ({ resume, delay = 500 } = {}) => {
      if (cancelled) return
      if (!player) { attempts = 0; setConnection('connecting'); boot(); return }
      resumeRef.current = resume ?? wasPlayingHere()
      attempts = 0
      authRetries = 0
      setConnection('connecting')
      setDevice(null)
      player.disconnect()
      schedule(delay)
    }
    reconnectRef.current = reconnect

    // Starts all over with a new copy of Spotify's player, as opening the app again would.
    // `resume`: play on once it is connected.
    const startOver = ({ resume = false } = {}) => {
      if (cancelled) return
      clearTimeout(watchdog)
      notAgain()
      resumeRef.current = resume
      deadRef.current = false
      attempts = authRetries = 0
      setConnection('connecting')
      if (player) {
        // (Otherwise this one goes on answering for the new one.)
        for (const ev of SDK_EVENTS) { try { player.removeListener(ev) } catch { /* not in this version */ } }
        try { player.disconnect() } catch { /* it never got going */ }
        player = playerRef.current = null
        onState(null)
        dropSdk()
      }
      setDevice(null)
      boot()
    }
    startOverRef.current = startOver

    // Is music to play here? (A press that hasn't got to Spotify yet sees to that itself.)
    const toPlay = () => Boolean(wantPlayRef.current || resumeRef.current)

    // There is sound here, so it does work.
    const heard = () => {
      everPlayed = true
      playErrors = []
      badStarts = 0
      gaveUp = retriedRef.current = deadRef.current = false
      if (!failedRef.current) return
      setFailed(false)
      setSdkError((e) => (e?.startsWith(IN_APP_FAILED) || e === NOWHERE ? null : e))
    }
    const failed = (message) => {
      notAgain()
      playErrors = []
      const asked = wantPlayRef.current || askedRef.current
      gaveUp = true
      setFailed(true)
      setSdkError(outputRef.current !== 'app' && asked ? NOWHERE : `${IN_APP_FAILED} (${message}). Press play to try again.`)
    }

    // What the in-app player says it is doing.
    const onState = (st) => {
      const prev = sdkStateRef.current
      sdkStateRef.current = st
      setSdkActive(Boolean(st))
      if (!st) return
      if (!prev && outputRef.current !== 'app' && !resumeRef.current) movedHereRef.current = true
      lastLocalAt = Date.now()
      const other = Boolean(prev) && sdkUri(prev) !== sdkUri(st)
      const late = !st.paused && lateRef.current && sdkUri(st) !== lateRef.current && Date.now() - pauseAtRef.current < 5000
      if (late) { lateRef.current = null; pauseAtRef.current = Date.now(); setTimeout(() => player.pause()) }
      // The end of a song on its own: it is back at its start. (The look every 2 s
      // misses that if you had just moved to its last seconds.)
      if (st.paused && prev && !prev.paused && !other && st.position < 1500 && sound.now() > sdkDuration(st) - 4000) stuck.end = true
      if (st.paused) sound.jump(st.position, false)
      // It has to load first: the state counts on during that, the sound doesn't.
      else if (st.loading || !prev || other) sound.jump(st.position, true, other)
      else if (prev.paused) sound.jump(st.position, false)
      // Moved to another place in the song, for example from your phone. (Just
      // after the slider here was moved it can be a report from before that.) The
      // state is a little behind the sound by itself, never far ahead of it.
      else if (Date.now() - seekAtRef.current > 300) {
        const d = st.position - (sound.now() ?? st.position)
        if (d < -600 || d > 250) sound.jump(st.position)
      }
      if (!st.paused && !st.loading) sound.loaded()
      if (!st.paused && !late) {
        wantPlayRef.current = true
        askedRef.current = null
        if (resumeRef.current === 'tried') resumeRef.current = false
        lastPlayingUri = sdkUri(st)
      } else if (Date.now() - pauseAtRef.current < 3000) {
        // The pause just pressed in the app: on purpose, wherever in the song it is.
        wantPlayRef.current = askedRef.current = false
      } else if (prev && !prev.paused && sdkUri(prev) === sdkUri(st)) {
        // Paused in the middle of a song (with a media key, or from Spotify on your
        // phone): that was on purpose. Paused right at the end or start of a song
        // is the player changing songs, so leave it be.
        const d = sdkDuration(st)
        if (st.position > 2000 && (!d || st.position < d - 4000)) wantPlayRef.current = askedRef.current = false
      } else if (!prev && Date.now() - playAtRef.current > 10000) {
        // Music was just moved here from another device, paused: keep it paused.
        wantPlayRef.current = false
      }
      setS((o) => withModes(o, fromSdk(o, st)))
      leaveNote()
    }

    // Loads Spotify's player. No network yet (the app opened together with the
    // computer, say) is not a reason to give up: keep trying.
    let booting = false
    async function boot() {
      clearTimeout(retryTimer)
      if (cancelled || player || booting) return
      booting = true
      try { await loadSdk() } catch {
        booting = false
        if (cancelled) return
        if (++attempts > 3) setConnection('failed')
        retryTimer = setTimeout(boot, backoff())
        return
      }
      booting = false
      if (cancelled) return
      attempts = 0
      player = new window.Spotify.Player({
        name: 'Aesthetic Player',
        getOAuthToken: giveToken,
        volume: savedVolume() / 100,
        // Song title, cover and buttons in the system's own media controls (lock
        // screen, notification area), and the keyboard's media keys.
        enableMediaSession: true,
      })
      player.addListener('ready', ({ device_id }) => {
        clearTimeout(watchdog)
        attempts = 0
        authRetries = 0
        misses = 0
        setDevice(device_id)
        setConnection('ready')
        if (volLaterRef.current !== null) player.setVolume(volLaterRef.current / 100).catch(() => {})
        volLaterRef.current = null
      })
      player.addListener('not_ready', () => {
        // Spotify lost this player: connect again, and carry on if it was playing.
        reconnect({ delay: 2000 })
      })
      // It could not start. Often that is only for a moment (the copy protection that
      // the system is still getting ready, say): try again with a new one first.
      player.addListener('initialization_error', ({ message }) => {
        clearTimeout(watchdog)
        setDevice(null) // (it can be connected all the same, and would take songs without a sound)
        if (!gaveUp && ++badStarts < 3) {
          setConnection('connecting')
          againIn(2000 * badStarts, () => startOver({ resume: toPlay() }))
          return
        }
        setConnection('failed')
        failed(message)
      })
      player.addListener('authentication_error', async ({ message }) => {
        // Usually a token that expired while the computer slept: get a new one and retry.
        clearTimeout(watchdog)
        const resume = wasPlayingHere(), since = Date.now()
        if (authRetries++ < 3) {
          await getToken({ force: true }).catch(() => {})
          const n = authRetries
          reconnect({ resume: resume && pauseAtRef.current < since, delay: 1000 * n }) // (not if pause was pressed meanwhile)
          authRetries = n
        } else {
          setDevice(null)
          setConnection('failed')
          setSdkError(message)
        }
      })
      player.addListener('account_error', () => { clearTimeout(watchdog); setConnection('failed'); setSdkError('Playing inside the app needs Spotify Premium.') })
      // One song failing to load is not the player failing: the watchdog below
      // skips past it. Only if songs keep failing one after another is the in-app
      // player itself the problem. Nothing heard here yet, it takes fewer: the first
      // times it is connected anew and told to play on.
      player.addListener('playback_error', ({ message }) => {
        if (/no list was loaded/i.test(message)) return // a button pressed with no song here
        // The song from last time, which nobody asked to hear yet.
        if (!everPlayed && !toPlay() && !askedRef.current) { deadRef.current = true; return }
        // The player goes on to the next song by itself, and the cause is often the same
        // for that one: all of it is one try.
        if (!everPlayed && !gaveUp && (againTimer || !deviceRef.current)) return
        const now = Date.now()
        playErrors = playErrors.filter((t) => now - t < 60000).concat(now)
        if (playErrors.length >= (everPlayed ? 4 : gaveUp ? 1 : 3)) return failed(message)
        if (everPlayed) return
        const again = () => {
          if (everPlayed || !deviceRef.current) return // it got going, or is connecting already
          if (toPlay()) (playErrors.length > 1 ? startOver : reconnect)({ resume: true })
          else if (askedRef.current) againIn(1500, again)
        }
        againIn(1500, again)
      })
      player.addListener('player_state_changed', onState)
      let lastPos = 0
      try {
        player.addListener('progress', ({ position }) => {
          sound.heard(position)
          if (lastPos && position > lastPos) heard()
          lastPos = position
        })
      } catch { /* not in this version */ }
      playerRef.current = player
      connect()
    }
    boot()

    // Back online: if the player isn't connected, try now instead of waiting.
    const online = () => {
      if (deviceRef.current) return
      attempts = 0
      if (player) schedule(300)
      else boot()
    }
    window.addEventListener('online', online)

    // Every 45 s, check that Spotify still lists this player. If it has quietly
    // dropped it twice in a row (it happens, with no event), connect again —
    // but never while music is playing here: Spotify's list is sometimes just
    // behind, and reconnecting would stop the song.
    const health = setInterval(async () => {
      const id = deviceRef.current
      if (!id || !player || outputRef.current !== 'app') return
      const list = await sp.getDevices().catch(() => null)
      if (!list) return
      if (list.some((d) => d.id === id)) { misses = 0; return }
      const st = await Promise.resolve(player.getCurrentState()).catch(() => null)
      if (st && !st.paused) return
      if (++misses >= 2) { misses = 0; reconnect({ resume: false }) }
    }, 45000)

    // The watchdog: while you want music playing here, check every 2 s that it
    // really is, and get it going again if it stalled.
    let stuck = { uri: null, since: 0, tries: 0, from: Infinity } // from: playing well since here
    let busyUntil = 0
    const nudge = async (fn) => { busyUntil = Date.now() + 5000; try { await fn() } catch { /* next check tries the next step */ } }
    const watch = setInterval(async () => {
      if (!player || !deviceRef.current || !wantPlayRef.current || Date.now() < busyUntil) return
      const st = await Promise.resolve(player.getCurrentState()).catch(() => null)
      // Nothing loaded here: music was moved to another device, or never started.
      if (!st) return
      const uri = sdkUri(st)
      const d = sdkDuration(st)
      if (uri !== stuck.uri) stuck = { uri, since: 0, tries: 0, from: Infinity }
      // The player can also hang while saying it's playing: its position then
      // runs on past the end of the song.
      const overrun = !st.paused && d && st.position > d + 2500
      if (!st.paused && !overrun) {
        stuck.since = 0
        stuck.end = d && st.position > d - 4000 // (once it's over, a song on its own is back at its start)
        // 15 s further into the song: it got over the last stall, so the next one
        // starts at the first step again. (A repeated song never changes its uri.)
        if (st.loading || st.position < stuck.from) stuck.from = st.position
        // (It counts as heard then, for a player that sends no "progress". But one that
        // has no sound counts on just the same after an error.)
        else if (st.position - stuck.from > 15000) { stuck.tries = 0; if (!failedRef.current && !playErrors.length) heard() }
        return
      }
      stuck.from = Infinity
      if (st.loading) return
      if (!stuck.since) { stuck.since = Date.now(); return }
      // Give the player a few seconds: it pauses briefly between songs on its own.
      if (Date.now() - stuck.since < (st.paused ? 3500 : 6000)) return
      stuck.since = 0
      const next = st.track_window?.next_tracks?.length > 0
      const atEnd = d && st.position >= d - 3000
      const over = atEnd || (stuck.end && st.position < 1500 && !st.repeat_mode)
      if (st.paused && over && !next) { wantPlayRef.current = stuck.end = false; return } // the end of the list
      if (st.paused && st.position < 1500 && !st.track_window?.previous_tracks?.length && lastPlayingUri && lastPlayingUri !== uri) {
        // Went back to the first song: the album or playlist finished.
        wantPlayRef.current = false
        return
      }
      const step = ++stuck.tries
      if (step === 1) {
        if (atEnd || overrun) await nudge(() => (next ? player.nextTrack() : player.pause()))
        else await nudge(() => { player.activateElement?.(); return player.resume() })
      } else if (step === 2 && next) {
        // This song won't play (unavailable, or it won't load): skip it.
        await nudge(() => player.nextTrack())
      } else if (step <= 3) {
        await nudge(async () => reconnect({ resume: true }))
      } else {
        wantPlayRef.current = false
        setSdkError('Playback stopped and could not be restarted. Press play to try again.')
      }
    }, 2000)

    return () => {
      pageEnds() // (the screen is rebuilt after an error, or you logged out)
      window.removeEventListener('pagehide', pageEnds)
      clearInterval(notes)
      cancelled = true
      clearTimeout(retryTimer)
      clearTimeout(watchdog)
      notAgain()
      clearInterval(health)
      clearInterval(watch)
      window.removeEventListener('online', online)
      player?.disconnect()
    }
  }, [])

  // Once connected: wait until Spotify lists this player, then make it the
  // active device, so it is ready to play straight away and other apps (and the
  // mini player) see it. Music already playing somewhere else is left alone,
  // unless it was playing here a moment ago (then it carries on here).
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
      if (outputRef.current !== 'app' && !resumeRef.current) return
      const elsewhere = (p) => p?.is_playing && p.device?.id && p.device.id !== deviceId && !pastIdsRef.current.has(p.device.id)
      if (resumeRef.current) {
        // One request often fails just after a reconnect: keep trying for half a
        // minute, looking again each time whether you still want it and where
        // the music is. (Pressing pause clears resumeRef; the 0 is the last try.)
        for (const wait of [1000, 2000, 4000, 8000, 15000, 0]) {
          const p = await sp.getPlayback().catch(() => undefined)
          if (!live || !resumeRef.current) return
          if (elsewhere(p)) { wantPlayRef.current = resumeRef.current = false; return }
          resumeRef.current = 'tried'
          if (p !== undefined) {
            wantPlay()
            if (await sp.transfer(deviceId, true).then(() => true, () => false)) break
            if (!live || !resumeRef.current) return
          }
          if (!wait) {
            wantPlayRef.current = resumeRef.current = false
            setSdkError('Playback stopped and could not be restarted. Press play to try again.')
            return
          }
          await sleep(wait)
          if (!live || !resumeRef.current) return
        }
      } else {
        const p = await sp.getPlayback().catch(() => undefined)
        if (!live || p === undefined || p?.device?.id === deviceId || elsewhere(p)) return
        // Picks up where you left off (Spotify remembers the last song), paused.
        await sp.transfer(deviceId, false).catch(() => {})
      }
      await sleep(600)
      if (!live) return
      resumeRef.current = false
      refreshRef.current?.({ full: true })
    })()
    return () => { live = false }
  }, [deviceId])

  // Waits (at most `ms`) for the in-app player to be connected and known to Spotify.
  // (Not once it turns out that it can't play.)
  const waitForDevice = useCallback(async (ms = 12000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (usableRef.current && usableRef.current === deviceRef.current) return usableRef.current
      await sleep(200)
      if (failedRef.current) return null
    }
    return deviceRef.current
  }, [])

  // 2. Keep the screen in step with what is playing, here or anywhere.
  // Playing here, the in-app player knows best and costs nothing to ask; the Web
  // API runs a second or so behind it (when a song ends it would briefly report
  // the old one again, and the screen would flick back to it). It is only asked
  // every 10 s then, to notice music being moved to another device, which keeps
  // the app well clear of Spotify's rate limits.
  const tickRef = useRef(0)
  const askRef = useRef({ last: 0, used: 0, again: 0 }) // the questions to the Web API, numbered
  const again = (ms) => { clearTimeout(askRef.current.again); askRef.current.again = setTimeout(() => refreshRef.current({ full: true }), ms) }
  const refresh = useCallback(async ({ full = false } = {}) => {
    const id = deviceRef.current
    let st = id ? await sdkNow() : null
    // (Music that went to another device can leave a state behind here.)
    const dev = sRef.current.device?.id, here = !dev || dev === id
    if (st && here && !full && tickRef.current++ % 4 !== 0) {
      setS((o) => withModes(o, { ...fromSdk(o, st), device: localDevice(id, o) }))
      return
    }
    let p
    const n = ++askRef.current.last
    let asked = Date.now()
    try { p = await sp.getPlayback(() => { asked = Date.now() }) } catch {
      // Network hiccup: show what the in-app player says (now, this can have taken
      // a while), try the API next time.
      if (st) st = await sdkNow()
      if (st) setS((o) => withModes(o, { ...fromSdk(o, st), device: localDevice(id, o) }))
      return
    }
    const came = Date.now()
    if (n < askRef.current.used) return // a later question was answered first
    askRef.current.used = n
    const sent = Date.now() - hereAtRef.current < 5000 // music was just sent here
    // Ask the in-app player again: its answer from before the Web API's is old by
    // now, which would set the song (and the lyrics) back by that much.
    // (Just after music was sent here it may only now have a state at all.)
    if (st || (sent && id)) st = await sdkNow()
    const away = p?.device?.id && p.device.id !== id
    // The Web API can still tell of the device the music was on before. Once the screen
    // shows the song from here, that must not bring the old one back.
    const behind = away && sent && st && sdkUri(st) === sRef.current.track?.uri
    if (behind) again(700)
    // Another device plays, or was playing and is paused now.
    const elsewhere = away && !behind && (p.is_playing || (p.device.id === sRef.current.device?.id && !sound.alive()))
    if (st && !elsewhere) {
      setSdkActive(true)
      setS((o) => {
        const dev = p?.device?.id === id ? p.device : localDevice(id, o)
        return withModes(o, { ...fromSdk(o, st), volume: volumeFrom(dev, o), device: dev })
      })
      return
    }
    // Moved to another device, and nobody told the in-app player.
    if (st && !sound.alive()) setSdkActive(false)
    if (!p) { setS((o) => ({ ...o, device: null, paused: true })); return }
    const track = toTrack(p.item)
    // A podcast or an advert comes without a song: the one from before isn't playing any more.
    const notSong = !track && (p.currently_playing_type === 'episode' || p.currently_playing_type === 'ad')
    const where = far.heard({ key: track?.uri, playing: p.is_playing, pos: p.progress_ms ?? 0, asked, came, stamp: p.timestamp })
    if (!where) { again(400); return }
    if (where.unsure) again(700)
    setS((o) => withModes(o, {
      ...o,
      // Keep the same object while the song is the same, so nothing reloads.
      track: notSong ? null : !track || track.uri === o.track?.uri ? o.track : track,
      notSong,
      paused: !p.is_playing,
      position: where.position,
      at: where.at,
      volume: volumeFrom(p.device, o),
      device: p.device,
      context: p.context?.uri || null,
      shuffle: p.shuffle_state ?? o.shuffle,
      repeat: p.repeat_state || o.repeat,
      upcoming: null,
    }))
  }, [])
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  useEffect(() => {
    const now = () => { if (document.visibilityState === 'visible') refresh({ full: true }) }
    refresh({ full: true })
    const id = setInterval(() => refresh(), 2500)
    document.addEventListener('visibilitychange', now)
    return () => { clearInterval(id); clearTimeout(askRef.current.again); document.removeEventListener('visibilitychange', now) }
  }, [refresh])
  // On another device: ask right after the song should have ended, so the next
  // one's lyrics don't start late.
  useEffect(() => {
    if (local || s.paused || !s.track?.duration) return
    const left = s.track.duration - s.position - (Date.now() - s.at)
    if (left < 0) return
    const id = setTimeout(() => refreshRef.current({ full: true }), left + 250)
    return () => clearTimeout(id)
  }, [local, s.paused, s.track, s.position, s.at])

  // Plays in this app after all, also when that went wrong before: whatever it was
  // may be over, so it gets a new player then.
  const playHere = async () => {
    movedHereRef.current = true
    if (failedRef.current) {
      retriedRef.current = true
      setFailed(false)
      setSdkError(null)
      startOverRef.current()
    }
    return await waitForDevice(15000)
  }
  // The same, for want of the Spotify app.
  const playHereInstead = () => {
    if (outputRef.current !== 'app') byDefaultRef.current = true
    return playHere()
  }

  // Which device should "play this" commands go to?
  const target = useCallback(async (press) => {
    const working = outputRef.current === 'app' && !failedRef.current
    if (working) {
      // Just opened: give the in-app player a moment to connect rather than
      // failing with "no device found".
      const id = deviceRef.current && usableRef.current === deviceRef.current ? deviceRef.current : await waitForDevice()
      if (id || !isLast(press)) return id
    }
    const cur = sRef.current.device?.id
    // Of this app's players only the one it has now can play, and that one only if it
    // is to. (Spotify goes on listing the earlier ones for a while.)
    const here = (d) => d.id === deviceRef.current
    const others = (await sp.getDevices()).filter((d) => !here(d) && !pastIdsRef.current.has(d.id))
    const computer = others.find((d) => d.type === 'Computer')
    // The Spotify app was opened since the music came here for want of it.
    if (outputRef.current !== 'app' && byDefaultRef.current && computer) return computer.id
    if (cur && cur === deviceRef.current && !failedRef.current && !notHere()) return cur
    const other = others.find((d) => d.id === cur) || others.find((d) => d.is_active) || computer
    if (other || !isLast(press)) return other?.id
    // No Spotify app is open on this computer. That must not keep the music from
    // playing: then it is played here, whatever was chosen. Only where that has gone
    // wrong twice does it go to a device that isn't in use (a phone, say).
    const asleep = others[0]
    if (asleep && failedRef.current && retriedRef.current) return asleep.id
    if (!working) {
      const id = await playHereInstead()
      if (id || !isLast(press)) return id
    }
    if (asleep) return asleep.id
    if (!working || failedRef.current) throw new Error(NOWHERE)
    reconnectRef.current({ resume: false })
    throw new Error('Still connecting to Spotify. Try again in a few seconds.')
  }, [waitForDevice])

  // Sends a command to the target device. If Spotify says it doesn't know the
  // device, make it the active one and try again; if that fails too, reconnect
  // the in-app player and try once more. Stops quietly once something else was
  // pressed after `press`, so that never comes on top of it.
  const send = useCallback(async (press, fn) => {
    const go = async () => {
      const r = await sendTo(id, fn)
      press.here = id === deviceRef.current || pastIdsRef.current.has(id) // (it may be connecting again by now)
      // Pause was pressed while this was on its way: so it isn't to play after all.
      if (pickRef.current === null && pauseAtRef.current) {
        pauseAtRef.current = Date.now()
        await sp.pause(id).catch(() => {})
      }
      return r
    }
    let id = await target(press)
    if (!isLast(press)) return
    try { return await go() } catch (e) {
      if (!isDeviceMissing(e)) throw e
    }
    if (!isLast(press)) return
    await sp.transfer(id, false).catch(() => {})
    await sleep(800)
    if (!isLast(press)) return
    try { return await go() } catch (e) {
      if (!isDeviceMissing(e)) throw e
      if (!isLast(press)) return
      if (id !== deviceRef.current) {
        // It is gone, such as a Spotify app that was just closed: play here then.
        id = await playHereInstead()
        if (!isLast(press)) return
        if (!id) throw new Error(NOWHERE)
        return go()
      }
    }
    reconnectRef.current({ resume: false })
    await sleep(1000)
    id = await waitForDevice(15000)
    if (!isLast(press)) return
    if (!id) throw new Error('Could not reach Spotify. Check your internet connection and try again.')
    return go()
  }, [target, waitForDevice])

  // Commands for whatever is playing right now, wherever it is (pause, next,
  // seek…). Unlike `send`, these never move the music to this app: if Spotify
  // says no device is active, nothing is playing anywhere to act on.
  const onActive = useCallback(async (fn, { quiet = false } = {}) => {
    try { return await fn(sRef.current.device?.id) } catch (e) {
      if (!isDeviceMissing(e)) throw e
      if (quiet) return null
      throw new Error('Nothing is playing right now. Press play first.')
    }
  }, [])

  const run = useCallback(async (fn) => {
    far.pressed(Date.now())
    try { await fn(); far.pressed(Date.now()); setTimeout(() => refresh({ full: true }), 400) } catch (e) { setSdkError(friendly(e)) }
  }, [refresh])

  const wake = () => playerRef.current?.activateElement?.()

  // Plays a context (album, playlist…), or a list of songs if that fails.
  const startPlaying = (press, body, fallbackUris) => send(press, async (id) => {
    // Not once something else was picked, or pause pressed.
    const wanted = () => isLast(press) && askedRef.current !== false
    const whole = () => sp.play({ deviceId: id, ...body, still: wanted })
    // Too busy: the song alone would be refused too. Never answered: the album may
    // well be playing already, so don't cut it down to one song.
    const hopeless = (e) => isDeviceMissing(e) || e.status === 429 || e.name === 'TimeoutError'
    try { return await whole() } catch (e) {
      if (hopeless(e) || !fallbackUris?.length) throw e
      // A server error, or no connection, says nothing against the album: ask for
      // it once more before playing the song alone, after which the music stops.
      if (!e.status || e.status >= 500) {
        await sleep(1000)
        if (!wanted()) return
        try { return await whole() } catch (again) { if (hopeless(again)) throw again }
      }
      if (!wanted()) return
      return sp.play({ deviceId: id, uris: fallbackUris, offsetUri: fallbackUris.includes(body.offsetUri) ? body.offsetUri : undefined, still: wanted })
    }
  })

  // "Play this": `what` was chosen, `fn` asks Spotify for it. Gives this press back.
  const playNew = async (what, fn) => {
    const mine = askedRef.current = pickRef.current = { at: Date.now() }
    wake(); playAtRef.current = Date.now(); pauseAtRef.current = 0; setChosen(what)
    try { await fn(mine) } catch (e) {
      if (!isLast(mine)) return mine
      // (Nor should a reconnect meanwhile play the old song.)
      if (askedRef.current === mine) { askedRef.current = null; if (!wantPlayRef.current) resumeRef.current = false }
      throw e
    }
    if (mine.here === false && isLast(mine)) { askedRef.current = null; letGo() }
    // Not if it has played and was paused again since.
    if (askedRef.current === mine) { askedRef.current = null; wantPlay() }
    return mine
  }

  // How far into the song it is, by what is heard here or else by the last report.
  const placeOf = (o) => {
    if (o.paused) return o.position
    // (Now and then the in-app player plays without having told what.)
    const here = local || (deviceId && o.device?.id === deviceId && sound.alive())
    return (here ? sound.now() : null) ?? o.position + (Date.now() - o.at)
  }

  const controls = {
    playContext: (contextUri, offsetUri) => run(() => playNew({ context: contextUri, uri: offsetUri }, (press) => startPlaying(press, { contextUri, offsetUri }))),
    playUris: (uris, offsetUri) => run(() => playNew({ context: null, uri: offsetUri }, (press) => send(press, (id) => sp.play({ deviceId: id, uris, offsetUri, still: () => isLast(press) })))),
    // One song: play it from its album, so the music carries on after it
    // (on its own it would play once and stop).
    playTrack: (uri, albumUri) => run(() => playNew({ context: albumUri || null, uri }, async (press) => {
      const ctx = albumUri || await sp.getTrack(uri.split(':')[2]).then((t) => t?.album?.uri).catch(() => null)
      if (ctx) await startPlaying(press, { contextUri: ctx, offsetUri: uri }, [uri])
      else await send(press, (id) => sp.play({ deviceId: id, uris: [uri], still: () => isLast(press) }))
    })),
    shuffleContext: (contextUri, total = 0) => run(async () => {
      const press = await playNew({ context: contextUri }, (press) => send(press, (id) => sp.play({ deviceId: id, contextUri, still: () => isLast(press), offsetPosition: total > 1 ? Math.floor(Math.random() * total) : undefined })))
      if (isLast(press)) await sp.setShuffle(true).catch(() => {})
    }),
    toggle: () => run(async () => {
      const pl = playerRef.current
      const cur = sRef.current
      // Found not to work here: nothing sounds then, whatever it says, so this is Play.
      const failed = local && failedRef.current
      const away = notHere(), here = local && !away && !failed
      if (!cur.paused && !failed) {
        wantPlayRef.current = askedRef.current = resumeRef.current = false
        lateRef.current = Date.now() - pickRef.current?.at < 15000 ? cur.track?.uri : null
        pickRef.current = null
        pauseAtRef.current = Date.now()
        setS((o) => ({ ...o, paused: true, position: placeOf(o), at: Date.now() }))
        if (local) return pl.pause()
        return onActive((id) => sp.pause(id), { quiet: true })
      }
      wake()
      // A song you just picked is on its way: that is what will play.
      if (!here && askedRef.current) return
      if (away) letGo()
      else wantPlay()
      if (here && deadRef.current) return startOverRef.current({ resume: true })
      if (here) return pl.resume()
      const press = pickRef.current = {}
      await send(press, async (id) => {
        if (cur.device?.id === id) return sp.play({ deviceId: id })
        // Nothing playing here yet: carry on with what Spotify last played...
        try { return await sp.transfer(id, true) } catch (e) {
          // ...or, if it has nothing to carry on with, start the selected playlist.
          if (!isDeviceMissing(e) || !fallbackRef.current) throw e
          // (Liked Songs has no address of its own: it gives its songs)
          const from = typeof fallbackRef.current === 'function' ? { uris: await fallbackRef.current() } : { contextUri: fallbackRef.current }
          if (from.uris?.length === 0) throw e
          if (isLast(press)) return sp.play({ deviceId: id, ...from })
        }
      }).catch((e) => { if (isLast(press)) throw e })
      if (!isLast(press)) return
      if (press.here === false) letGo()
      else if (away && press.here) wantPlay() // the Spotify app isn't open
    }),
    next: () => run(() => { pauseAtRef.current = 0; if (!notHere()) wantPlay(); return local ? playerRef.current.nextTrack() : onActive((id) => sp.next(id)) }),
    prev: () => run(() => { pauseAtRef.current = 0; return local ? playerRef.current.previousTrack() : onActive((id) => sp.previous(id)) }),
    seek: (ms) => {
      seekAtRef.current = Date.now()
      sound.jump(ms)
      far.jump(ms, Date.now())
      setS((o) => ({ ...o, position: ms, at: Date.now() }))
      run(() => (local ? playerRef.current.seek(ms) : onActive((id) => sp.seek(ms, id), { quiet: true })))
    },
    // Called for every step while the slider moves. In the app that costs
    // nothing; over the internet only the place where it stops is sent.
    setVol: (pct) => {
      volAtRef.current = Date.now()
      setS((o) => ({ ...o, volume: pct }))
      clearTimeout(volTimer.current)
      // It is meant for the player here unless another device has the music, also
      // with no song loaded yet, when Spotify has no player to pass it on to.
      const dev = sRef.current.device?.id
      const here = local || (output === 'app' && !inAppFailed && (!dev || dev === deviceRef.current || pastIdsRef.current.has(dev)))
      if (here) {
        try { localStorage.setItem(VOLUME, String(pct)) } catch { /* ignore */ }
        // Still connecting, it may not take this yet: give it again once it has.
        if (!deviceRef.current) volLaterRef.current = pct
        playerRef.current?.setVolume(pct / 100).catch(() => {})
      }
      // Without a song here Spotify is asked too, as for any other device.
      if (!local) {
        volTimer.current = setTimeout(() => onActive((id) => sp.setVolume(pct, id), { quiet: true }).catch((e) => setSdkError(friendly(e))), 200)
      }
    },
    // Lines a song up on whatever is playing, here or on another device. Throws
    // (instead of showing the red note) so the caller can say what happened.
    queueAdd: async (uri) => {
      try { return await sp.addToQueue(uri, sRef.current.device?.id) } catch (e) {
        if (!isDeviceMissing(e)) throw e
        // Spotify forgot this app's player while it was paused: wake it, once.
        if (!sRef.current.track || !deviceRef.current || sRef.current.device?.id !== deviceRef.current) throw e
        await sp.transfer(deviceRef.current, !sRef.current.paused)
        await sleep(800)
        return sp.addToQueue(uri, deviceRef.current)
      }
    },
    toggleShuffle: () => run(() => {
      const on = !sRef.current.shuffle
      return setMode({ shuffle: on }, (id) => sp.setShuffle(on, id))
    }),
    // Off → repeat the playlist or album → repeat this song → off.
    cycleRepeat: () => run(() => {
      const mode = REPEAT[(REPEAT.indexOf(sRef.current.repeat) + 1) % 3]
      return setMode({ repeat: mode }, (id) => sp.setRepeat(mode, id))
    }),
    moveHere: () => run(async () => {
      wake()
      const play = !sRef.current.paused
      if (play) wantPlay()
      byDefaultRef.current = false
      const id = await playHere()
      if (id) await sendTo(id, (to) => sp.transfer(to, play))
    }),
    reconnect: () => { setSdkError(null); reconnectRef.current() },
  }

  // Position right now, smoothed between updates.
  const positionNow = () => {
    if (!s.track) return 0
    return Math.min(placeOf(s), s.track.duration)
  }

  return { ...s, chosen, local, deviceId, connection, sdkError, inAppFailed, clearError: () => setSdkError(null), positionNow, refresh, ...controls }
}
