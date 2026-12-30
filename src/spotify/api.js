// Small wrapper around the Spotify Web API (2026 endpoint names).
import { getToken, timeLimit } from './auth.js'
import { forget, keepSongs, recall } from '../kept.js'

const BASE = 'https://api.spotify.com/v1'

// Spotify answers 429 when it gets too many requests. `quietUntil` is when it can
// be asked again, for the whole app. When it doesn't say how long to wait, the
// waits (`step`) get longer each time.
let quietUntil = 0
let step = 0
const seconds = () => performance.now() / 1000
const busy = () => Object.assign(new Error('Spotify is busy right now. Try again in a minute.'), { status: 429 })

// Waits until Spotify can be asked again, but no longer than `patience` in all.
async function quiet(waited, patience) {
  for (let left; (left = quietUntil - seconds()) > 0;) {
    if ((waited += left) > patience) throw busy()
    await new Promise((r) => setTimeout(r, Math.ceil(left * 1000)))
  }
  return waited
}

// Buttons that Spotify was too busy for, in the order they were pressed. They go out
// again one after another, so that the last one pressed has the last word.
const line = []
let pressed = 0
let place = null // of the button that just got its answer
let hurry = false // the first in line doesn't have to wait
const join = (me) => { if (!line.includes(me)) { line.push(me); line.sort((a, b) => a.no - b.no) } }

// Like `quiet`, but also waits for the ones in front.
async function turn(me, waited, patience) {
  for (;;) {
    const left = Math.max(0, quietUntil - seconds())
    if (line[0] === me && (hurry || !left)) { hurry = false; return waited }
    if (waited + left > patience) throw busy()
    const from = seconds()
    await new Promise((r) => { me.go = r; setTimeout(r, Math.ceil((left || patience - waited) * 1000)) })
    waited += Math.min(left || Infinity, seconds() - from)
  }
}

async function press(path, opts) {
  const me = { no: place ?? pressed++ }
  const look = opts.method === 'GET'
  if (line.length || (look && quietUntil > seconds())) join(me)
  // The first try goes out at once, it may well work. With others in front, the
  // first of those tries at once instead.
  if (line.length && !look) { hurry = true; line[0].go?.() }
  let answered = true
  try { return await ask(path, opts, me) } catch (e) { answered = e.status !== 429; throw e } finally {
    // What the same button asks for next (first the devices, then to play) gets its place.
    place = me.no
    setTimeout(() => {
      place = null
      if (!line.includes(me)) return
      line.splice(line.indexOf(me), 1)
      hurry = line.length > 0 && (hurry || answered)
      line[0]?.go?.()
    })
  }
}

// `button`: asked for by a button, so it keeps its place among the others.
export const api = (path, { method = 'GET', button = method !== 'GET', ...opts } = {}) => (button ? press : ask)(path, { method, ...opts })

// `sent` is called right before each try goes out, and none goes out once `still` says no. `patience` is how many seconds
// this may wait while Spotify is busy: short for a button, which should not do its
// thing minutes later, long for what the screen would otherwise go without.
async function ask(path, { method, query, body, sent, patience, still }, me, retried = false, waited = 0) {
  patience ??= me ? 15 : 120
  if (!me) waited = await quiet(waited, patience)
  else if (line.includes(me)) waited = await turn(me, waited, patience)
  const token = await getToken({ force: retried })
  if (!token) throw new Error('Not logged in')
  const url = new URL(BASE + path)
  if (query) Object.entries(query).forEach(([k, v]) => v !== undefined && url.searchParams.set(k, v))
  if (still && !still()) return null
  sent?.()
  const asked = seconds()
  const { signal, gaveUp } = timeLimit()
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  }).catch(gaveUp)
  if (res.status === 429) {
    // Too many requests: wait as long as Spotify asks, if that's short. A long
    // wait would leave buttons doing nothing for minutes, so say so instead.
    const wait = Number(res.headers.get('Retry-After'))
    if (wait > 15) throw busy()
    // (requests that were already on their way together count as one)
    if (asked >= quietUntil || !step) step = Math.min(8, step * 2 || 1)
    quietUntil = Math.max(quietUntil, seconds() + (wait > 0 ? wait : step))
    if (me) join(me)
    return ask(path, { method, query, body, sent, patience, still }, me, retried, waited)
  }
  step = 0
  if (res.status === 204 || res.status === 202) return null
  // The token was turned down (for example the computer slept past its expiry):
  // get a fresh one and try once more.
  if (res.status === 401 && !retried) return ask(path, { method, query, body, sent, patience, still }, me, true, waited)
  const text = await res.text().catch(gaveUp)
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
  const get = (offset) => api('/me/playlists', { query: { limit: 50, offset } })
  const pages = [await get(0)]
  await threeAtATime(Math.ceil((pages[0].total || 0) / 50), async (i) => { pages[i] = await get(i * 50) })
  // (one made while these were on their way can push another onto a page of its own)
  while (pages.at(-1).next) pages.push(await get(pages.length * 50))
  const out = pages.flatMap((page) => page.items.filter(Boolean).map(slimList))
  // The songs known already are the right ones if theirs hasn't changed. (Those from
  // before a change would give Up next the old order.)
  for (const x of out) { const l = lists.get(x.id); if (l) l.old = l.version !== x.snapshot_id }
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

// Runs `job` for the pages after the first of a list of `count`, a few at a time,
// for as long as `wanted` says so. True when it got through all of them.
async function threeAtATime(count, job, wanted = () => true) {
  let next = 1
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < count && wanted()) await job(next++)
  }))
  return next >= count
}

