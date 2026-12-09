import { Clock } from './Clock.jsx'
import { hasClientId, login } from '../spotify/auth.js'

export function Login({ error }) {
  return (
    <main className="login">
      <Clock />
      <div className="lbox">
        <h1>Aesthetic Player</h1>
        {hasClientId() ? (
          <>
            <p>Connect your Spotify account to see your playlists and play them here. Playing needs Spotify Premium.</p>
            <button className="chip sp" onClick={login}>Connect Spotify</button>
          </>
        ) : (
          <>
            <p>One step left: the app doesn't know your Spotify Client ID yet.</p>
            <ol>
              <li>In the project folder, copy <code>.env.example</code> and name the copy <code>.env</code>.</li>
              <li>Paste your Client ID after <code>VITE_SPOTIFY_CLIENT_ID=</code> and save.</li>
              <li>Stop the app (Ctrl + C in the terminal) and run <code>npm run dev</code> again.</li>
            </ol>
          </>
        )}
        {error && <p className="err">{error}</p>}
      </div>
    </main>
  )
}
