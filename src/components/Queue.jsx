import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getLiked, getPlaylistTracks } from '../spotify/api.js'
import { PlaylistBar } from './PlaylistBar.jsx'
import { AddButton, UpNext } from './UpNext.jsx'
import { pickImage, songsAround } from '../util.js'
import { useFloat, useShrink } from '../sideList.js'

// The songs of the playlist. Drawn again only when the songs or the current
// song change, not every time the player reports its position.
const Songs = memo(function Songs({ tracks, rows, current, onPlay, compact, waiting, onAdd }) {
  // (kept, so that putting more of them on the screen leaves the ones there alone)
  const all = useMemo(() => tracks.map((t, i) => (
    <div key={t.uri + i} className="rowwrap">
      <button className={`row${current === t.uri ? ' on' : ''}`} onClick={() => onPlay(t.uri)}>
        {!compact && <img src={pickImage(t.album?.images, 36)} alt="" loading="lazy" />}
        <div><b>{t.name}</b><span>{t.artists.map((a) => a.name).join(', ')}</span></div>
      </button>
      <AddButton t={t} on={waiting.has(t.uri)} onAdd={onAdd} />
    </div>
  )), [tracks, current, onPlay, compact, waiting, onAdd])
  return all.slice(0, rows)
})

// A long list goes on the screen a piece at a time: all of it at once held up
// every change of screen. The first piece always reaches well past the playing
// song. `list` says which list it is: another one starts small again. What has been
// put there stays, also when an earlier song plays next: you may be looking at it.
const FIRST = 60, MORE = 200
function useRows(tracks, current, list) {
  const at = useMemo(() => (tracks ? tracks.findIndex((t) => t.uri === current) : -1), [tracks, current])
  const [put, setPut] = useState({ list, n: 0 })
  if (put.list !== list) setPut({ list, n: 0 })
  const total = tracks?.length || 0
  const rows = Math.min(total, Math.max(FIRST, at + 30, put.n))
  const more = rows < total || rows > Math.max(FIRST, put.n)
  useEffect(() => {
    if (!more) return
    let id // the next piece only after this one has been painted
    const frame = requestAnimationFrame(() => { id = setTimeout(() => setPut({ list, n: rows + MORE })) })
    return () => { cancelAnimationFrame(frame); clearTimeout(id) }
  }, [more, rows, total, list])
  return rows
}

// `float` (Aesthetic mode only) lets the songs float: { shrink, hold, leaving, onHide }.
export function Queue({ p, playlists, shown, selected, onSelect, onEditBar, compact, covers, openLib, up, float, className = '' }) {
  // What's playing from: named above the songs that come after yours.
  const from = playlists.find((x) => x.uri === p.context)?.name || (p.context?.startsWith('spotify:album:') ? 'the album' : '')
  const pl = playlists.find((x) => x.id === selected)
  const [tracks, setTracks] = useState(null)
  const [blocked, setBlocked] = useState(false)
  const [round, setRound] = useState(0)
  const shownId = useRef(null)

  useEffect(() => {
    if (!pl) return
    let live = true
    let again = 0
    // Liked or unliked a song while Liked Songs is open: only that one changes.
    const more = pl.liked && shownId.current === pl.id
    shownId.current = pl.id
    if (!more) setTracks(null)
    setBlocked(false)
    const onPart = (t) => live && !more && setTracks(t)
    const load = pl.liked ? getLiked({ onPart }) : getPlaylistTracks(pl.id, { version: pl.snapshot_id, onPart })
    load
      .then((t) => live && setTracks(t))
      .catch((e) => {
        if (!live) return
        if (e.status) { setTracks([]); setBlocked(true) } else again = setTimeout(() => setRound((n) => n + 1), 5000) // no network: try again
      })
    return () => { live = false; clearTimeout(again) }
  }, [pl?.id, pl?.snapshot_id, round])

  const now = useRef(null)
  now.current = { p, pl, tracks }
  const play = useCallback((uri) => {
    const { p, pl, tracks } = now.current
    if (pl.liked) p.playUris(songsAround(tracks, uri), uri)
    else p.playContext(pl.uri, uri)
  }, [])

  const browse = <button className="chip browse" onClick={openLib}>Browse · L</button>

  const ref = useRef(null)
  const songs = up.open && !compact ? up.list : tracks
  const none = songs && !(up.open && !compact ? songs.mine.length + songs.missing.length + songs.rest.length : songs.length)
  const rows = useRows(up.open && !compact ? null : tracks, p.track?.uri, `${up.open} ${selected}`)
  const { small, busy, handlers } = useShrink(ref, { on: Boolean(float?.shrink), hold: float?.hold || none, wait: !songs || float?.leaving })
  useFloat(ref, { on: Boolean(float), small, leaving: Boolean(float?.leaving), current: p.track?.uri, songs, rows, shows: `${up.open} ${selected} ${Boolean(songs)}` })

  return (
    <section ref={ref} className={`${compact ? 'flist open' : 'queue'} ${className}${small ? ' small' : ''}${busy ? ' busy' : ''}${float?.leaving ? ' leaving' : ''}`} {...(float ? handlers : null)}>
      {!compact && (
        <div className="qhead">
          <div className="qtabs" role="tablist">
            <button role="tab" aria-selected={!up.open} onClick={() => up.setOpen(false)}>Playlist</button>
            <button role="tab" aria-selected={up.open} onClick={() => up.setOpen(true)}>Up next{up.added.length > 0 && <i key={up.added.length}>{up.added.length}</i>}</button>
          </div>
          {!float ? browse : <span className="qbtns">{browse}<button className="qhide" onClick={float.onHide} aria-label="Hide the songs" title="Hide the songs (H)">✕</button></span>}
        </div>
      )}
      {up.open && !compact ? <UpNext p={p} up={up} from={from} /> : (
        <>
          <PlaylistBar shown={shown || playlists} selected={selected} onSelect={onSelect} onEdit={onEditBar} covers={covers} />
          {pl && (
            <div className="list">
              {blocked && pl.liked && <p className="muted">Spotify didn't share your Liked Songs right now.</p>}
              {blocked && !pl.liked && (
                <div className="blocked">
                  <p>Spotify didn't share this playlist's song list, but you can still play it.</p>
                  <button className="chip" onClick={() => play()}>Play “{pl.name}”</button>
                </div>
              )}
              {tracks === null && <p className="muted">Loading songs…</p>}
              {tracks?.length === 0 && !blocked && <p className="muted">{pl.liked ? 'No liked songs yet. Press the heart on a song you like.' : 'No songs in this playlist yet.'}</p>}
              {tracks?.length > 0 && <Songs tracks={tracks} rows={rows} current={p.track?.uri} onPlay={play} compact={compact} waiting={up.waiting} onAdd={up.add} />}
            </div>
          )}
        </>
      )}
    </section>
  )
}
