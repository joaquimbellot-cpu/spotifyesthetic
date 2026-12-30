import { useEffect } from 'react'

// Covers in a long row or grid get their address (from data-src) as they come
// near the visible part of it. loading="lazy" does that too, but then the browser
// looks at every picture still to load again on every frame the screen draws.
const NEAR = 1500 // px ahead of what you see, so they are there before you are

export function useNearCovers(ref) {
  useEffect(() => {
    const box = ref.current
    const look = () => {
      const waiting = box.querySelectorAll('img[data-src]')
      if (!waiting.length) return
      const b = box.getBoundingClientRect()
      if (!b.width) return // not drawn at all (window hidden): everything would seem near
      for (const img of waiting) {
        const r = img.getBoundingClientRect()
        if (r.top > b.bottom + NEAR || r.bottom < b.top - NEAR || r.left > b.right + NEAR || r.right < b.left - NEAR) continue
        img.src = img.dataset.src
        img.removeAttribute('data-src')
      }
    }
    // Look again when something is scrolled (also a row inside), the box changes
    // size, pictures are added or changed, or a late font moves them.
    box.addEventListener('scroll', look, { capture: true, passive: true })
    const sized = new ResizeObserver(look)
    sized.observe(box)
    const changed = new MutationObserver(look)
    changed.observe(box, { subtree: true, childList: true, attributeFilter: ['data-src'] })
    document.fonts.addEventListener('loadingdone', look)
    return () => {
      box.removeEventListener('scroll', look, { capture: true })
      sized.disconnect()
      changed.disconnect()
      document.fonts.removeEventListener('loadingdone', look)
    }
  }, [ref])
}
