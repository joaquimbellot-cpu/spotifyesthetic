import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getToken, handleCallback, isLoggedIn, logout } from './spotify/auth.js'
import { forgetLists, getLiked, getMe, getMyPlaylists, isSaved, recallLists, save, unsave } from './spotify/api.js'
import { keepPlaylists, keptPlaylists } from './kept.js'
import { IN_APP_FAILED, usePlayer } from './spotify/usePlayer.js'
import { songsAround, useAccent, useComeBack, useLoad, useStored, useWindowShown } from './util.js'
import { Login } from './components/Login.jsx'
import { Aesthetic } from './components/Aesthetic.jsx'
import { Focus } from './components/Focus.jsx'
import { LyricsMode } from './components/LyricsMode.jsx'
import { Settings } from './components/Settings.jsx'
import { Library } from './components/Library.jsx'
import { UpNote } from './components/UpNext.jsx'
import { useUpNext } from './useUpNext.js'
import { LIKED, PlaylistBarEditor, barPlaylists } from './components/PlaylistBar.jsx'
import { useFocusTimer } from './focusTimer.js'
import { useTopbar } from './topbar.js'
import { ErrorBoundary } from './ErrorBoundary.jsx'
import { LYRIC_DEFAULTS } from './lyricStyles.js'

const DEFAULTS = {
  mode: 'aes', clockSong: true, clock: '#5b9bff', glow: true, ring: 'warm', lyrics: true, video: true, videoOffset: 0, videoSharp: false,
  editStyle: false, vibe: true, lyricsDelay: 0, focusClock: true, output: 'app', playlist: null,
  barOrder: null, barHidden: [], songs: true, songsShrink: true, bigArt: false,
  bigLyrics: null, // the words on the big cover: yes, no, or (not chosen yet) as everywhere else
  ...LYRIC_DEFAULTS,
}

// On Linux the app can always play by itself. But one hiccup used to be enough to offer
// "Play through the Spotify app instead", and whoever took that has had to open Spotify
// ever since. So that choice is taken back there, once: made again, it stays.
const HERE_AGAIN = 'sound-here-again'
try {
  if (window.desktop?.platform === 'linux' && !localStorage.getItem(HERE_AGAIN)) {
    localStorage.setItem(HERE_AGAIN, '1')
    const kept = JSON.parse(localStorage.getItem('player-settings'))
    if (kept?.output === 'spotify') localStorage.setItem('player-settings', JSON.stringify({ ...kept, output: 'app' }))
  }
} catch { /* ignore */ }

// Timing is for right now: headphones differ, and so do videos. So it starts at zero.
const TIMING = ['lyricsDelay', 'videoOffset']

const NONE = [] // the playlists haven't loaded yet
const likedFirst = () => getLiked().then((l) => songsAround(l))
const LISTS_AGAIN = 2 * 60e3 // at most this often are the playlists asked for again
const NOT_ALLOWED = "Spotify says you're not allowed. Ask the person who shared the app to add your Spotify email in their Spotify developer dashboard."

export default function App() {
  const [authed, setAuthed] = useState(false)
  const [error, setError] = useState(null)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    handleCallback()
      .then(async (fresh) => {
        const token = getToken().catch(() => {})
        // What was on screen last time, unless you logged in anew: that may be another account.
        if (fresh) forgetLists()
        else recallLists()
        // A refresh that fails only because the network isn't up yet keeps you
        // logged in: the player retries by itself once it is. A login server
        // that says nothing must not leave the window empty either: after a
        // second the player shows, and its requests wait for that same answer.
        await Promise.race([token, new Promise((r) => setTimeout(r, 1000))])
        setAuthed(isLoggedIn())
      })
      .catch((e) => setError(e.message))
      .finally(() => setChecking(false))
  }, [])

  useEffect(() => {
    const out = () => { forgetLists(); setAuthed(false) }
    window.addEventListener('sp-logout', out)
    return () => window.removeEventListener('sp-logout', out)
  }, [])

  if (checking) return null
  if (!authed) return <Login error={error} />
  return <Player onLogout={() => { logout(); setAuthed(false) }} />
}

