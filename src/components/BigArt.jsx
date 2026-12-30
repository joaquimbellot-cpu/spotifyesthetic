import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches
const EASE = 'cubic-bezier(.3,.9,.25,1)'

// The album cover as the whole background, like on an iPhone's lock screen. It
// grows out of the cover on the card (`card` is its ref) and shrinks back into
// it. Only a transform moves, so it stays smooth.
export function BigArt({ src, open, card }) {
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
    const img = ref.current?.querySelector('.art').lastChild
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
    const art = ref.current.querySelector('.art'), shade = ref.current.querySelector('.shade')
    const ms = still() ? 1 : open ? 620 : 460
    const place = from(card.current?.querySelector('img'), art)
    const moves = [
      art.animate(open ? [place, {}] : [{}, place], { duration: ms, easing: EASE, fill: 'both' }),
      shade.animate([{ opacity: open ? 0 : 1 }, { opacity: open ? 1 : 0 }], { duration: ms, easing: 'ease', fill: 'both' }),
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
      <div className="art">
        {under && <img key={under} src={under} alt="" />}
        {/* Unseen until it has loaded, then it fades in. One that can't load takes the old one with it. */}
        <img key={src} className={!under ? '' : src === top ? 'in' : 'wait'} src={src} alt="" onLoad={loaded} onError={() => setCovers({})} />
      </div>
      <div className="shade" />
    </div>
  )
}

// Where the cover on the card is, seen from the big one. The card leans toward
// the mouse, so its place is measured from its layout and not from the screen.
function from(img, art) {
  // No card, or it is hidden for the music video: fade where it is.
  const box = img?.offsetWidth && img.closest('.stage').getBoundingClientRect()
  if (!box) return { opacity: 0 }
  const el = img.closest('.card')
  const x = box.left + el.offsetLeft + img.offsetLeft + img.offsetWidth / 2, y = box.top + el.offsetTop + img.offsetTop + img.offsetHeight / 2
  const k = img.offsetWidth / art.offsetWidth
  return { transform: `translate(${x - innerWidth / 2}px,${y - innerHeight / 2}px) scale(${k})`, borderRadius: `${12 / k}px` }
}
