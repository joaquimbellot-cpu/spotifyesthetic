// The lyrics of the songs you played last, kept from one time to the next, so they
// are there at once when you play a song again.

// Count this up when parseLrc(), wordLines(), pickLyrics(), choose() or lend() give another
// result than before: then every song is looked up again.
const NAME = 'lyrics-2'
const MOST = 300 // songs, 3 or 4 KB each
const SLOW = 500 // ms: asking LRCLIB is quicker than a disk this slow

let shelf
const open = () => (shelf ||= (async () => {
  for (const k of await caches.keys()) if (k.startsWith('lyrics-') && k !== NAME) await caches.delete(k)
  return caches.open(NAME)
})().catch(() => null)) // not every browser lets a page keep things
const at = (uri) => `/lyrics/${encodeURIComponent(uri)}`

// { on, result }: when it was put away and what. null if it isn't there.
export async function takeOut(uri) {
  const look = async () => {
    const kept = await (await (await open())?.match(at(uri)))?.json()
    return kept?.result?.lines?.length ? kept : null
  }
  return Promise.race([look().catch(() => null), new Promise((r) => setTimeout(r, SLOW, null))])
}

export async function putAway(uri, result) {
  try {
    const box = await open()
    await box?.put(at(uri), new Response(JSON.stringify({ on: Date.now(), result })))
    const all = await box?.keys() // the ones put away last come last
    for (const k of all?.slice(0, -MOST) || []) await box.delete(k)
  } catch { /* the disk is full: they're looked up again */ }
}
