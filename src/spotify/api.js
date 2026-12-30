// Small wrapper around the Spotify Web API (2026 endpoint names).
import { getToken } from './auth.js'
import { forget, keepSongs, recall } from '../kept.js'

const BASE = 'https://api.spotify.com/v1'

// `sent` is called right before each try goes out.
export async function api(path, { method = 'GET', query, body, sent } = {}, retried = false) {
  const token = await getToken({ force: retried })
  if (!token) throw new Error('Not logged in')
  const url = new URL(BASE + path)
  if (query) Object.entries(query).forEach(([k, v]) => v !== undefined && url.searchParams.set(k, v))
  sent?.()
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 204 || res.status === 202) return null
  if (res.status === 429) {
    // Too many requests: wait as long as Spotify asks, if that's short. A long
    // wait would leave buttons doing nothing for minutes, so say so instead.
    const wait = Number(res.headers.get('Retry-After') || 1)
    if (wait > 15) {
      const e = new Error('Spotify is busy right now. Try again in a minute.')
      e.status = 429
      throw e
    }
    await new Promise((r) => setTimeout(r, wait * 1000))
    return api(path, { method, query, body, sent }, retried)
  }
  // The token was turned down (for example the computer slept past its expiry):
  // get a fresh one and try once more.
  if (res.status === 401 && !retried) return api(path, { method, query, body, sent }, true)
  const text = await res.text()
  // Some Spotify endpoints answer with plain text (an id) or nothing instead of JSON.
  let data = null
  if (text) { try { data = JSON.parse(text) } catch { data = text } }
  if (!res.ok) {
    const e = new Error(data?.error?.message || (typeof data === 'string' && data.length < 200 ? data : `Spotify error ${res.status}`))
    e.status = res.status
    e.reason = data?.error?.reason
    throw e
  }
  return data
}

export const getMe = () => api('/me')

export async function getMyPlaylists() {
  const out = []
  let offset = 0
  for (;;) {
    const page = await api('/me/playlists', { query: { limit: 50, offset } })
    out.push(...page.items.filter(Boolean).map(slimList))
    if (!page.next) break
    offset += 50
  }
  // The songs from last time are the right ones if theirs hasn't changed.
  for (const x of out) { const l = lists.get(x.id); if (l?.version === x.snapshot_id) l.old = false }
  return out
}

// Only what the app shows, so a long list stays small in memory.
const slim = (t) => ({
  uri: t.uri, id: t.id, name: t.name, duration_ms: t.duration_ms,
  artists: (t.artists || []).map((a) => ({ id: a.id, name: a.name })),
  album: t.album && { uri: t.album.uri, name: t.album.name, images: t.album.images },
})

const slimList = (x) => ({
  id: x.id, uri: x.uri, name: x.name, images: x.images, snapshot_id: x.snapshot_id,
  owner: x.owner && { id: x.owner.id, display_name: x.owner.display_name },
  items: x.items && { total: x.items.total }, tracks: x.tracks && { total: x.tracks.total },
})

// Every song of a long list, up to `max`. The first 50 are handed to `onPart`
// as soon as they arrive; the other pages are then fetched a few at a time.
async function allSongs(path, pick, { max = 1000, onPart, known } = {}) {
  const LIMIT = 50
  const get = (offset) => api(path, { query: { limit: LIMIT, offset } })
  const songs = (page) => (page?.items || []).map(pick).filter((t) => t?.uri && (!t.type || t.type === 'track')).map(slim)
  const first = await get(0)
  const pages = [songs(first)]
  const have = known?.(pages[0], first?.total)
  if (have) return have
  if (!first?.next) return pages[0]
  onPart?.(pages[0])
  const count = Math.ceil(Math.min(first.total ?? max, max) / LIMIT)
  let next = 1
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < count) { const i = next++; pages[i] = songs(await get(i * LIMIT)) }
  }))
  return pages.flat()
}

// The songs of a playlist. Spotify answers 403 or 404 for the ones it won't
// share (its own mixes, for example); those can still be played whole.
// Remembered while the app is open, until the playlist changes. `old`: from the
// last time the app was open, and Spotify hasn't said yet whether it changed.
const lists = new Map() // playlist id -> { version, songs, old }
export async function getPlaylistTracks(id, { version, onPart } = {}) {
  const hit = lists.get(id)
  if (hit && version && hit.version === version) return hit.songs
  const songs = await allSongs(`/playlists/${id}/items`, (x) => x.item ?? x.track, { onPart }).catch((e) => {
    if (e.status === 403 || e.status === 404) lists.delete(id) // not shared any more
    throw e
  })
  if (version) {
    lists.delete(id)
    lists.set(id, { version, songs })
    if (lists.size > 8) lists.delete(lists.keys().next().value)
  }
  return songs
}

export const getPlayback = (sent) => api('/me/player', { query: { additional_types: 'track' }, sent })
export const getDevices = () => api('/me/player/devices').then((d) => d?.devices || [])
export const transfer = (deviceId, play = false) => api('/me/player', { method: 'PUT', body: { device_ids: [deviceId], play } })

