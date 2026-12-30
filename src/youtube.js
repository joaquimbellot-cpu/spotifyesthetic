// Finds the music video for a song on YouTube (YouTube Data API v3) and caches it.
// Each search costs 100 of the 10,000 free daily quota units, so results are
// remembered in the browser and each song is only looked up once.
import { getYoutubeKey } from './config.js'

const STORE = 'yt-cache-v1'

export const hasYoutubeKey = () => Boolean(getYoutubeKey())

function readCache() {
  try { return JSON.parse(localStorage.getItem(STORE) || '{}') } catch { return {} }
}

// Reads the cache again just before writing: a copy from before a search would
// undo what was remembered while it ran.
function remember(uri, id) {
  const cache = readCache()
  cache[uri] = id
  try { localStorage.setItem(STORE, JSON.stringify(cache)) } catch { /* storage full */ }
}

export const knownVideo = (uri) => uri in readCache()

// The day and key for which YouTube said the quota is used up. Its days are Californian.
let spent = null
const quotaDay = () => `${new Date().toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles' })} ${getYoutubeKey()}`
export const quotaUsedUp = () => spent === quotaDay()

// YouTube sends titles HTML-escaped, and either side may use curly quotes.
const ENTITY = { amp: '&', quot: '"', lt: '<', gt: '>', '#39': "'" }
const plain = (s) => (s || '').replace(/&(amp|quot|lt|gt|#39);/g, (_, e) => ENTITY[e])
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').toLowerCase()

export async function findVideo(track) {
  const KEY = getYoutubeKey()
  if (!KEY || !track) return null
  const cache = readCache()
  if (track.uri in cache) return cache[track.uri]
  const q = `${track.artist} ${track.name} official music video`
  const params = new URLSearchParams({
    part: 'snippet', type: 'video', maxResults: '5', q, key: KEY,
    videoEmbeddable: 'true', videoCategoryId: '10',
  })
  const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`)
  if (!res.ok) {
    const why = res.status === 403 && await res.json().catch(() => null)
    if (why?.error?.errors?.some((e) => e.reason === 'quotaExceeded')) spent = quotaDay()
    return null
  }
  spent = null
  const data = await res.json()
  const items = data.items || []
  const score = (it) => {
    const t = plain(it.snippet.title)
    const ch = plain(it.snippet.channelTitle)
    let n = 0
    if (t.includes(plain(track.name))) n += 3
    if (/official (music )?video/.test(t)) n += 3
    if (ch.includes('vevo') || ch.includes(plain(track.artist))) n += 2
    // "Alive" and "Discover" are neither live nor covers, but "Liveversion" and "Lyricvideo" are what they say.
    if (/lyric|\blive(?!s\b)|\bcover|\b(audio|visuali[sz]ers?|reactions?)\b/.test(t)) n -= 4
    return n
  }
  const best = items.sort((a, b) => score(b) - score(a))[0]
  const id = best?.id?.videoId || null
  remember(track.uri, id)
  return id
}

// That video can't be played here: remember the song has no usable video.
export function forgetVideo(uri) {
  remember(uri, null)
}

let ytReady = null
export function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve()
  if (!ytReady) {
    ytReady = new Promise((resolve) => {
      window.onYouTubeIframeAPIReady = resolve
      const s = document.createElement('script')
      s.src = 'https://www.youtube.com/iframe_api'
      // No network right now: try again until it works.
      s.onerror = () => { s.remove(); setTimeout(() => { ytReady = null; loadYouTubeApi().then(resolve) }, 10000) }
      document.body.appendChild(s)
    })
  }
  return ytReady
}
