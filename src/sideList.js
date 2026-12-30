// The song list at the side of Aesthetic mode. The songs float there, shrink to
// a few round covers while you're not using them, and grow back when you reach
// for them. The looks are in styles.css ("the floating songs").
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches
// On a phone-sized window the list sits below the lyrics, so there is nothing to
// make room for; without a mouse there is no reaching for it either.
const roomy = matchMedia('(min-width:761px) and (hover:hover)')

const FIRST = 6000 // the first time, you get to see that there is a list
const AFTER = 1500
let wasSmall = null // kept while you're in Focus mode or on the lyrics screen

const listOf = (el) => el?.querySelector('.list')
const songsOf = (list) => [...(list?.children || [])].filter((x) => x.matches('.row,.rowwrap'))
const playingIn = (list) => { const on = list?.querySelector('.row.on'); return on?.closest('.rowwrap') || on }
const inView = (list, x) => {
  const top = x.offsetTop - list.offsetTop
  return top + x.offsetHeight > list.scrollTop && top < list.scrollTop + list.clientHeight
}

// Big or small. `hold` keeps it big, for when you still have to pick something
// or there are no songs to show small; with `wait` (they're loading, or flying
// out) it stays the way it is.
export function useShrink(ref, { on, hold, wait }) {
  const [roomyNow, setRoomy] = useState(roomy.matches)
  const [busy, setBusy] = useState(false) // the mouse is on it, or you're in it with the Tab key
  const [small, setSmall] = useState(() => Boolean(wasSmall) && on && !hold && roomy.matches)
  const by = useRef({ mouse: false, keys: false, touch: false })
  const may = on && !hold && roomyNow && !busy

  useEffect(() => {
    const f = () => setRoomy(roomy.matches)
    roomy.addEventListener('change', f)
    return () => roomy.removeEventListener('change', f)
  }, [])

  useEffect(() => {
    if (wait) return
    if (!may) { setSmall(false); return }
    if (small) return
    let id
    const go = () => { if (ref.current?.matches(':hover')) id = setTimeout(go, AFTER); else { wasSmall = true; setSmall(true) } }
    id = setTimeout(go, by.current.touch ? 5000 : wasSmall === null ? FIRST : AFTER)
    return () => clearTimeout(id)
  }, [may, small, wait, ref])

  const sync = useCallback(() => setBusy(by.current.mouse || by.current.keys), [])
  // In the list with the Tab key? Only a real press of Tab counts: the browser
  // also gives a song its focus back when you return from another window.
  const tabAt = useRef(-1e4)
  useEffect(() => {
    const key = (e) => { if (e.key === 'Tab' && !e.altKey) tabAt.current = performance.now() }
    const mouse = () => { if (by.current.keys) { by.current.keys = false; sync() } }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', mouse, true)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', mouse, true) }
  }, [sync])
  // The song you were on is gone from the list (it started playing): nobody says so.
  useEffect(() => { if (by.current.keys && !ref.current?.contains(document.activeElement)) { by.current.keys = false; sync() } })
  // The songs drift a little until you reach for them: glide back into place, so they hold still.
  const settle = useCallback(() => {
    if (still()) return
    for (const x of ref.current?.querySelectorAll('[data-near]') || []) {
      const from = getComputedStyle(x).translate
      if (from !== 'none') x.animate({ translate: [from, '0px 0px'] }, { duration: 300, easing: 'ease-out' })
    }
  }, [ref])
  const enter = useCallback(() => { if (!by.current.mouse && !by.current.keys) settle(); by.current.mouse = true; sync() }, [settle, sync])
  const leave = useCallback((e) => {
    const go = () => { by.current.mouse = Boolean(ref.current?.matches(':hover')); sync() }
    if (e.buttons) window.addEventListener('pointerup', () => setTimeout(go), { once: true }) // still dragging the playlists or the scroll bar
    else { by.current.mouse = false; sync() }
  }, [ref, sync])

  const swallow = useRef(false)
  const handlers = {
    onPointerEnter: enter,
    // (when what covered the list goes away, nobody says that the mouse is on it)
    onPointerMove: () => { if (!by.current.mouse) enter() },
    onPointerLeave: leave,
    onFocus: () => { if (performance.now() - tabAt.current < 300) { by.current.keys = true; sync() } },
    onBlur: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) { by.current.keys = false; sync() } },
    // A finger can't point first: the first tap only opens the list.
    onPointerDownCapture: (e) => { by.current.touch = e.pointerType !== 'mouse'; swallow.current = small && by.current.touch },
    onClickCapture: (e) => { if (swallow.current) { swallow.current = false; e.stopPropagation(); e.preventDefault() } },
  }
  return { small, busy, handlers }
}

