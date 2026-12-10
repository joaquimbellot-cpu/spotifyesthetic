import { useCallback, useEffect, useRef, useState } from 'react'
import { getToken, handleCallback, isLoggedIn, logout } from './spotify/auth.js'
import { getMe, getMyPlaylists, isSaved, save, unsave } from './spotify/api.js'
import { usePlayer } from './spotify/usePlayer.js'
import { useAccent, useStored } from './util.js'
import { Login } from './components/Login.jsx'
import { Aesthetic } from './components/Aesthetic.jsx'
import { Focus } from './components/Focus.jsx'
import { Settings } from './components/Settings.jsx'
import { Library } from './components/Library.jsx'
import { useFocusTimer } from './focusTimer.js'
import { useTopbar } from './topbar.js'

const DEFAULTS = {
  mode: 'aes', clock: '#5b9bff', glow: true, lyrics: true, video: true, videoOffset: 0,
  editStyle: false, focusClock: true, output: 'app', playlist: null,
}

export default function App() {
  const [authed, setAuthed] = useState(false)
  const [error, setError] = useState(null)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    handleCallback()
      .then(async () => setAuthed(isLoggedIn() && Boolean(await getToken())))
      .catch((e) => setError(e.message))
      .finally(() => setChecking(false))
  }, [])

  if (checking) return null
  if (!authed) return <Login error={error} />
  return <Player onLogout={() => { logout(); setAuthed(false) }} />
}

function Player({ onLogout }) {
  const [set, setSet] = useStored('player-settings', DEFAULTS)
  const p = usePlayer(set.output)
  const [me, setMe] = useState(null)
  const [playlists, setPlaylists] = useState([])
  const [showSet, setShowSet] = useState(false)
  const [showLib, setShowLib] = useState(false)
  const [rec, setRec] = useStored('recent-picks', { list: [] })
  const addRecent = useCallback((r) => setRec((o) => ({ list: [r, ...o.list.filter((x) => x.uri !== r.uri)].slice(0, 10) })), [setRec])
  const [liked, setLiked] = useState(false)
  const accent = useAccent(p.track?.image)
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

  useEffect(() => {
    getMe().then(setMe).catch(() => {})
    getMyPlaylists().then((pls) => {
      setPlaylists(pls)
      setSet((s) => (s.playlist && pls.some((x) => x.id === s.playlist) ? s : { ...s, playlist: pls[0]?.id || null }))
    }).catch((e) => console.error(e))
  }, [])

  useEffect(() => {
    setLiked(false)
    if (p.track?.uri) isSaved(p.track.uri).then(setLiked).catch(() => {})
  }, [p.track?.uri])

  const toggleLike = useCallback(async () => {
    if (!p.track) return
    const was = liked
    setLiked(!was)
    try { await (was ? unsave(p.track.uri) : save(p.track.uri)) } catch { setLiked(was) }
  }, [liked, p.track])

  const flipMode = useCallback(() => setSet((s) => ({ ...s, mode: s.mode === 'foc' ? 'aes' : 'foc' })), [setSet])

  useEffect(() => {
    const onKey = (e) => {
      if (e.target?.closest?.('input,select,textarea') || e.metaKey || e.ctrlKey || showLib) return
      if (e.key === ' ') { e.preventDefault(); p.toggle() }
      else if (e.key === 'ArrowRight') p.next()
      else if (e.key === 'ArrowLeft') p.prev()
      else if (e.key === 'f' || e.key === 'F') flipMode()
      else if ((e.key === 't' || e.key === 'T') && set.mode === 'foc') timer.toggle()
      else if (e.key === 'l' || e.key === 'L' || e.key === '/') { e.preventDefault(); setShowLib(true) }
      else if (e.key === 'Escape') { if (showSet) setShowSet(false) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => { document.body.classList.toggle('libopen', showLib) }, [showLib])

  useEffect(() => {
    document.documentElement.style.setProperty('--clock', set.clock)
    document.documentElement.style.setProperty('--acc', accent)
  }, [set.clock, accent])

  const queueProps = { playlists, selected: set.playlist, onSelect: (id) => setSet((s) => ({ ...s, playlist: id })), me, openLib: () => setShowLib(true) }

  return (
    <>
      {set.mode === 'foc'
        ? <Focus p={p} set={set} setSet={setSet} timer={timer} toAes={flipMode} queueProps={queueProps} />
        : <Aesthetic p={p} set={set} setSet={setSet} liked={liked} toggleLike={toggleLike} openSettings={() => setShowSet(true)} toFocus={flipMode} queueProps={queueProps} />}
      {showLib && <Library p={p} playlists={playlists} me={me} recents={rec.list} addRecent={addRecent} onClose={() => setShowLib(false)} />}
      {showSet && <Settings set={set} setSet={setSet} onClose={() => setShowSet(false)} p={p} me={me} onLogout={onLogout} />}
      {p.sdkError && (set.output === 'app' || !p.sdkError.startsWith('The in-app')) && (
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