function Player({ onLogout }) {
  const [set, setSet] = useStored('player-settings', DEFAULTS, TIMING)
  const [me, setMe] = useState(null)
  const [denied, setDenied] = useState(false) // you can log in, but the Spotify app doesn't list you
  const [playlists, setPlaylists] = useState(() => keptPlaylists() || NONE)
  // What the bar can hold: your Liked Songs and your playlists. Liking a song
  // changes `likes`, which makes an open Liked Songs list look again.
  const [likes, setLikes] = useState(0)
  const lists = useMemo(() => (playlists === NONE ? NONE : [{ ...LIKED, snapshot_id: likes }, ...playlists]), [playlists, likes])
  const shown = useMemo(() => barPlaylists(lists, set.barOrder, set.barHidden), [lists, set.barOrder, set.barHidden])
  // Pressing play with nothing to carry on with starts the playlist picked in the bar.
  const p = usePlayer(set.output, { fallbackContext: set.playlist === LIKED.id ? likedFirst : playlists.find((x) => x.id === set.playlist)?.uri })
  const [showSet, setShowSet] = useState(false)
  const [showLib, setShowLib] = useState(false)
  const [showBar, setShowBar] = useState(false)
  const [lyPanel, setLyPanel] = useState(false)
  const [rec, setRec] = useStored('recent-picks', { list: [] })
  const addRecent = useCallback((r) => setRec((o) => ({ list: [r, ...o.list.filter((x) => x.uri !== r.uri)].slice(0, 10) })), [setRec])
  const [liked, setLiked] = useState(false)
  // For each song's heart: `saved` is what Spotify holds, as far as it has said,
  // and `sending` the presses still on their way to it.
  const hearts = useRef({})
  const accent = useAccent(p.track?.thumb || p.track?.image)
  const pRef = useRef(p)
  pRef.current = p
  // Optional: pause the music on breaks and bring it back when focus starts.
  const onPhase = useCallback((phase, s) => {
    if (!s.pauseOnBreak) return
    const pl = pRef.current
    if (phase === 'focus' && pl.paused) pl.toggle()
    if (phase !== 'focus' && !pl.paused) pl.toggle()
  }, [])
  const timer = useFocusTimer(onPhase)
  useTopbar(p)
  // Minimized or hidden for a while: stop drawing the screen (the music, the
  // timer and the mini player carry on), which frees what it takes to draw it.
  const windowShown = useWindowShown()
  // Hidden, the desktop app gets round to clearing what the screen leaves behind
  // only by luck. Asking for a big buffer makes it do so now; never written to,
  // the buffer itself takes no memory.
  useEffect(() => {
    if (windowShown || !window.desktop) return
    const t = setTimeout(() => { try { new ArrayBuffer(96 << 20) } catch { /* no room: skip it */ } }, 3000)
    return () => clearTimeout(t)
  }, [windowShown])
  const up = useUpNext(p, windowShown && !showLib && (set.songs || set.mode !== 'aes'))
  if (up.isOut(p.upcoming)) p.upcoming = null // it will be skipped, so it isn't what comes next

  useLoad(async (live) => {
    try { const x = await getMe(); if (live()) setMe(x) } catch (e) {
      if (e.status === 403 && live()) setDenied(true)
      throw e
    }
  })
  const listsAsked = useRef(Infinity) // (not again before they have loaded once: useLoad sees to that)
  const takePlaylists = (all) => {
    const pls = keepPlaylists(all)
    setPlaylists(pls)
    setSet((s) => (s.playlist && (s.playlist === LIKED.id || pls.some((x) => x.id === s.playlist)) ? s : { ...s, playlist: barPlaylists(pls, s.barOrder, s.barHidden)[0]?.id || pls[0]?.id || null }))
  }
  useLoad(async (live) => {
    const all = await getMyPlaylists()
    if (!live()) return
    listsAsked.current = Date.now()
    takePlaylists(all)
  })
  // Playlists get changed in Spotify while this app stays open for days: they are
  // asked for again when you come back to it, open the library or pick one.
  const lookAgain = useCallback(() => {
    const before = listsAsked.current
    if (Date.now() - before < LISTS_AGAIN) return
    listsAsked.current = Date.now()
    getMyPlaylists().then((all) => { if (isLoggedIn()) takePlaylists(all) })
      .catch((e) => { if (!e.status) listsAsked.current = before }) // no network: the next time will do
  }, [])
  useComeBack(lookAgain)
  useEffect(lookAgain, [showLib, set.playlist])

  useEffect(() => {
    setLiked(false)
    const uri = p.track?.uri
    if (!uri) return
    const h = (hearts.current[uri] ||= {})
    delete h.saved
    let live = true, again // skipping quickly: an answer about an earlier song doesn't count
    const ask = (wait) => Promise.resolve(h.sending).then(() => isSaved(uri)).then((v) => {
      if (!live) return
      h.saved ??= v // a press that got through since then knows better
      if (!h.sending) setLiked(h.saved) // and one still on its way has the last word
    }).catch((e) => { if (live && !(e.status < 500)) again = setTimeout(ask, wait, Math.min(60000, wait * 2)) }) // no network, or a hiccup
    ask(5000)
    return () => { live = false; clearTimeout(again) }
  }, [p.track?.uri])

  // Notes like "Lost the connection for a moment" go away by themselves. Where
  // the app can't play here and is still the output, they stay until you've
  // dealt with it, and so does the one that says so.
  const noteStays = p.inAppFailed && (set.output === 'app' || p.sdkError?.startsWith(IN_APP_FAILED))
  useEffect(() => {
    if (!p.sdkError || noteStays) return
    const id = setTimeout(p.clearError, 8000)
    return () => clearTimeout(id)
  }, [p.sdkError, noteStays])

  const toggleLike = useCallback(() => {
    if (!p.track) return
    const { uri, name } = p.track
    const h = (hearts.current[uri] ||= {})
    const was = liked
    setLiked(!was)
    // One press after the other, so that the last one is what Spotify keeps.
    const sending = h.sending = Promise.resolve(h.sending).then(() => (was ? unsave : save)(uri)).then(() => {
      h.saved = !was
      setLikes((n) => n + 1)
    }).catch((e) => {
      if (h.sending !== sending) return // pressed again since: that one counts
      if (pRef.current.track?.uri === uri) setLiked(h.saved ?? was)
      up.say({ bad: true, text: `Couldn't ${was ? `remove “${name}” from` : `add “${name}” to`} Liked Songs.${e.status ? '' : ' Check your internet connection.'}` })
    }).finally(() => { if (h.sending === sending) h.sending = null })
  }, [liked, p.track])

  const goMode = useCallback((mode) => setSet((s) => ({ ...s, mode, ...(mode === 'lyr' && s.mode !== 'lyr' ? { lyBack: s.mode } : null) })), [setSet])
  const flipSongs = () => setSet((s) => ({ ...s, songs: !s.songs }))
  const flipMode = () => goMode(set.mode === 'foc' ? 'aes' : 'foc')
  // The lyrics screen: the same key takes you there and back to where you were.
  const inLyrics = set.mode === 'lyr'
  const leaveLyrics = () => { setLyPanel(false); goMode(set.lyBack === 'foc' ? 'foc' : 'aes') }

  // Going from button to button with Tab, or using the mouse?
  const tabbing = useRef(false)
  useEffect(() => {
    const mouse = () => { tabbing.current = false }
    window.addEventListener('pointerdown', mouse, true)
    return () => window.removeEventListener('pointerdown', mouse, true)
  }, [])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Tab') tabbing.current = true
      if (e.metaKey || e.ctrlKey || e.altKey || showLib || showBar) return
      const at = (sel) => e.target?.closest?.(sel)
      // While you type, or choose from a list, letters are just letters. Sliders
      // and the colour picker keep only the keys they use themselves.
      if (at('select,textarea,input:not([type=range],[type=color],[type=checkbox])')) return
      if (e.key.startsWith('Arrow') && at('input[type=range]')) return
      // Reached with Tab: the space bar presses that button, as everywhere else.
      if (tabbing.current && (e.key === ' ' ? at('button,a,input:not([type=range])') : e.key.startsWith('Arrow') && at('.lypanel'))) return
      if (e.key === ' ') e.preventDefault() // or it also presses the button you clicked last
      if (e.repeat) return // a key held down shouldn't skip ten songs
      if (e.key === ' ') p.toggle()
      else if (e.key === 'ArrowRight') p.next()
      else if (e.key === 'ArrowLeft') p.prev()
      else if (e.key === 'f' || e.key === 'F') flipMode()
      else if ((e.key === 'h' || e.key === 'H') && set.mode === 'aes') { if (!document.querySelector('#aes.big')) flipSongs() } // (none to hide beside the big cover)
      else if ((e.key === 't' || e.key === 'T') && set.mode === 'foc') timer.toggle()
      else if (e.key === 'k' || e.key === 'K') inLyrics ? leaveLyrics() : goMode('lyr')
      else if (inLyrics && (e.key === 's' || e.key === 'S')) setLyPanel((o) => !o)
      else if (e.key === 'l' || e.key === 'L' || e.key === '/') { e.preventDefault(); setShowLib(true) }
      else if (e.key === 'Escape' && document.fullscreenElement) { e.preventDefault(); document.exitFullscreen().catch(() => {}) }
      else if (e.key === 'Escape') { if (showSet) setShowSet(false); else if (lyPanel) setLyPanel(false); else if (inLyrics) leaveLyrics(); else if (set.mode === 'aes' && set.bigArt) setSet((s) => ({ ...s, bigArt: false })) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => { document.body.classList.toggle('libopen', showLib) }, [showLib])

  useEffect(() => {
    document.documentElement.style.setProperty('--clock', set.clock)
    document.documentElement.style.setProperty('--acc', accent)
  }, [set.clock, accent])

  const queueProps = {
    playlists: lists, shown, selected: set.playlist, up,
    onSelect: (id) => setSet((s) => ({ ...s, playlist: id })),
    onEditBar: () => setShowBar(true),
    openLib: () => setShowLib(true),
  }

  // Each part of the screen has its own ErrorBoundary: one that breaks is rebuilt
  // by itself, so this player, and with it the music, stays.
  return (
    <>
      <div className="view" hidden={!windowShown}>
        <ErrorBoundary onError={() => { setLyPanel(false); up.setOpen(false) }}>
          {inLyrics ? (
            <LyricsMode p={p} set={set} setSet={setSet} panel={lyPanel} setPanel={setLyPanel} leave={leaveLyrics} toFocus={() => goMode('foc')} toAes={() => goMode('aes')}
              liked={liked} toggleLike={toggleLike} windowShown={windowShown} />
          ) : set.mode === 'foc'
            ? <Focus p={p} set={set} setSet={setSet} timer={timer} toAes={flipMode} queueProps={queueProps} />
            : <Aesthetic p={p} set={set} setSet={setSet} liked={liked} toggleLike={toggleLike} openSettings={() => setShowSet(true)} toFocus={flipMode} toLyrics={() => goMode('lyr')} queueProps={queueProps} windowShown={windowShown}
              flipSongs={flipSongs} editingBar={showBar} />}
        </ErrorBoundary>
      </div>
      {/* What lies over the screen is closed too, so it can't keep breaking in your way. */}
      <ErrorBoundary onError={() => setShowLib(false)}>
        {showLib && <Library p={p} playlists={playlists} me={me} recents={rec.list} addRecent={addRecent} onClose={() => setShowLib(false)} up={up} />}
      </ErrorBoundary>
      <ErrorBoundary onError={up.clearNote}>
        <UpNote note={up.note} quiet={!showLib} close={up.clearNote} />
      </ErrorBoundary>
      {/* The editor takes its list when it opens: start it again if they arrive later. */}
      <ErrorBoundary onError={() => setShowBar(false)}>
        {showBar && (
          <PlaylistBarEditor key={lists === NONE} playlists={lists} order={set.barOrder} hidden={set.barHidden} onClose={() => setShowBar(false)}
            onSave={(order, hidden) => setSet((s) => ({ ...s, barOrder: order, barHidden: hidden }))} />
        )}
      </ErrorBoundary>
      <ErrorBoundary onError={() => setShowSet(false)}>
        {showSet && <Settings set={set} setSet={setSet} onClose={() => setShowSet(false)} p={p} me={me} onLogout={onLogout} />}
      </ErrorBoundary>
      {/* Before any note from the player: whatever it says then comes from this. */}
      {denied ? (
        <div className="toast" role="alert">
          <span>{NOT_ALLOWED}</span>
          <button onClick={() => setDenied(false)} aria-label="Dismiss">✕</button>
        </div>
      ) : p.sdkError && (set.output === 'app' || !p.sdkError.startsWith(IN_APP_FAILED)) && (
        <div className="toast" role="alert">
          <span>{p.sdkError}</span>
          {set.output === 'app' && p.inAppFailed && (
            <button className="link" onClick={() => { setSet((s) => ({ ...s, output: 'spotify' })); p.clearError() }}>
              Play through the Spotify app instead
            </button>
          )}
          <button onClick={p.clearError} aria-label="Dismiss">✕</button>
        </div>
      )}
    </>
  )
}