// Everything that depends on where the songs are. `songs` changes with every
// change to the list, `rows` as more of it is put on the screen, `shows` when
// it's another list (another playlist or tab).
export function useFloat(ref, { on, small, leaving, current, songs, rows, shows }) {
  const was = useRef({})
  useLayoutEffect(() => {
    const list = listOf(ref.current)
    if (!list) return
    const before = was.current
    was.current = { small, current, songs, shows }
    const same = before.current === current && before.songs === songs
    let all = songsOf(list)
    const next = list.classList.contains('upn') // Up next: the song that comes first counts, not the one playing
    const playing = next ? null : playingIn(list)
    const top = (x) => x.offsetTop - list.offsetTop
    let mid = next ? all[0] : playing
    // You had scrolled away from it: leave the list where you left it. The
    // playing song comes back into sight when the next one starts.
    if (small && same && !before.small && playing && !inView(list, playing)) mid = null

    // Keep the playing song in sight, unless you're looking through the list.
    const show = (smooth) => {
      const h = list.clientHeight
      if (!mid || !h || list.matches(':hover')) return
      let to
      if (small) to = top(mid) - (h - mid.offsetHeight) / 2
      else if (playing && (top(playing) < list.scrollTop || top(playing) + playing.offsetHeight > list.scrollTop + h)) to = top(playing) - h / 3
      else return
      list.scrollTo({ top: to, behavior: smooth && Math.abs(to - list.scrollTop) < h * 2 && !still() ? 'smooth' : 'instant' })
    }
    // Another list without the playing song starts at its top.
    if (before.shows !== shows && !mid) list.scrollTop = 0
    if (small || !same) show(on && before.shows === shows)

    // Which songs stay when the list is small: that one and a few around it,
    // smaller the further away.
    let marked = []
    const clear = () => { for (const x of marked) delete x.dataset.away; marked = [] }
    const mark = () => {
      clear()
      if (!on) return
      const seen = mid ? null : all.filter((x) => inView(list, x))
      const i = all.indexOf(mid || seen[seen.length >> 1])
      for (let d = -3; i >= 0 && d <= 3; d++) if (all[i + d]) { all[i + d].dataset.away = d; marked.push(all[i + d]) }
    }
    mark()

    // Again when there is more or less room, or when the window was minimized
    // (then nothing has a place, and the songs can't be measured).
    let h = list.clientHeight
    const ro = new ResizeObserver(() => {
      const old = h
      h = list.clientHeight
      if (h === old || !h || (old && !small)) return
      all = songsOf(list) // (more of them may be there by now)
      show(false); mark()
    })
    ro.observe(list)
    return () => { ro.disconnect(); clear() }
  }, [on, small, current, songs, shows])

  // Only the songs on the screen move: a movement on every song of a long
  // playlist would cost memory for each of them.
  useEffect(() => {
    const list = on && listOf(ref.current)
    if (!list) return
    const all = songsOf(list)
    // Only the songs on the screen and a few around it are watched: the browser
    // checks every watched one on every frame.
    let watched = new Set(all.filter((x) => x.hasAttribute('data-near')))
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        if (!watched.has(e.target)) continue // (news from before it was let go)
        e.target.toggleAttribute('data-near', e.isIntersecting)
        // (nothing changes in between, or the drifting would make a song at the edge flicker)
        if (e.intersectionRatio < 0.82 || e.intersectionRatio > 0.98) e.target.toggleAttribute('data-edge', e.isIntersecting && e.intersectionRatio < 0.82)
      }
    }, { root: list, threshold: [0, 0.82, 0.99] })
    // The first song that ends below y, found in a few steps however long the list is.
    const below = (y) => {
      let a = 0, b = all.length
      while (a < b) { const m = (a + b) >> 1; if (all[m].offsetTop - list.offsetTop + all[m].offsetHeight > y) b = m; else a = m + 1 }
      return a
    }
    const look = () => {
      const h = list.clientHeight
      if (!h) return // nothing has a place now (a minimized window)
      const now = new Set(all.slice(Math.max(0, below(list.scrollTop) - 4), below(list.scrollTop + h) + 5))
      for (const x of watched) if (!now.has(x)) { io.unobserve(x); x.removeAttribute('data-near'); x.removeAttribute('data-edge') }
      watched = now
      for (const x of now) io.observe(x) // (does nothing for one it has already)
    }
    look()
    list.addEventListener('scroll', look, { passive: true })
    const ro = new ResizeObserver(look)
    ro.observe(list)
    return () => { list.removeEventListener('scroll', look); ro.disconnect(); io.disconnect() }
  }, [on, songs, rows])

  // They float in one after the other, and out again when you hide the list.
  useLayoutEffect(() => {
    const list = on && listOf(ref.current)
    if (!list || still()) return
    const seen = songsOf(list).filter((x) => inView(list, x))
    const away = { opacity: 0, transform: leaving ? 'translate(-60px,0) scale(.9)' : 'translate(-26px,18px) scale(.92)' }
    const moves = seen.map((x, i) => x.animate(leaving ? [{}, away] : [away, {}], { duration: leaving ? 260 : 620, delay: i * (leaving ? 22 : 45), easing: leaving ? 'ease-in' : 'cubic-bezier(.22,1,.36,1)', fill: leaving ? 'forwards' : 'backwards' }))
    return () => { for (const m of moves) m.cancel() }
  }, [on, leaving, shows])
}

export const LEAVE = 560 // ms, until the last song is gone

// True a little longer than `show`, so that what leaves can leave nicely.
export function useStays(show, ms = LEAVE) {
  const [there, setThere] = useState(show)
  useEffect(() => {
    if (show) { setThere(true); return }
    wasSmall = null // it comes back big
    const id = setTimeout(() => setThere(false), still() ? 0 : ms)
    return () => clearTimeout(id)
  }, [show, ms])
  return show || there
}
