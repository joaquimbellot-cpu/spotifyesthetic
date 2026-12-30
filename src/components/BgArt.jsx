import { useEffect, useRef } from 'react'

function paint(cv, img) {
  const cx = cv.getContext('2d')
  cx.clearRect(0, 0, cv.width, cv.height)
  cx.filter = 'blur(3px) saturate(1.35) brightness(0.45)'
  if (img) cx.drawImage(img, -8, -8, cv.width + 16, cv.height + 16)
  else { cx.fillStyle = '#1a1c26'; cx.fillRect(0, 0, cv.width, cv.height) }
}

// Blurred album-art background. The blur is painted once into a tiny canvas,
// which the GPU then scales up to fill the screen: smooth and almost free.
export function BgArt({ src }) {
  const ref = useRef(null)
  const shown = useRef() // what is painted: a cover, or null for the plain fill
  // A restarted graphics process (a driver reset, waking from sleep) hands the canvas back empty.
  useEffect(() => {
    const cv = ref.current
    const again = () => shown.current !== undefined && paint(cv, shown.current)
    cv.addEventListener('contextrestored', again)
    return () => cv.removeEventListener('contextrestored', again)
  }, [])
  useEffect(() => {
    const show = (img) => paint(ref.current, (shown.current = img))
    if (!src) { show(null); return }
    let live = true // a slow cover must not replace the one after it
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => live && show(img)
    img.onerror = () => live && show(null)
    img.src = src
    return () => { live = false }
  }, [src])
  return <canvas ref={ref} className="bg" width="64" height="40" aria-hidden="true" />
}
