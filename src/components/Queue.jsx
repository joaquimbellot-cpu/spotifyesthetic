import { useEffect, useState } from 'react'
import { getPlaylistTracks } from '../spotify/api.js'

export function Queue({ p, playlists, selected, onSelect, me, compact, openLib, className = '' }) {
  const pl = playlists.find((x) => x.id === selected)
  const [tracks, setTracks] = useState(null)
  const [blocked, setBlocked] = useState(false)

  useEffect(() => {
    if (!pl) return
    let live = true
    setTracks(null); setBlocked(false)
    getPlaylistTracks(pl.id)
      .then((t) => live && setTracks(t))
      .catch((e) => { if (!live) return; setTracks([]); if (e.status === 403 || pl.owner?.id !== me?.id) setBlocked(true) })
    return () => { live = false }
  }, [pl?.id])

  const playAll = () => p.playContext(pl.uri)

  return (
    <section className={`${compact ? 'flist open' : 'queue'} ${className}`}>
      {!compact && (
        <div className="qhead"><h2>Continue playing</h2><button className="chip browse" onClick={openLib}>Browse music · L</button></div>
      )}
      <div className="pls" role="group" aria-label="Playlists">
        {playlists.map((x) => (
          <button key={x.id} className={x.id === selected ? 'on' : ''} aria-pressed={x.id === selected} onClick={() => onSelect(x.id)}>{x.name}</button>
        ))}
      </div>
      {pl && (
        <div className="list">
          {blocked && (
            <div className="blocked">
              <p>Spotify only shares the song list of playlists you made yourself, but you can still play this one.</p>
              <button className="chip" onClick={playAll}>Play “{pl.name}”</button>
            </div>
          )}
          {tracks === null && <p className="muted">Loading songs…</p>}
          {tracks?.length === 0 && !blocked && <p className="muted">No songs in this playlist yet.</p>}
          {tracks?.map((t) => {
            const on = p.track?.uri === t.uri
            return (
              <button key={t.uri + t.id} className={`row${on ? ' on' : ''}`} onClick={() => p.playContext(pl.uri, t.uri)}>
                {!compact && <img src={t.album?.images?.at(-1)?.url} alt="" loading="lazy" />}
                <div><b>{t.name}</b><span>{(t.artists || []).map((a) => a.name).join(', ')}</span></div>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
