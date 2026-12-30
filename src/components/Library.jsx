import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getAlbumTracks, getLiked, getPlaylistTracks, knownSongs, search } from '../spotify/api.js'
import { Icon } from './Icons.jsx'
import { useNearCovers } from '../nearCovers.js'
import { AddButton } from './UpNext.jsx'
import { fmt, pickImage, playsFrom, songsAround } from '../util.js'

// Covers at the size they are shown (tiles are 150 px wide, song rows smaller).
const img = (x, px = 150) => pickImage(x?.images?.length ? x.images : x?.album?.images, px)
const names = (t) => (t?.artists || []).map((a) => a.name).join(', ')
const total = (pl) => pl?.items?.total ?? pl?.tracks?.total ?? 0
const BLOCK = 20 // songs per block of a long list (see .block in styles.css)

// A recent pick keeps one picture and one line of text. Shaped like what Spotify
// sends, playing or opening it again keeps them instead of saving blanks.
const fromRecent = (r) => ({ ...r, images: r.image ? [{ url: r.image }] : [], artists: r.kind === 'album' && r.sub ? [{ name: r.sub }] : [] })

// A fair shuffle (Fisher–Yates).
function mixed(list) {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

// One place to find and play music: search, recent picks, your playlists with covers.
export function Library({ p, playlists, me, recents, addRecent, onClose, up }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState(null)
  const [searching, setSearching] = useState(false)
  const [view, setView] = useState(null) // { kind: 'playlist' | 'album' | 'liked', item }
  const inputRef = useRef(null)
  const wish = useRef(null) // Enter pressed before its results were in: { term, add }
  const bodyRef = useRef(null)
  useNearCovers(bodyRef) // for the tiles

  useEffect(() => { inputRef.current?.focus() }, [view])

  // Search as you type, a moment after the last key.
  useEffect(() => {
    const term = q.trim()
    if (wish.current?.term !== term) wish.current = null
    if (!term) { setRes(null); setSearching(false); return }
    let live = true // answers can arrive out of order: only the last search counts
    setSearching(true)
    const id = setTimeout(() => {
      search(term).then((r) => live && setRes({ ...r, term })).catch((e) => live && setRes({ error: e, term })).finally(() => live && setSearching(false))
    }, 280)
    return () => { live = false; clearTimeout(id) }
  }, [q])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      if (view) setView(null)
      else if (q) setQ('')
      else onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [view, q, onClose])

  const playCtx = (item, kind, offsetUri) => {
    addRecent({ uri: item.uri, id: item.id, name: item.name, image: img(item), kind, sub: kind === 'album' ? names(item) : kind === 'artist' ? 'Artist' : 'Playlist' })
    p.playContext(item.uri, offsetUri)
  }
  // A single song plays from its album, so the music doesn't stop after it.
  const playSong = (t) => p.playTrack(t.uri, t.album?.uri)
  const likedItem = { id: 'liked', name: 'Liked Songs', uri: null, images: [] }

  // Enter takes the top song of what is in the box, never of an earlier search.
  const takeTop = (add) => { const t = res.tracks?.items?.find(Boolean); if (t) (add ? up.add : playSong)(t) }
  useEffect(() => {
    const w = wish.current
    if (!w || res?.term !== w.term) return
    wish.current = null
    takeTop(w.add)
  }, [res])
  const onEnter = (e) => {
    const term = q.trim()
    if (e.key !== 'Enter' || !term) return
    if (res?.term === term) takeTop(e.shiftKey)
    else wish.current = { term, add: e.shiftKey }
  }

  const open = (kind, item) => { setView({ kind, item }); setQ('') }
  // Your own playlist is taken as it is now.
  const openRecent = (r, play) => {
    if (r.kind === 'liked') return open('liked', likedItem)
    const item = playlists.find((x) => x.uri === r.uri) || fromRecent(r)
    if (play || r.kind === 'artist') playCtx(item, r.kind)
    else open(r.kind, item)
  }

  return (
    <div className="lib" role="dialog" aria-modal="true" aria-label="Library" onClickCapture={() => { wish.current = null }} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="libin">
        <div className="libtop">
          {view && <button className="back" onClick={() => setView(null)} aria-label="Back">←</button>}
          <div className="search">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4a6 6 0 1 0 3.7 10.7l4.8 4.8 1.4-1.4-4.8-4.8A6 6 0 0 0 10 4zm0 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8z" /></svg>
            <input ref={inputRef} id="libq" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search songs, artists, albums, playlists"
              autoComplete="off" spellCheck="false"
              onKeyDown={onEnter} />
          </div>
          <button className="close" onClick={onClose} aria-label="Close library">✕</button>
        </div>

        <div className="libbody" ref={bodyRef}>
          {q.trim() ? (
            <Results res={res} searching={searching} playSong={playSong} playCtx={playCtx} open={open} current={p.track?.uri} up={up} />
          ) : view ? (
            <Detail view={view} p={p} me={me} playCtx={playCtx} addRecent={addRecent} up={up} />
          ) : (
            <>
              {recents.length > 0 && (
                <section>
                  <h3>Jump back in</h3>
                  <div className="tiles row">
                    {recents.map((r) => (
                      <Tile key={r.uri} title={r.name} sub={r.sub} image={r.image} round={r.kind === 'artist'}
                        onPlay={() => openRecent(r, true)} onOpen={() => openRecent(r)} />
                    ))}
                  </div>
                </section>
              )}
              <section>
                <h3>Your playlists</h3>
                <div className="tiles">
                  <Tile title="Liked Songs" sub="Your saved songs" liked onOpen={() => open('liked', likedItem)} onPlay={() => open('liked', likedItem)} />
                  {playlists.map((pl) => (
                    <Tile key={pl.id} title={pl.name} sub={`${total(pl) || ''}${total(pl) ? ' songs' : 'Playlist'}${pl.owner?.id !== me?.id && pl.owner?.display_name ? ` · ${pl.owner.display_name}` : ''}`}
                      image={img(pl)} playing={p.context === pl.uri}
                      onOpen={() => open('playlist', pl)} onPlay={() => playCtx(pl, 'playlist')} />
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
        <p className="libhint">Press <kbd>L</kbd> or <kbd>/</kbd> to open this anytime · <kbd>Enter</kbd> plays the top song, <kbd>Shift</kbd> <kbd>Enter</kbd> adds it to Up next · <kbd>Esc</kbd> to go back</p>
      </div>
    </div>
  )
}

function Tile({ title, sub, image, onOpen, onPlay, round, liked, playing }) {
  return (
    <div className={`tile${playing ? ' on' : ''}`}>
      <div className="cwrap">
        <button className="tileopen" onClick={onOpen} title={title} aria-label={`Open ${title}`}>
          <span className={`cover${round ? ' round' : ''}${liked ? ' liked' : ''}`}>
            {liked ? <Icon name="heart" /> : image ? <img data-src={image} alt="" /> : <span className="ph">♪</span>}
          </span>
        </button>
        <button className="tileplay" onClick={onPlay} aria-label={`Play ${title}`}><Icon name="play" /></button>
      </div>
      <button className="tileopen txt" onClick={onOpen} tabIndex={-1}>
        <b>{title}</b>
        {sub && <span className="sub">{sub}</span>}
      </button>
    </div>
  )
}

const blocks = (list) => Array.from({ length: Math.ceil((list?.length || 0) / BLOCK) }, (_, b) => list.slice(b * BLOCK, (b + 1) * BLOCK))

function SongRow({ t, onClick, current, n, up }) {
  return (
    <div className="rowwrap">
      <button className={`song${current === t.uri ? ' on' : ''}`} onClick={onClick}>
        {n !== undefined ? <span className="n">{n}</span> : <img src={img(t, 44)} alt="" loading="lazy" />}
        <span className="st"><b>{t.name}</b><span>{names(t)}</span></span>
        <span className="dur">{fmt(t.duration_ms)}</span>
      </button>
      <AddButton t={t} on={up.waiting.has(t.uri)} onAdd={up.add} />
    </div>
  )
}

// The songs of an open list. Drawn again only when the songs, the current song
// or what is lined up change, not every time the player reports its position.
const Songs = memo(function Songs({ shown, album, current, onPlay, waiting, onAdd }) {
  const up = { waiting, add: onAdd }
  // (an album's songs don't say which album they are from: kept, so each + stays as it is)
  const list = useMemo(() => (album && shown ? shown.map((t) => ({ ...t, album })) : shown), [shown, album])
  return blocks(list).map((block, b) => (
    <div className="block" key={b} style={{ '--rows': block.length }}>
      {block.map((t, k) => { const i = b * BLOCK + k; return <SongRow key={t.uri + i} up={up} t={t} n={album ? i + 1 : undefined} current={current} onClick={() => onPlay(t)} /> })}
    </div>
  ))
})

function Results({ res, searching, playSong, playCtx, open, current, up }) {
  if (!res) return <p className="muted pad">{searching ? 'Searching…' : ''}</p>
  if (res.error) return <p className="muted pad">{res.error.status ? res.error.message : "Couldn't reach Spotify. Check your internet connection and try again."}</p>
  const songs = (res.tracks?.items || []).filter(Boolean)
  const artists = (res.artists?.items || []).filter(Boolean)
  const albums = (res.albums?.items || []).filter(Boolean)
  const pls = (res.playlists?.items || []).filter(Boolean)
  if (!songs.length && !artists.length && !albums.length && !pls.length) return <p className="muted pad">Nothing found. Try fewer words.</p>
  return (
    <>
      {songs.length > 0 && <section><h3>Songs</h3><div className="songs">{songs.map((t) => <SongRow key={t.uri} up={up} t={t} current={current} onClick={() => playSong(t)} />)}</div></section>}
      {artists.length > 0 && <section><h3>Artists</h3><div className="tiles row">{artists.map((a) => <Tile key={a.id} round title={a.name} sub="Artist" image={img(a)} onOpen={() => playCtx(a, 'artist')} onPlay={() => playCtx(a, 'artist')} />)}</div></section>}
      {albums.length > 0 && <section><h3>Albums</h3><div className="tiles row">{albums.map((a) => <Tile key={a.id} title={a.name} sub={names(a)} image={img(a)} onOpen={() => open('album', a)} onPlay={() => playCtx(a, 'album')} />)}</div></section>}
      {pls.length > 0 && <section><h3>Playlists</h3><div className="tiles row">{pls.map((pl) => <Tile key={pl.id} title={pl.name} sub={pl.owner?.display_name} image={img(pl)} onOpen={() => open('playlist', pl)} onPlay={() => playCtx(pl, 'playlist')} />)}</div></section>}
    </>
  )
}

function Detail({ view, p, me, playCtx, addRecent, up }) {
  const { kind, item } = view
  const [tracks, setTracks] = useState(() => (kind === 'liked' ? knownSongs('liked') : null))
  const [blocked, setBlocked] = useState(false)
  const [filter, setFilter] = useState('')
  const pRef = useRef(p)
  pRef.current = p

  useEffect(() => {
    let live = true
    let again = 0
    // Liked Songs are asked for each time: the ones known already show meanwhile.
    const old = kind === 'liked' ? knownSongs('liked') : null
    setTracks(old); setBlocked(false); setFilter('')
    const onPart = (t) => live && !old?.length && setTracks(t)
    const wanted = () => live || playsFrom(pRef.current, item.uri)
    const load = () => (kind === 'liked' ? getLiked({ onPart, wanted }) : kind === 'album' ? getAlbumTracks(item.id) : getPlaylistTracks(item.id, { version: item.snapshot_id, onPart, wanted }))
      .then((t) => live && setTracks(t))
      .catch((e) => {
        if (!live) return
        // No network, or Spotify is busy or broken for now: keep what is shown and ask again.
        if (!e.status || e.status === 429 || e.status >= 500) again = setTimeout(load, e.status === 429 ? 30000 : 5000)
        else if (!old?.length) { setTracks([]); setBlocked(true) }
      })
    load()
    return () => { live = false; clearTimeout(again) }
  }, [kind, item.id])

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase()
    if (!tracks || !f) return tracks
    return tracks.filter((t) => `${t.name} ${names(t)}`.toLowerCase().includes(f))
  }, [tracks, filter])

  const cover = kind === 'liked' ? null : img(item, 220)
  // (Liked Songs: only the songs that are here, as only those are shuffled.)
  const count = (kind !== 'liked' && tracks?.total) || tracks?.length || total(item)
  const playLiked = (list, t) => p.playUris(songsAround(list, t?.uri), t?.uri)
  const playAt = (t) => {
    if (kind === 'liked') { addRecent({ uri: 'liked', id: 'liked', name: 'Liked Songs', kind: 'liked', sub: 'Your saved songs', image: '' }); playLiked(tracks, t) }
    else playCtx(item, kind, t?.uri)
  }
  // The same function every time, so the songs stay as they are; it does what playAt does now.
  const latest = useRef(playAt)
  latest.current = playAt
  const playRow = useCallback((t) => latest.current(t), [])
  const shuffle = () => {
    if (kind === 'liked') { playLiked(mixed(tracks)) }
    else { addRecent({ uri: item.uri, id: item.id, name: item.name, image: img(item), kind, sub: kind === 'album' ? names(item) : 'Playlist' }); p.shuffleContext(item.uri, count) }
  }

  return (
    <section className="detail">
      <div className="dhead">
        <span className={`cover big${kind === 'liked' ? ' liked' : ''}`}>{kind === 'liked' ? <Icon name="heart" /> : cover ? <img src={cover} alt="" /> : <span className="ph">♪</span>}</span>
        <div>
          <span className="sub">{kind === 'album' ? 'Album' : kind === 'liked' ? 'Your library' : 'Playlist'}</span>
          <h2>{item.name}</h2>
          <span className="sub">{kind === 'album' ? names(item) : item.owner?.display_name || (kind === 'liked' ? me?.display_name : '')}{count ? ` · ${count} songs` : ''}</span>
          <div className="dbtns">
            <button className="chip play" onClick={() => playAt()} disabled={kind === 'liked' && !tracks?.length}><Icon name="play" /> Play</button>
            <button className="chip" onClick={shuffle} disabled={kind === 'liked' && !tracks?.length}>Shuffle</button>
          </div>
        </div>
      </div>
      {blocked && <p className="muted">{kind === 'liked' ? "Spotify didn't share your Liked Songs right now." : "Spotify didn't share this song list, but Play and Shuffle still work."}</p>}
      {tracks === null && <p className="muted">Loading songs…</p>}
      {tracks?.length > 8 && (
        <input className="filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={`Filter ${tracks.length} songs`} aria-label="Filter songs" />
      )}
      <div className="songs">
        <Songs shown={shown} album={kind === 'album' ? item : null} current={p.track?.uri} onPlay={playRow} waiting={up.waiting} onAdd={up.add} />
      </div>
    </section>
  )
}
