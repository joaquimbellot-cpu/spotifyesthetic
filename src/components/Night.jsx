import { memo } from 'react'

// A dark night sky: a few hundred still stars, most of them in the Milky Way,
// and a handful that twinkle. Always the same sky.
let seed = 7
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
const bell = () => (rnd() + rnd() + rnd() + rnd() - 2) / 1.2 // around 0, mostly within ±1
const W = 1600, H = 1000
// `band` is the part of them that lies in the Milky Way, from lower left to upper right.
function stars(n, band) {
  let d = ''
  for (let k = 0; k < n; k++) {
    const inBand = rnd() < band, x = rnd() * W
    const y = inBand ? 850 - x * 0.45 + bell() * (120 + 55 * Math.sin(x / 210)) : rnd() * H
    d += `M${x.toFixed(0)} ${y.toFixed(0)}h.01`
  }
  return d
}
const SKY = [
  { d: stars(620, 0.78), w: 1, o: 0.34, c: '#c9d3ff', dust: true },
  { d: stars(210, 0.55), w: 1.3, o: 0.55, c: '#ffffff', dust: true },
  { d: stars(46, 0.35), w: 1.7, o: 0.75, c: '#ffffff' },
  { d: stars(12, 0.3), w: 2.1, o: 0.85, c: '#bcd0ff' },
  { d: stars(8, 0.3), w: 2.1, o: 0.8, c: '#ffdcb8' },
]
const TWINKLE = Array.from({ length: 9 }, (_, k) => ({ left: `${(((k * 0.618) % 1) * 94 + 3).toFixed(1)}%`, top: `${(rnd() * 90 + 4).toFixed(1)}%`, '--s': (0.6 + rnd() * 0.7).toFixed(2), '--d': `${(4 + rnd() * 5).toFixed(1)}s`, '--o': `${(-rnd() * 8).toFixed(1)}s` }))

export const Night = memo(function Night({ still }) {
  return (
    <span className={`night${still ? ' still' : ''}`} aria-hidden="true">
      <span className="milky" />
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice">
        {SKY.map((s) => <path key={s.w + s.c} className={s.dust ? 'dust' : undefined} d={s.d} stroke={s.c} strokeWidth={s.w} opacity={s.o} />)}
      </svg>
      {TWINKLE.map((st, k) => <i key={k} style={st} />)}
    </span>
  )
})
