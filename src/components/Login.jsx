import { useState } from 'react'
import { Clock } from './Clock.jsx'
import { login } from '../spotify/auth.js'
import { getOwnClientId, setOwnClientId, isDesktop } from '../config.js'

export function Login({ error }) {
  const [waiting, setWaiting] = useState(false)
  const [own, setOwn] = useState(false)
  const [id, setId] = useState(getOwnClientId())

  const connect = () => {
    if (own) setOwnClientId(/^[0-9a-f]{32}$/i.test(id.trim()) ? id : '')
    if (isDesktop()) setWaiting(true)
    login()
  }

  return (
    <main className="login">
      <Clock />
      <div className="lbox">
        <h1>Aesthetic Player</h1>
        <p>Connect your Spotify account to see your playlists and play them here. Playing needs Spotify Premium.</p>
        <button className="chip sp" onClick={connect}>Connect Spotify</button>
        {waiting && <p className="muted">Your web browser opened. Log in to Spotify there, then come back to this window.</p>}
        {error && <p className="err">{error}</p>}
        {error && !own && <p className="muted">If Spotify says you're not allowed, ask the person who shared the app to add your Spotify email in their Spotify developer dashboard.</p>}
        <p className="muted" style={{ marginTop: 28 }}>
          {own ? (
            <span className="ownid">
              <input className="field" value={id} onChange={(e) => setId(e.target.value)} placeholder="Paste your Client ID" spellCheck="false" aria-label="Your Spotify Client ID" />
              <button className="link" onClick={() => { setOwn(false); setOwnClientId(''); setId('') }}>Use the shared one</button>
            </span>
          ) : (
            <button className="link" onClick={() => setOwn(true)}>{getOwnClientId() ? 'Using your own Spotify app' : 'Use your own Spotify app'}</button>
          )}
        </p>
      </div>
    </main>
  )
}
