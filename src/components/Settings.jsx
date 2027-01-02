import { useState } from 'react'
import { hasYoutubeKey, quotaUsedUp } from '../youtube.js'
import { getOwnYoutubeKey, setOwnYoutubeKey } from '../config.js'

const CLK = ['#5b9bff', '#c6ff3a', '#ff6b9a', '#f2f2f2', '#b18cff', '#ffb84d']

export const RINGS = [['off', 'Off'], ['warm', 'White'], ['song', "Song's colour"]]

export function Toggle({ label, on, onClick }) {
  return <div className="opt"><span>{label}</span><button className={`tog${on ? ' on' : ''}`} onClick={onClick} aria-label={label} aria-pressed={on} /></div>
}

// Seconds, up or down a step at a time.
export function Step({ label, k, by, set, setSet, earlier, later }) {
  const v = set[k]
  const move = (d) => setSet((s) => ({ ...s, [k]: +(s[k] + d).toFixed(1) }))
  return (
    <div className="opt"><span>{label}</span>
      <span className="step">
        <button onClick={() => move(-by)} aria-label={earlier}>−</button>
        <b>{v > 0 ? '+' : ''}{v}s</b>
        <button onClick={() => move(by)} aria-label={later}>+</button>
      </span>
    </div>
  )
}

export function Settings({ set, setSet, onClose, p, me, onLogout }) {
  const flip = (k) => () => setSet((s) => ({ ...s, [k]: !s[k] }))
  const pickClock = (clock) => setSet((s) => ({ ...s, clock }))
  const ownClock = !CLK.includes(set.clock)
  const [ytKey, setYtKey] = useState(getOwnYoutubeKey())
  const [, redraw] = useState(0)
  const saveKey = () => { setOwnYoutubeKey(ytKey); redraw((n) => n + 1) }
  return (
    <div className="dlg open" role="dialog" aria-modal="true" aria-labelledby="setH" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div>
        <h3 id="setH">Style</h3>
        <Toggle label="Clock colour matches the song" on={set.clockSong} onClick={flip('clockSong')} />
        {!set.clockSong && (
          <div className="lysw" role="group" aria-label="Clock colour">
            {CLK.map((c) => <button key={c} style={{ '--c': c }} className={c === set.clock ? 'on' : ''} aria-pressed={c === set.clock} onClick={() => pickClock(c)} aria-label={`Clock colour ${c}`} />)}
            <label className={`pick${ownClock ? ' on' : ''}`} title="Pick any colour" style={ownClock ? { '--c': set.clock } : undefined}>
              <input type="color" value={set.clock} onChange={(e) => pickClock(e.target.value)} aria-label="Clock colour: pick any colour" />
            </label>
          </div>
        )}
        <Toggle label="Music video background" on={set.video} onClick={flip('video')} />
        {set.video && (!hasYoutubeKey() || getOwnYoutubeKey()) && (
          <div className="opt"><span>YouTube key</span>
            <span className="ownid">
              <input className="field" value={ytKey} onChange={(e) => setYtKey(e.target.value)} onBlur={saveKey} onKeyDown={(e) => e.key === 'Enter' && saveKey()} placeholder="Paste a key to turn on videos" spellCheck="false" aria-label="YouTube key" />
            </span>
          </div>
        )}
        {set.video && quotaUsedUp() && <p className="muted">YouTube's daily limit is used up. New songs get videos again tomorrow.</p>}
        {set.video && hasYoutubeKey() && (
          <Step label="Video timing" k="videoOffset" by={0.5} set={set} setSet={setSet} earlier="Video earlier" later="Video later" />
        )}
        {set.video && hasYoutubeKey() && (
          <Toggle label="Sharper video (uses more memory)" on={set.videoSharp} onClick={flip('videoSharp')} />
        )}
        <Toggle label="Songs on the side" on={set.songs} onClick={flip('songs')} />
        {set.songs && <Toggle label="Make them small when I'm not using them" on={set.songsShrink} onClick={flip('songsShrink')} />}
        <Toggle label="Pop-in lyrics without a video" on={set.editStyle} onClick={flip('editStyle')} />
        <Toggle label="Lyrics" on={set.lyrics} onClick={flip('lyrics')} />
        <Toggle label="Lyrics on the big cover" on={set.bigLyrics ?? set.lyrics} onClick={() => setSet((s) => ({ ...s, bigLyrics: !(s.bigLyrics ?? s.lyrics) }))} />
        {(set.lyrics || set.bigLyrics) && (
          <Step label="Lyrics delay, for wireless headphones" k="lyricsDelay" by={0.1} set={set} setSet={setSet} earlier="Lyrics earlier" later="Lyrics later" />
        )}
        <Toggle label="Lyrics match each song's vibe" on={set.vibe} onClick={flip('vibe')} />
        <Toggle label="Edge glow" on={set.glow} onClick={flip('glow')} />
        <div className="opt"><span>Ring of light</span>
          <span className="seg" role="group" aria-label="Ring of light">
            {RINGS.map(([k, name]) => <button key={k} className={set.ring === k ? 'on' : ''} aria-pressed={set.ring === k} onClick={() => setSet((s) => ({ ...s, ring: k }))}>{name}</button>)}
          </span>
        </div>
        <Toggle label="Clock in Focus mode" on={set.focusClock} onClick={flip('focusClock')} />
        <div className="opt"><span>Play sound on</span>
          <span className="seg">
            <button className={set.output === 'app' ? 'on' : ''} onClick={() => setSet((s) => ({ ...s, output: 'app' }))}>This app</button>
            <button className={set.output === 'spotify' ? 'on' : ''} onClick={() => setSet((s) => ({ ...s, output: 'spotify' }))}>Spotify app</button>
          </span>
        </div>
        {set.output === 'spotify' && <p className="muted">When the Spotify app isn't open, the music plays in this app.</p>}
        {set.output === 'app' && p.deviceId && p.device && p.device.id !== p.deviceId && (
          <p className="muted">Music is playing on {p.device.name}. <button className="link" onClick={p.moveHere}>Move it here</button></p>
        )}
        <p className="muted">Logged in as {me?.display_name || '…'} · <button className="link" onClick={onLogout}>Log out</button></p>
        <p style={{ marginTop: 14 }}><button className="chip" onClick={onClose}>Done</button></p>
      </div>
    </div>
  )
}
