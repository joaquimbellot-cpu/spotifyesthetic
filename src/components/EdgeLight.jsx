import { memo, useEffect, useLayoutEffect, useRef } from 'react'
import { hexToRgb } from '../lyricStyles.js'

// The light all the way around the screen, unrolled into one strip: `a` half the
// way, `b` the other half, melting into each other. It is lit everywhere, only a
// little less where the colours meet, so there is never a spot to look at.
// The strip holds two rounds, so it can slide one round along without a seam.
// Painted once, small; the screen's graphics chip stretches it. So a light that
// is always moving takes no memory to speak of.
const W = 512, H = 96
// The same strip goes on every canvas, so it is worked out once and put on each.
function paint(canvases, a, b, strong) {
  const img = canvases[0].getContext('2d').createImageData(W, H), lin = (v) => (v / 255) ** 2.2
  for (let x = 0; x < W; x++) {
    const u = ((x + 0.5) / W) * 4 * Math.PI // two rounds
    const n = 0.5 + 0.5 * Math.cos(u + 0.35 * Math.sin(u)), even = 0.7 + 0.3 * Math.cos(2 * u)
    // mixed as light is, so halfway is as bright as the ends and not muddy
    const c = a.map((v, k) => 255 * (lin(v) * n + lin(b[k]) * (1 - n)) ** (1 / 2.2))
    const reach = 1 + 0.14 * Math.sin(3 * u + 1) // here and there it falls a bit further into the screen
    for (let y = 0; y < H; y++) {
      const d = (y + 0.5) / H, far = d / reach
      const rim = Math.exp(-((d / 0.06) ** 2)) // the edge itself: a fine, slightly white line
      const glow = 0.32 * Math.exp(-far / 0.105) + 0.3 * Math.exp(-far / 0.26)
      const o = strong * even * (glow + 0.2 * rim) * (1 - d) ** 2, i = (y * W + x) * 4
      for (let k = 0; k < 3; k++) img.data[i + k] = c[k] + (255 - c[k]) * 0.3 * rim
      img.data[i + 3] = 255 * o
    }
  }
  for (const canvas of canvases) canvas.getContext('2d').putImageData(img, 0, 0)
}

// A light around the edge of the screen in the song's colours, which slowly flow
// around it. Each side shows its part of the same strip, so the colours go around
// the corners. Only transforms change.
//   still  holds the light where it is
//   beat   when this changes to something, the light swells for a moment
export const EdgeLight = memo(function EdgeLight({ still, beat, one, two, light }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const a = hexToRgb(one), b = hexToRgb(two), pale = b.map((x) => Math.round(255 - (255 - x) / 4))
    const el = ref.current
    const draw = (cvs) => {
      if (light) paint(cvs, [255, 255, 255], pale, 1) // on a bright wall the light is white
      else paint(cvs, a, b, 1)
    }
    draw([...el.querySelectorAll('canvas')])
    // A restarted graphics process hands the canvases back empty. (The event
    // doesn't bubble, so it is caught on its way down.)
    const again = (e) => draw([e.target])
    el.addEventListener('contextrestored', again, true)
    return () => el.removeEventListener('contextrestored', again, true)
  }, [one, two, light])
  useEffect(() => {
    if (!beat || still || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    ;[...ref.current.children].forEach((side, j) => side.animate?.([
      { transform: `rotate(${j * 90}deg)` },
      { transform: `rotate(${j * 90}deg) scaleY(1.14)`, offset: 0.25 },
      { transform: `rotate(${j * 90}deg)` },
    ], { duration: 1400, easing: 'ease-in-out' }))
  }, [beat])
  return (
    <div ref={ref} className={`edge${still ? ' still' : ''}`}>
      {[0, 1, 2, 3].map((j) => <b key={j} style={{ '--side': j }}><canvas width={W} height={H} /></b>)}
    </div>
  )
})
