import { useEffect, useRef } from 'react'

// The blur is painted once into a tiny picture, which the page scales up to fill
// the screen: smooth and almost free.
function picture(img) {
  const cv = document.createElement('canvas')
  cv.width = 64
  cv.height = 40
  const cx = cv.getContext('2d', { willReadFrequently: true }) // (kept off the GPU, so a reset there can't hand it back empty)
  cx.filter = 'blur(3px) saturate(1.35) brightness(0.45)'
  if (img) cx.drawImage(img, -8, -8, cv.width + 16, cv.height + 16)
  else { cx.fillStyle = '#1a1c26'; cx.fillRect(0, 0, cv.width, cv.height) }
  return cv.toDataURL()
}

// Blurred album-art background. It is a CSS picture in the page, not a canvas on
// top of it: that is a layer of its own, blended again for every frame of the words.
export function BgArt({ src }) {
  const ref = useRef(null)
  useEffect(() => {
    let live = true // a slow cover must not replace the one after it
    const show = (img) => {
      const next = new Image()
      // (put up only once it is loaded: no empty frame between two covers)
      next.onload = () => live && ref.current.style.setProperty('--art', `url(${next.src})`)
      next.src = picture(img)
    }
    if (!src) show(null)
    else {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => live && show(img)
      img.onerror = () => live && show(null)
      img.src = src
    }
    return () => { live = false }
  }, [src])
  return <div ref={ref} className="bg" aria-hidden="true" />
}
