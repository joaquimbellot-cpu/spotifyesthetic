import { memo } from 'react'

// A dark sky with a few very faint points of light, spread evenly, like the
// fibre-optic stars in a Rolls-Royce headliner. A handful breathe slowly. Always the same sky.
const W = 1600, H = 1000

// Worked out the first time the sky is shown, so a start without it doesn't pay for it.
function makeSky() {
  let seed = 7
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  // Of a few places each star takes the one that is furthest from the others, so there are no clumps.
  const all = []
  const stars = (n) => {
    let d = ''
    for (let k = 0; k < n; k++) {
      let best, far = -1
      for (let j = 0; j < 5; j++) {
        const x = rnd() * W, y = rnd() * H, near = Math.min(...all.map(([a, b]) => (a - x) ** 2 + (b - y) ** 2))
        if (near > far) { far = near; best = [x, y] }
      }
      all.push(best)
      d += `M${best[0].toFixed(0)} ${best[1].toFixed(0)}h.01`
    }
    return d
  }
  const paths = [
    { d: stars(8), w: 2.1, o: 0.6, c: '#ffffff' },
    { d: stars(26), w: 1.6, o: 0.42, c: '#eef2ff' },
    { d: stars(60), w: 1.2, o: 0.3, c: '#d6def8', dust: true },
  ]
  const twinkle = Array.from({ length: 4 }, (_, k) => ({ left: `${(((k * 0.618) % 1) * 84 + 8).toFixed(1)}%`, top: `${(rnd() * 80 + 10).toFixed(1)}%`, '--s': (0.6 + rnd() * 0.5).toFixed(2), '--d': `${(6 + rnd() * 5).toFixed(1)}s`, '--o': `${(-rnd() * 8).toFixed(1)}s` }))
  return { paths, twinkle }
}
let sky

export const Night = memo(function Night({ still }) {
  const { paths, twinkle } = (sky ||= makeSky())
  return (
    <span className={`night${still ? ' still' : ''}`} aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice">
        {paths.map((s) => <path key={s.w + s.c} className={s.dust ? 'dust' : undefined} d={s.d} stroke={s.c} strokeWidth={s.w} opacity={s.o} />)}
      </svg>
      {twinkle.map((st, k) => <i key={k} style={st} />)}
    </span>
  )
})
