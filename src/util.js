import { useEffect, useRef, useState } from 'react'
import { loadCover } from './cover.js'

export const fmt = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Re-renders the calling component on every animation frame (or every `ms`; never for `null`).
export function useTick(ms = 0) {
  const [, set] = useState(0)
  useEffect(() => {
    if (ms === null) return
    let id
    if (ms) { id = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(id) }
    const loop = () => { set((n) => n + 1); id = requestAnimationFrame(loop) }
    id = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(id)
  }, [ms])
}

// Remembered from one time to the next, except for the ones named in `anew`: these
// are back at their initial value every time the app starts. Another tab may be
// saving too, so only what changed here is written over what is stored. Those
// named in `together` only make sense as a set: one changing writes them all.
const NOTHING = []
export function useStored(key, initial, anew = NOTHING, together = NOTHING) {
  const without = (o) => { const x = { ...o }; for (const k of anew) delete x[k]; return x }
  const read = () => { try { return JSON.parse(localStorage.getItem(key)) } catch { return null } }
  const [v, setV] = useState(() => {
    const kept = read()
    return kept ? { ...initial, ...without(kept) } : initial
  })
  const last = useRef(v) // as last loaded or saved here
  useEffect(() => {
    const old = last.current
    if (v === old) return
    last.current = v
    const set = together.some((k) => v[k] !== old[k])
    const mine = Object.entries(v).filter(([k, x]) => x !== old[k] || (set && together.includes(k)))
    try { localStorage.setItem(key, JSON.stringify(without({ ...v, ...read(), ...Object.fromEntries(mine) }))) } catch { /* ignore */ }
  }, [key, v])
  return [v, setV]
}

// Spotify sends each cover in a few sizes (usually 640, 300 and 64 px). A
// picture is kept in memory at the size it was downloaded, so a 640 px cover
// shown 40 px wide wastes about 1.6 MB: pick the smallest one that is still
// sharp at `cssPx` on this screen.
export function pickImage(images, cssPx) {
  const list = (images || []).filter((x) => x?.url)
  if (!list.length) return ''
  const need = cssPx * Math.min(window.devicePixelRatio || 1, 3)
  const sized = list.filter((x) => x.width || x.height)
  if (sized.length < list.length) {
    // Sizes not given (some playlist covers): Spotify lists the largest first.
    return (need <= 80 ? list.at(-1) : need <= 320 && list.length > 2 ? list[1] : list[0]).url
  }
  const big = (x) => Math.max(x.width || 0, x.height || 0)
  const ok = sized.filter((x) => big(x) >= need).sort((a, b) => big(a) - big(b))
  return (ok[0] || sized.sort((a, b) => big(b) - big(a))[0]).url
}

// False once the app window has been minimized or hidden for `after` ms (and
// true again as soon as it is back), so heavy things nobody can see, like the
// music video, can be let go. In a normal browser tab this follows the tab.
export function useWindowShown(after = 15000) {
  const [shown, setShown] = useState(true)
  useEffect(() => {
    let t = 0
    const set = (vis) => {
      clearTimeout(t)
      if (vis) setShown(true)
      else t = setTimeout(() => setShown(false), after)
    }
    const desk = window.desktop?.onVisibility
    if (desk) { const stop = desk(set); return () => { clearTimeout(t); stop() } }
    const onVis = () => set(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVis)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onVis) }
  }, [after])
  return shown
}

// Calls `back` (which must stay the same function) each time the window is shown
// or gets the focus again. The desktop app tells; its page can't see this itself.
export function useComeBack(back) {
  useEffect(() => {
    const desk = window.desktop?.onVisibility
    if (desk) return desk((shown) => { if (shown) back() })
    const look = () => { if (document.visibilityState === 'visible') back() }
    window.addEventListener('focus', look)
    document.addEventListener('visibilitychange', look)
    return () => { window.removeEventListener('focus', look); document.removeEventListener('visibilitychange', look) }
  }, [back])
}

// Average colour of an image, used to tint the glow and accents.
export function useAccent(url, fallback = '#c6ff3a') {
  const [c, setC] = useState(fallback)
  useEffect(() => {
    // Stopped on a new song, so a slow cover can't colour the song after it.
    return loadCover(url, (img) => {
      try {
        const cv = document.createElement('canvas')
        cv.width = cv.height = 24
        const cx = cv.getContext('2d')
        cx.drawImage(img, 0, 0, 24, 24)
        const d = cx.getImageData(0, 0, 24, 24).data
        let best = null, bestSat = -1
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], g = d[i + 1], b = d[i + 2]
          const max = Math.max(r, g, b), min = Math.min(r, g, b)
          const sat = max - min + max / 6
          if (sat > bestSat && max > 70) { bestSat = sat; best = [r, g, b] }
        }
        if (best) {
          const k = 255 / Math.max(...best) * 0.95
          setC(`rgb(${best.map((x) => Math.round(Math.min(255, x * k))).join(',')})`)
        } else setC(fallback) // a cover with no colour that is bright enough
      } catch { setC(fallback) }
    }, () => setC(fallback)) // no cover, or one that didn't load: the old song's colour must not stay
  }, [url, fallback])
  return c
}

// Runs `load` until it works: again a little later when the network or Spotify
// is down, and at once when the network comes back. For things the app can't do without.
export function useLoad(load) {
  useEffect(() => {
    let live = true
    let timer = 0
    let tries = 0
    let busy = false
    let done = false
    const go = async () => {
      if (!live || busy || done) return
      busy = true
      clearTimeout(timer)
      try { await load(() => live); done = true } catch (e) {
        console.error(e)
        if (e.status >= 400 && e.status < 500 && e.status !== 429) { done = true; return } // Spotify said no: asking again won't help
        timer = setTimeout(go, Math.min(30000, 2000 * 2 ** tries++))
      }
      busy = false
    }
    const online = () => { tries = 0; go() }
    go()
    window.addEventListener('online', online)
    return () => { live = false; clearTimeout(timer); window.removeEventListener('online', online) }
  }, [])
}

// Is this playlist what plays now, or what you just chose to play? Up next needs
// all of its songs then, also when its list is no longer on the screen.
export const playsFrom = (p, uri) => Boolean(uri) && (p.context === uri || p.chosen?.context === uri)

// Spotify takes a limited list of songs at a time: the ones around `uri`.
export function songsAround(songs, uri) {
  const from = Math.max(0, songs.findIndex((t) => t.uri === uri) - 10)
  return songs.slice(from, from + 100).map((t) => t.uri)
}
