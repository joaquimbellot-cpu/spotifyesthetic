import { useEffect, useRef, useState } from 'react'

export const fmt = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Re-renders the calling component on every animation frame (or every `ms`).
export function useTick(ms = 0) {
  const [, set] = useState(0)
  useEffect(() => {
    let id
    if (ms) { id = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(id) }
    const loop = () => { set((n) => n + 1); id = requestAnimationFrame(loop) }
    id = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(id)
  }, [ms])
}

export function useStored(key, initial) {
  const [v, setV] = useState(() => {
    try { const raw = localStorage.getItem(key); return raw ? { ...initial, ...JSON.parse(raw) } : initial } catch { return initial }
  })
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* ignore */ }
  }, [key, v])
  return [v, setV]
}

// Average colour of an image, used to tint the glow and accents.
export function useAccent(url, fallback = '#c6ff3a') {
  const [c, setC] = useState(fallback)
  useEffect(() => {
    if (!url) return
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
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
        }
      } catch { setC(fallback) }
    }
    img.src = url
  }, [url, fallback])
  return c
}