export function play({ deviceId, contextUri, uris, offsetUri, offsetPosition, positionMs } = {}) {
  const body = {}
  if (contextUri) body.context_uri = contextUri
  if (uris) body.uris = uris
  if (offsetUri) body.offset = { uri: offsetUri }
  else if (offsetPosition !== undefined) body.offset = { position: offsetPosition }
  if (positionMs !== undefined) body.position_ms = positionMs
  return api('/me/player/play', { method: 'PUT', query: { device_id: deviceId }, body: Object.keys(body).length ? body : undefined })
}
export const pause = (deviceId) => api('/me/player/pause', { method: 'PUT', query: { device_id: deviceId } })
export const next = (deviceId) => api('/me/player/next', { method: 'POST', query: { device_id: deviceId } })
export const previous = (deviceId) => api('/me/player/previous', { method: 'POST', query: { device_id: deviceId } })
export const seek = (ms, deviceId) => api('/me/player/seek', { method: 'PUT', query: { position_ms: Math.round(ms), device_id: deviceId } })
export const setVolume = (pct, deviceId) => api('/me/player/volume', { method: 'PUT', query: { volume_percent: Math.round(pct), device_id: deviceId } })
export const getTrack = (id) => api(`/tracks/${id}`)

// What plays next, as Spotify tells it: at most 20 songs, the ones added by
// hand first. See src/upnext.js for what is wrong with this list.
export const getQueue = () => api('/me/player/queue').then((d) => {
  const one = (t) => t?.uri && { ...slim(t), uri: t.linked_from?.uri || t.uri, artists: t.artists || (t.show ? [{ name: t.show.name }] : []), album: t.album ? { uri: t.album.uri, name: t.album.name, images: t.album.images } : { images: t.images } }
  return { current: one(d?.currently_playing) || null, queue: (d?.queue || []).map(one).filter(Boolean) }
})
export const addToQueue = (uri, deviceId) => api('/me/player/queue', { method: 'POST', query: { uri, device_id: deviceId } })

// The songs of a playlist or album in order, if that's known or cheap to ask
// (an album is one request, a playlist only counts when it's already loaded).
const albums = new Map()
export async function songOrder(context) {
  const [, kind, id] = (context || '').split(':')
  if (kind === 'playlist') { const l = lists.get(id); return (!l?.old && l?.songs) || null }
  if (kind !== 'album') return null
  if (!albums.has(id)) {
    const t = await getAlbumTracks(id).catch(() => null)
    if (!t) return null
    albums.set(id, t.map((x) => ({ uri: x.linked_from?.uri || x.uri, name: x.name, artists: x.artists })))
    if (albums.size > 8) albums.delete(albums.keys().next().value)
  }
  return albums.get(id)
}

export const isSaved = (uri) => api('/me/library/contains', { query: { uris: uri } }).then((r) => Boolean(r?.[0]))
export const save = (uri) => api('/me/library', { method: 'PUT', query: { uris: uri } })
export const unsave = (uri) => api('/me/library', { method: 'DELETE', query: { uris: uri } }).then(() => {
  const songs = likedSongs?.songs.filter((t) => t.uri !== uri)
  if (songs && songs.length === likedSongs.songs.length - 1) likedSongs = { songs, total: likedSongs.total - 1 }
})

// Search across songs, albums, playlists and artists (Spotify allows 10 per type).
export const search = (q) => api('/search', { query: { q, type: 'track,album,playlist,artist', limit: 10 } })

// Liked Songs can be a very long list. It is remembered, and the first page
// tells whether it still fits: songs liked since then come on top of it.
let likedSongs = null // { songs, total }
export async function getLiked(opts) {
  let total = 0
  const songs = await allSongs('/me/tracks', (x) => x.track, { ...opts, known: (top, n) => {
    total = n
    const old = likedSongs?.songs
    const k = old?.length ? top.findIndex((t) => t.uri === old[0].uri) : -1
    // (the same number of songs, and the same ones from there on)
    if (k < 0 || n !== likedSongs.total + k || top.slice(k).some((t, i) => t.uri !== old[i]?.uri)) return null
    return k ? [...top.slice(0, k), ...old].slice(0, 1000) : old
  } })
  likedSongs = { songs, total }
  return songs
}

// The songs of a playlist or of Liked Songs as far as they are known without
// asking: what to show until Spotify has answered.
export const knownSongs = (id) => (id === 'liked' ? likedSongs : lists.get(id))?.songs || null
// Keeps the songs of this list for the next start, which takes them up again with
// recallLists. After a logout, or for a new login, nothing may be left of them.
export const keepList = (id) => keepSongs(id, id === 'liked' ? likedSongs : lists.get(id))
export function recallLists() {
  const l = recall()
  if (l?.id === 'liked') likedSongs = { songs: l.songs, total: l.total }
  else if (l) lists.set(l.id, { songs: l.songs, version: l.version, old: true })
}
export function forgetLists() {
  likedSongs = null
  lists.clear()
  forget()
}
export const getAlbumTracks = (id) => api(`/albums/${id}/tracks`, { query: { limit: 50 } }).then((d) => d?.items || [])
export const setShuffle = (on, deviceId) => api('/me/player/shuffle', { method: 'PUT', query: { state: on, device_id: deviceId } })
export const setRepeat = (state, deviceId) => api('/me/player/repeat', { method: 'PUT', query: { state, device_id: deviceId } })
