import { memo, useEffect, useLayoutEffect, useRef } from 'react'
import { hexToRgb } from '../lyricStyles.js'

// One streak of light, seen from the side of the screen it lies on: a thin hot
// line at the edge and its glow, in `a` where it is brightest and `b` behind it.
// Painted once, small; the screen's graphics chip stretches it. So a light that
// is always moving takes no memory to speak of.
const W = 192, H = 96
function paint(canvas, a, b) {
  const cx = canvas.getContext('2d')
  const rgba = (c, o) => `rgba(${c.join()},${o})`
  const mix = (c, d, n) => c.map((x, k) => Math.round(x * n + d[k] * (1 - n)))
  const white = [255, 255, 255]
  // a glow around a point of the edge; stops: [how far, colour, how strong]
  const glow = (at, wide, deep, stops) => {
    const g = cx.createRadialGradient(0, 0, 0, 0, 0, 1)
    for (const [far, c, o] of stops) g.addColorStop(far, rgba(c, o))
    cx.save(); cx.translate(at * W, 0); cx.scale(wide * W, deep * H); cx.fillStyle = g; cx.fillRect(-1, 0, 2, 1); cx.restore()
  }
  cx.clearRect(0, 0, W, H)
  // softer than a neon tube: a light that glows, not one that burns
  glow(0.52, 0.46, 0.72, [[0, b, 0.26], [0.22, b, 0.13], [0.5, b, 0.045], [1, b, 0]])
  glow(0.77, 0.22, 1, [[0, a, 0.32], [0.18, a, 0.19], [0.42, a, 0.08], [0.7, a, 0.025], [1, a, 0]])
  glow(0.78, 0.07, 0.2, [[0, mix(a, white, 0.7), 0.4], [0.45, a, 0.18], [1, a, 0]])
  const line = cx.createLinearGradient(0, 0, W, 0)
  for (const [at, c, o] of [[0.04, b, 0], [0.42, b, 0.45], [0.66, a, 0.55], [0.77, mix(a, white, 0.4), 0.7], [0.8, mix(a, white, 0.4), 0.7], [0.84, a, 0.35], [0.97, a, 0]]) line.addColorStop(at, rgba(c, o))
  cx.fillStyle = line
  cx.fillRect(0, 0, W, 1.4)
}

// A light that runs around the edge of the screen, in the song's colours: two of
// them, on opposite sides. On each side a streak slides past; when it leaves at a
// corner, the one on the next side comes in. Only their transform changes.
//   still  holds the light where it is
//   beat   when this changes to something, the light swells for a moment
export const EdgeLight = memo(function EdgeLight({ still, beat, one, two, light }) {
  const ref = useRef(null)
  // Which part of the way around the top side takes, so the light turns the corners on time.
  useLayoutEffect(() => {
    const el = ref.current
    const run = () => el.style.setProperty('--top', (el.clientWidth / 2 / (el.clientWidth + el.clientHeight) || 0.3).toFixed(4))
    run()
    const ro = new ResizeObserver(run)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => {
    const [a, b] = [one, two].map(hexToRgb), pale = (c) => c.map((x) => Math.round(255 - (255 - x) / 4))
    ref.current.querySelectorAll('canvas').forEach((cv, k) => {
      const [x, y] = k % 2 ? [b, a] : [a, b]
      if (light) paint(cv, [255, 255, 255], pale(y)) // on a bright wall the light is white
      else paint(cv, x, y)
    })
  }, [one, two, light])
  useEffect(() => {
    if (!beat || still || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    ;[...ref.current.children].forEach((side, j) => side.animate?.([
      { transform: `rotate(${j * 90}deg)` },
      { transform: `rotate(${j * 90}deg) scaleY(1.25)`, offset: 0.14 },
      { transform: `rotate(${j * 90}deg)` },
    ], { duration: 900, easing: 'ease-out' }))
  }, [beat])
  return (
    <div ref={ref} className={`edge${still ? ' still' : ''}`}>
      {[0, 1, 2, 3].map((j) => <b key={j} style={{ '--side': j }}><i><canvas width={W} height={H} /><canvas width={W} height={H} /></i></b>)}
    </div>
  )
})
