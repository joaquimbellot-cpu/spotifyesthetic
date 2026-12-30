import { useEffect, useRef } from 'react'
import { H, N, W, backdrop } from '../backdrop.js'

const FADE = 900

// Aesthetic mode's background (src/backdrop.js). A tiny canvas that the screen
// stretches, so it costs next to nothing; it only moves when the song changes.
export function ColourBg({ src, tint, onTone }) {
  const ref = useRef(null)
  const shown = useRef(null)
  // A restarted graphics process (a driver reset, waking from sleep) hands the canvas back empty.
  useEffect(() => {
    const cv = ref.current
    const again = () => shown.current && cv.getContext('2d').putImageData(new ImageData(shown.current, W, H), 0, 0)
    cv.addEventListener('contextrestored', again)
    return () => cv.removeEventListener('contextrestored', again)
  }, [])
  useEffect(() => {
    let live = true, raf = 0
    const cx = ref.current.getContext('2d')
    const show = (dots) => {
      if (!live) return
      const { data, ...tone } = backdrop(dots, tint)
      onTone(tone)
      // From the last song's colours to this one's, also when that was still on its way.
      const img = new ImageData(W, H), from = shown.current?.slice()
      shown.current = img.data
      const quick = !from || matchMedia('(prefers-reduced-motion:reduce)').matches
      const start = performance.now()
      const step = (now) => {
        const t = quick ? 1 : Math.min(1, Math.max(0, now - start) / FADE), k = t * t * (3 - 2 * t)
        for (let i = 0; i < data.length; i++) img.data[i] = k < 1 ? from[i] + (data[i] - from[i]) * k : data[i]
        cx.putImageData(img, 0, 0)
        if (t < 1) raf = requestAnimationFrame(step)
      }
      step(start)
    }
    if (!src) { show(null); return () => { live = false; cancelAnimationFrame(raf) } }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const cv = document.createElement('canvas')
        cv.width = cv.height = N
        const c = cv.getContext('2d', { willReadFrequently: true })
        c.imageSmoothingQuality = 'high'
        c.drawImage(img, 0, 0, N, N)
        show(c.getImageData(0, 0, N, N).data)
      } catch { show(null) }
    }
    img.onerror = () => show(null)
    img.src = src
    return () => { live = false; cancelAnimationFrame(raf) } // a slow cover must not replace the one after it
  }, [src, tint, onTone])
  return <canvas ref={ref} className="cbg" width={W} height={H} aria-hidden="true" />
}
