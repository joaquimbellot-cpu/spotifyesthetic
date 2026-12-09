import { useEffect, useRef } from 'react'

// Blurred album-art background. The blur is painted once into a tiny canvas,
// which the GPU then scales up to fill the screen: smooth and almost free.
export function BgArt({ src }) {
  const ref = useRef(null)
  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const cx = cv.getContext('2d')
    const paint = (img) => {
      cx.clearRect(0, 0, cv.width, cv.height)
      cx.filter = 'blur(3px) saturate(1.35) brightness(0.45)'
      if (img) cx.drawImage(img, -8, -8, cv.width + 16, cv.height + 16)
      else { cx.fillStyle = '#1a1c26'; cx.fillRect(0, 0, cv.width, cv.height) }
    }
    if (!src) { paint(null); return }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => paint(img)
    img.onerror = () => paint(null)
    img.src = src
  }, [src])
  return <canvas ref={ref} className="bg" width="64" height="40" aria-hidden="true" />
}
