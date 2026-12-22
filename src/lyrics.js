// Synced lyrics from LRCLIB (https://lrclib.net), a free community database.
const cache = new Map()

function parseLrc(lrc) {
  const lines = []
  for (const raw of lrc.split('\n')) {
    const tags = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)]
    const text = raw.replace(/\[[^\]]*\]/g, '').trim()
    for (const t of tags) lines.push({ time: (Number(t[1]) * 60 + Number(t[2])) * 1000, text })
  }
  return lines.sort((a, b) => a.time - b.time)
}

export async function getLyrics(track) {
  if (!track) return null
  if (cache.has(track.uri)) return cache.get(track.uri)
  let failed = false
  const q = new URLSearchParams({
    track_name: track.name,
    artist_name: track.artist,
    album_name: track.album,
    duration: Math.round(track.duration / 1000),
  })
  let result = { lines: [], plain: null }
  try {
    let res = await fetch(`https://lrclib.net/api/get?${q}`)
    let data = res.ok ? await res.json() : null
    if (!data?.syncedLyrics) {
      // Fall back to a looser search and pick the closest length.
      res = await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ track_name: track.name, artist_name: track.artist })}`)
      const list = res.ok ? await res.json() : []
      const target = track.duration / 1000
      data = list.filter((x) => x.syncedLyrics).sort((a, b) => Math.abs(a.duration - target) - Math.abs(b.duration - target))[0] || data
    }
    if (data?.syncedLyrics) result = { lines: parseLrc(data.syncedLyrics), plain: null }
    else if (data?.plainLyrics) result = { lines: [], plain: data.plainLyrics }
  } catch { failed = true }
  // Offline is not the same as "no lyrics": ask again the next time.
  if (!failed) cache.set(track.uri, result)
  if (cache.size > 60) cache.delete(cache.keys().next().value)
  return result
}

export function lineAt(lines, ms) {
  let i = -1
  for (let k = 0; k < lines.length; k++) { if (lines[k].time <= ms) i = k; else break }
  return i
}
