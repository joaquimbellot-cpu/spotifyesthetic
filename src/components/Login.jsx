import { useState } from 'react'
import { Clock } from './Clock.jsx'
import { login } from '../spotify/auth.js'
import { getOwnClientId, setOwnClientId, isDesktop } from '../config.js'

export function Login({ error }) {
  const [waiting, setWaiting] = useState(false)
  const [own, setOwn] = useState(false)
  const [id, setId] = useState(getOwnClientId())

  const [bad, setBad] = useState(false)

  const connect = () => {
    if (own) {
      // A mistyped ID must not quietly become the shared one; only an empty field means that.
      if (id.trim() && !/^[0-9a-f]{32}$/i.test(id.trim())) return setBad(true)
      setOwnClientId(id.trim())
    }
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
        {bad && <p className="err">That Client ID doesn't look right. It should be 32 letters and numbers.</p>}
        {error && <p className="err">{error}</p>}
        {error && !own && <p className="muted">If Spotify says you're not allowed, ask the person who shared the app to add your Spotify email in their Spotify developer dashboard.</p>}
        <p className="muted" style={{ marginTop: 28 }}>
          {own ? (
            <span className="ownid">
              <input className="field" value={id} onChange={(e) => { setId(e.target.value); setBad(false) }} placeholder="Paste your Client ID" spellCheck="false" aria-label="Your Spotify Client ID" />
              <button className="link" onClick={() => { setOwn(false); setOwnClientId(''); setId(''); setBad(false) }}>Use the shared one</button>
            </span>
          ) : (
            <button className="link" onClick={() => setOwn(true)}>{getOwnClientId() ? 'Using your own Spotify app' : 'Use your own Spotify app'}</button>
          )}
        </p>
      </div>
    </main>
  )
}
