import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches
export const EASE = 'cubic-bezier(.3,.9,.25,1)'

// The album cover in a wide window with black around it. The cover itself is whole
// and sharp in the middle; to the sides it goes on as its own soft mirror image.
// It grows out of the cover on the card (`card` is its ref) and shrinks back into it.
// `light`: how light the cover is, from 0 (black) to 1 (white).
export function BigArt({ src, open, card, light = 0, words = true }) {
  const [there, setThere] = useState(open)
  // The last cover that has loaded (`top`) and, while that one fades in, the one under it.
  const [{ top, below }, setCovers] = useState({})
  const ref = useRef(null)
  const was = useRef(open)
  const first = useRef(true)

  // Without a picture there is nothing to shrink back, so it is gone at once. A
  // layout effect, so that the next cover is there before anything is painted.
  useLayoutEffect(() => { if (open) setThere(true); else if (!src) setThere(false) }, [open, src])
  // Gone from the screen, the next cover has nothing to fade in over. A song
  // change in the middle of a fade: the one fading in is the one to keep.
  if (top && (!there || !src)) setCovers({})
  else if (below && src !== top) setCovers({ top })
  const under = src === top ? below : top
  const loaded = () => setCovers((c) => (c.top === src ? c : { top: src, below: c.top }))
  // A picture that stayed on the page has no second load event (going back to the
  // song before while the new cover is still fading in).
  useLayoutEffect(() => {
    const img = [...(ref.current?.querySelectorAll('.sharp') || [])].at(-1)
    if (img?.complete && img.naturalWidth) loaded()
  }, [src, there])
  useEffect(() => {
    if (!below) return
    const id = setTimeout(() => setCovers({ top }), 900)
    return () => clearTimeout(id)
  }, [top, below])

  useLayoutEffect(() => {
    if (!there || !ref.current) return
    // Opened like this (it stays big after a restart): nothing to grow from.
    const start = first.current && open
    first.current = false
    if (start && was.current) return
    was.current = open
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
    <div className={`bigart${words ? '' : ' nowords'}`} ref={ref} aria-hidden="true">
      <div className="dark" />
      <div className="art">
        {under && <Cover key={under} src={under} />}
        {/* Unseen until it has loaded, then it fades in. One that can't load takes the old one with it. */}
        <Cover key={src} src={src} look={!under ? '' : src === top ? ' in' : ' wait'} onLoad={loaded} onError={() => setCovers({})} />
        <div className="shade" style={{ '--light': Math.min(1, Math.max(0, (light - 0.4) / 0.45)).toFixed(2) }} />
      </div>
    </div>
  )
}

const Cover = ({ src, look = '', ...loads }) => (
  <div className={`cover1${look}`}>
    <div className="soft"><img src={src} alt="" /><img src={src} alt="" /><img src={src} alt="" /></div>
    <img className="sharp" src={src} alt="" {...loads} />
  </div>
)

// Where the cover on the card is, seen from the big one (only its square middle shows there). The card leans toward
// the mouse, so its place is measured from its layout and not from the screen.
function from(img, art) {
  // No card, or it is hidden for the music video: fade where it is.
  const box = img?.offsetWidth && img.closest('.stage').getBoundingClientRect()
  if (!box) return { opacity: 0 }
  const el = img.closest('.card')
  const x = box.left + el.offsetLeft + img.offsetLeft + img.offsetWidth / 2, y = box.top + el.offsetTop + img.offsetTop + img.offsetHeight / 2
  const w = art.offsetWidth, h = art.offsetHeight, side = Math.min(w, h), k = img.offsetWidth / side
  return { transform: `translate(${x - innerWidth / 2}px,${y - innerHeight / 2}px) scale(${k})`, clipPath: `inset(${(h - side) / 2}px ${(w - side) / 2}px round ${12 / k}px)` }
}
