import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches
const EASE = 'cubic-bezier(.3,.9,.25,1)'

// The album cover in a wide window with black around it. The cover itself is whole
// and sharp in the middle; to the sides it goes on as its own soft mirror image.
// It grows out of the cover on the card (`card` is its ref) and shrinks back into it.
export function BigArt({ src, open, card }) {
  const [there, setThere] = useState(open)
  const [last, setLast] = useState(null) // the song before, under the new cover until that has faded in
  const ref = useRef(null)
  const was = useRef({ open, src })
  const first = useRef(true)

  useEffect(() => { if (open) setThere(true) }, [open])
  useEffect(() => {
    if (was.current.src !== src) { setLast(was.current.src); was.current.src = src }
    const id = setTimeout(() => setLast(null), 900)
    return () => clearTimeout(id)
  }, [src])

  useLayoutEffect(() => {
    if (!there || !ref.current) return
    // Opened like this (it stays big after a restart): nothing to grow from.
    const start = first.current && open
    first.current = false
    if (start && was.current.open) return
    was.current.open = open
    const art = ref.current.querySelector('.art'), dark = ref.current.querySelector('.dark')
    const ms = still() ? 1 : open ? 620 : 460
    const whole = { transform: 'none', clipPath: `inset(0 0 round ${getComputedStyle(art).borderRadius})` }
    const place = from(card.current?.querySelector('img'), art)
    const moves = [
      art.animate(open ? [place, whole] : [whole, place], { duration: ms, easing: EASE, fill: 'both' }),
      dark.animate([{ opacity: open ? 0 : 1 }, { opacity: open ? 1 : 0 }], { duration: ms, easing: 'ease', fill: 'both' }),
    ]
    let live = true
    moves[0].finished.then(() => {
      if (!live) return
      if (open) moves.forEach((m) => m.cancel()); else setThere(false)
    }).catch(() => {})
    return () => { live = false; moves.forEach((m) => m.cancel()) }
  }, [open, there, card])
  useEffect(() => { if (!there) first.current = false }, [there])

  if (!there || !src) return null
  return (
    <div className="bigart" ref={ref} aria-hidden="true">
      <div className="dark" />
      <div className="art">
        {last && last !== src && <Cover src={last} />}
        <Cover key={src} src={src} fresh={last && last !== src} />
        <div className="shade" />
      </div>
    </div>
  )
}

const Cover = ({ src, fresh }) => (
  <div className={`cover1${fresh ? ' in' : ''}`}>
    <div className="soft"><img src={src} alt="" /><img src={src} alt="" /><img src={src} alt="" /></div>
    <img className="sharp" src={src} alt="" />
  </div>
)

// Where the cover on the card is, seen from the big one (only its square middle shows there). The card leans toward
// the mouse, so its place is measured from its layout and not from the screen.
function from(img, art) {
  const box = img?.closest('.stage')?.getBoundingClientRect()
  if (!box) return { opacity: 0 }
  const el = img.closest('.card')
  const x = box.left + el.offsetLeft + img.offsetLeft + img.offsetWidth / 2, y = box.top + el.offsetTop + img.offsetTop + img.offsetHeight / 2
  const w = art.offsetWidth, h = art.offsetHeight, side = Math.min(w, h), k = img.offsetWidth / side
  return { transform: `translate(${x - innerWidth / 2}px,${y - innerHeight / 2}px) scale(${k})`, clipPath: `inset(${(h - side) / 2}px ${(w - side) / 2}px round ${12 / k}px)` }
}