// Every song of a long list, up to `max`. The first 50 are handed to `onPart`
// as soon as they arrive; the other pages are then fetched a few at a time,
// for as long as `wanted` says the list is still needed.
// A list that isn't all there (still loading, or longer than `max`) carries
// Spotify's own number of songs as `total`.
async function allSongs(path, pick, { max = 1000, onPart, known, wanted = () => true } = {}) {
  const LIMIT = 50
  const get = (offset) => api(path, { query: { limit: LIMIT, offset } })
  const songs = (page) => (page?.items || []).map(pick).filter((t) => t?.uri && (!t.type || t.type === 'track')).map(slim)
  const first = await get(0)
  const pages = [songs(first)]
  const have = known?.(pages[0], first?.total)
  if (have) return have
  if (!first?.next) return pages[0]
  onPart?.(Object.assign(pages[0], { total: first.total }))
  const count = Math.ceil(Math.min(first.total ?? max, max) / LIMIT)
  const through = await threeAtATime(count, async (i) => { pages[i] = songs(await get(i * LIMIT)) }, wanted)
  // (an error, so that part of a list is never remembered as the whole of it)
  if (!through) throw new Error('Left before the list had loaded')
  const all = pages.flat()
  if (first.total > max) all.total = first.total
  return all
}

// The songs of a playlist. Spotify answers 403 or 404 for the ones it won't
// share (its own mixes, for example); those can still be played whole.
// Remembered while the app is open, until the playlist changes. `old`: it has
// changed, or is from the last time and Spotify hasn't said yet whether it did.
const lists = new Map() // playlist id -> { version, songs, old }
export async function getPlaylistTracks(id, { version, onPart, wanted } = {}) {
  const hit = lists.get(id)
  if (hit && version && hit.version === version) return hit.songs
  const songs = await allSongs(`/playlists/${id}/items`, (x) => x.item ?? x.track, { onPart, wanted }).catch((e) => {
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

// With `sent` it's the regular look at what plays: that comes round again by
// itself, so it doesn't wait while Spotify is busy (the waiting ones would pile
// up). Only one at a time does: while another request keeps being refused, the
// ones that give up would never get through, and the old song would stay on screen.
let looking = false
export async function getPlayback(sent) {
  const look = (patience) => api('/me/player', { query: { additional_types: 'track' }, sent, patience })
  if (!sent) return look()
  if (looking || quietUntil <= seconds()) return look(0)
  looking = true
  try { return await look(15) } finally { looking = false }
}
export const getDevices = () => api('/me/player/devices', { button: true }).then((d) => d?.devices || [])
export const transfer = (deviceId, play = false) => api('/me/player', { method: 'PUT', body: { device_ids: [deviceId], play } })

export function play({ deviceId, contextUri, uris, offsetUri, offsetPosition, positionMs, still } = {}) {
  const body = {}
  if (contextUri) body.context_uri = contextUri
  if (uris) body.uris = uris
  if (offsetUri) body.offset = { uri: offsetUri }
  else if (offsetPosition !== undefined) body.offset = { position: offsetPosition }
  if (positionMs !== undefined) body.position_ms = positionMs
  return api('/me/player/play', { method: 'PUT', query: { device_id: deviceId }, body: Object.keys(body).length ? body : undefined, still })
}
export const pause = (deviceId) => api('/me/player/pause', { method: 'PUT', query: { device_id: deviceId } })
export const next = (deviceId) => api('/me/player/next', { method: 'POST', query: { device_id: deviceId } })
export const previous = (deviceId) => api('/me/player/previous', { method: 'POST', query: { device_id: deviceId } })
export const seek = (ms, deviceId) => api('/me/player/seek', { method: 'PUT', query: { position_ms: Math.round(ms), device_id: deviceId } })
export const setVolume = (pct, deviceId) => api('/me/player/volume', { method: 'PUT', query: { volume_percent: Math.round(pct), device_id: deviceId } })
export const getTrack = (id) => api(`/tracks/${id}`, { button: true })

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
export const search = (q) => api('/search', { query: { q, type: 'track,album,playlist,artist', limit: 10 }, patience: 15 })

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
export const keepList = (id) => { const l = id === 'liked' ? likedSongs : lists.get(id); keepSongs(id, l && { ...l, total: l.total ?? l.songs.total }) }
export function recallLists() {
  const l = recall()
  if (l?.id === 'liked') likedSongs = { songs: l.songs, total: l.total }
  else if (l) {
    if (l.total) l.songs.total = l.total // (of a list too long to have all of it; it isn't saved with the songs)
    lists.set(l.id, { songs: l.songs, version: l.version, old: true })
  }
}
export function forgetLists() {
  likedSongs = null
  lists.clear()
  forget()
}
// Every song of an album, in pages of 50 (an album can have more). Kept as Spotify
// sends them, so linked_from stays: songOrder needs it.
export async function getAlbumTracks(id) {
  const out = []
  for (let offset = 0; ; offset += 50) {
    const d = await api(`/albums/${id}/tracks`, { query: { limit: 50, offset } })
    out.push(...(d?.items || []))
    if (!d?.next || !d.items?.length) return out
  }
}
export const setShuffle = (on, deviceId) => api('/me/player/shuffle', { method: 'PUT', query: { state: on, device_id: deviceId } })
export const setRepeat = (state, deviceId) => api('/me/player/repeat', { method: 'PUT', query: { state, device_id: deviceId } })
