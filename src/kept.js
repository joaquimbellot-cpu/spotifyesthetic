// What the app had on screen last time, so that the next start can show it at once:
// your playlists, and the songs of the one open in the bar. It only fills the wait
// for Spotify's answer. It belongs to one login: logging out takes it along.
import { isLoggedIn } from './spotify/auth.js'

const LISTS = 'kept-playlists'
const SONGS = 'kept-songs'
// The login is saved in the same place, which holds about 5 million characters:
// these must never fill it. (1000 songs are some 650,000.)
const MAX = 1e6

const kept = {} // as far as this window knows what is stored
const read = (key, ok) => { try { const v = JSON.parse(localStorage.getItem(key)); return ok(v) ? v : null } catch { return null } }

const drop = (key) => {
  delete kept[key]
  try { localStorage.removeItem(key) } catch { /* ignore */ }
}
// Saved a moment later, when nothing else is going on: a long list takes some
// milliseconds, and you may be clicking through your playlists.
const write = (key, v) => {
  kept[key] = v
  const save = () => {
    if (kept[key] !== v || !isLoggedIn()) return // there is a newer one, or you logged out
    try {
      const s = JSON.stringify(v)
      if (s.length > MAX) drop(key)
      else localStorage.setItem(key, s)
    } catch { drop(key) }
  }
  setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(save, { timeout: 5000 }) : save()), 1000)
}

// At the start: gives the songs, { id, songs, version, total } of their list.
export function recall() {
  kept[LISTS] = read(LISTS, (l) => Array.isArray(l) && l.every((x) => x?.id && x.uri))
  kept[SONGS] = read(SONGS, (l) => l?.id && Array.isArray(l.songs) && l.songs.every((t) => t?.uri && Array.isArray(t.artists)))
  return kept[SONGS]
}
export function forget() {
  for (const key of [LISTS, SONGS]) drop(key)
}

export const keptPlaylists = () => kept[LISTS] || null

// Gives back the playlists from last time if they are still the same, so that nothing is drawn again.
export function keepPlaylists(now) {
  const old = keptPlaylists()
  if (old && JSON.stringify(old) === JSON.stringify(now)) return old
  write(LISTS, now)
  return now
}
export function keepSongs(id, list) {
  const { songs, version, total } = list || {}
  const old = kept[SONGS]
  if (!songs) { if (old?.id === id) drop(SONGS) }
  else if (old?.songs !== songs || old.version !== version || old.total !== total) write(SONGS, { id, songs, version, total })
}
