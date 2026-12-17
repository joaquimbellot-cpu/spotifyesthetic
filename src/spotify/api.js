// Small wrapper around the Spotify Web API (2026 endpoint names).
import { getToken } from './auth.js'

const BASE = 'https://api.spotify.com/v1'

export async function api(path, { method = 'GET', query, body } = {}, retried = false) {
  const token = await getToken({ force: retried })
  if (!token) throw new Error('Not logged in')
  const url = new URL(BASE + path)
  if (query) Object.entries(query).forEach(([k, v]) => v !== undefined && url.searchParams.set(k, v))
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
    return api(path, { method, query, body }, retried)
  }
  // The token was turned down (for example the computer slept past its expiry):
  // get a fresh one and try once more.
  if (res.status === 401 && !retried) return api(path, { method, query, body }, true)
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
    out.push(...page.items.filter(Boolean))
    if (!page.next) break
    offset += 50
  }
  return out
}

// Track entries of a playlist. Since Feb 2026 Spotify only returns these for
// playlists you own; for others it answers 403 and we just play the playlist whole.
export async function getPlaylistTracks(id) {
  const out = []
  let offset = 0
  for (;;) {
    const page = await api(`/playlists/${id}/items`, { query: { limit: 50, offset } })
    for (const entry of page.items || []) {
      const t = entry.item ?? entry.track
      if (t && t.type === 'track') out.push(t)
    }
    if (!page.next || out.length >= 500) break
    offset += 50
  }
  return out
}

export const getPlayback = () => api('/me/player', { query: { additional_types: 'track' } })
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
export const getQueue = () => api('/me/player/queue')

export const isSaved = (uri) => api('/me/library/contains', { query: { uris: uri } }).then((r) => Boolean(r?.[0]))
export const save = (uri) => api('/me/library', { method: 'PUT', query: { uris: uri } })
export const unsave = (uri) => api('/me/library', { method: 'DELETE', query: { uris: uri } })

// Search across songs, albums, playlists and artists (Spotify allows 10 per type).
export const search = (q) => api('/search', { query: { q, type: 'track,album,playlist,artist', limit: 10 } })
export const getLiked = () => api('/me/tracks', { query: { limit: 50 } }).then((d) => (d?.items || []).map((x) => x.track).filter(Boolean))
export const getAlbumTracks = (id) => api(`/albums/${id}/tracks`, { query: { limit: 50 } }).then((d) => d?.items || [])
export const setShuffle = (on) => api('/me/player/shuffle', { method: 'PUT', query: { state: on } })
