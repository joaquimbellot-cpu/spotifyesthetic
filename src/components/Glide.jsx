import { Component, createRef } from 'react'
import { EASE, still } from './BigArt.jsx'

// What moves along, each on its own, and what only fades in at its new place.
const PARTS = '.ctl button, .prog > *, .right > *'
const FADES = '.mid b, .mid small, .mid img'

// The bar at the bottom. When the cover gets big or small (`big`), its buttons and the
// play bar glide from where they were to their new place, together with the cover (BigArt).
// A class, because only a class can look at the page just before it changes.
export class Glide extends Component {
  bar = createRef()
  moves = []

  // Where everything is now. In the middle of a move that is where it is seen,
  // so a click halfway turns it around from there.
  getSnapshotBeforeUpdate(prev) {
    if (prev.big === this.props.big || still()) return null
    const bar = this.bar.current, { backgroundColor, borderRadius } = getComputedStyle(bar)
    return { pill: { box: bar.getBoundingClientRect(), backgroundColor, borderRadius }, parts: new Map([...bar.querySelectorAll(PARTS)].map((el) => [el, look(el)])) }
  }

  componentDidUpdate(prev, _, was) {
    if (prev.big !== this.props.big) this.stop()
    if (!was) return
    const { big } = this.props, bar = this.bar.current, duration = big ? 620 : 460
    const fade = (el) => el.animate([{ opacity: 0 }, {}], { duration: duration * 0.6, delay: duration * 0.3, easing: 'ease', fill: 'backwards' })
    // First look at everything, then move it: each look after a move would lay the page out again.
    const now = [...bar.querySelectorAll(PARTS)].map((el) => [el, was.parts.get(el), look(el)]).filter(([, , to]) => to.w)
    const { left, top } = bar.getBoundingClientRect(), { box, ...skin } = was.pill
    this.moves = now.map(([el, from, to]) => {
      if (!from?.w) return fade(el) // (the ring's button is only there on the big cover)
      const k = from.w / to.w
      // The play bar only gets longer or shorter, the rest keeps its shape.
      const size = el.matches('.prog > input') ? `scaleX(${k})` : el.matches('.prog > span') ? '' : `scale(${k})`
      return el.animate([{ transform: `translate(${from.x - to.x}px,${from.y - to.y}px) ${size}`, backgroundColor: from.bg, borderRadius: from.round, opacity: from.opacity }, {}], { duration, easing: EASE })
    })
    this.moves.push(...[...bar.querySelectorAll(FADES)].map(fade))
    // The pill around it has no place on the big cover: it fades away where it was, and comes back where it goes.
    this.moves.push(big
      ? bar.animate([{ ...skin, left: `${box.left - left}px`, top: `${box.top - top}px`, width: `${box.width}px`, height: `${box.height}px`, opacity: 1 },
        { ...skin, left: `${box.left - left}px`, top: `${box.top - top}px`, width: `${box.width}px`, height: `${box.height}px`, opacity: 0 }], { duration: 260, easing: 'ease', pseudoElement: '::before' })
      : bar.animate([{ backgroundColor: 'transparent', borderColor: 'transparent' }, {}], { duration, easing: 'ease' }))
  }

  componentWillUnmount() { this.stop() }

  stop() { this.moves.forEach((m) => m.cancel()); this.moves = [] }

  render() { return <div className="bar" ref={this.bar}>{this.props.children}</div> }
}

// Its middle and width on the screen, and what it looks like there.
function look(el) {
  const r = el.getBoundingClientRect(), { backgroundColor: bg, borderRadius: round, opacity } = getComputedStyle(el)
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, bg, round, opacity }
}
