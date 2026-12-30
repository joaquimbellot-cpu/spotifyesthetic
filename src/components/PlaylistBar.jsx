import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNearCovers } from '../nearCovers.js'
import { pickImage } from '../util.js'
import { Icon } from './Icons.jsx'

// Spotify keeps Liked Songs apart from the playlists; in the bar it is one of them.
export const LIKED = { id: 'liked', name: 'Liked Songs', uri: null, images: [], liked: true }

// Playlists in the order you chose, without the ones you hid. Playlists you
// haven't placed yet (new ones) come after, in Spotify's order; Liked Songs
// comes first, as in Spotify, until you move it.
export function barPlaylists(playlists, order, hidden) {
  const pos = new Map((order || []).map((id, i) => [id, i]))
  const off = new Set(hidden || [])
  return playlists
    .map((pl, i) => ({ pl, k: pos.has(pl.id) ? pos.get(pl.id) : pl.liked ? -1 : 1e6 + i }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.pl)
    .filter((pl) => !off.has(pl.id))
}

// draggable is off so that dragging a cover scrolls the bar.
const Heart = () => <i className="lk" aria-hidden="true"><Icon name="heart" /></i>
const Cover = ({ src }) => (src ? <img data-src={src} alt="" draggable={false} /> : <i aria-hidden="true" />)

// The row of playlist pills. Scrolls with the mouse wheel, a trackpad, by
// dragging, or with the arrows at its ends; the pencil opens the editor.
// `covers` puts each playlist's picture in its pill (Aesthetic mode).
export function PlaylistBar({ shown, selected, onSelect, onEdit, covers }) {
  const ref = useRef(null)
  const [ends, setEnds] = useState({ l: false, r: false })
  const drag = useRef(null)
  useNearCovers(ref)

  const measure = () => {
    const el = ref.current
    if (!el) return
    const l = el.scrollLeft > 2
    const r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
    setEnds((o) => (o.l === l && o.r === r ? o : { l, r }))
  }

  useLayoutEffect(measure, [shown])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    // A normal (up/down) mouse wheel scrolls the bar sideways.
    const onWheel = (e) => {
      if (el.scrollWidth <= el.clientWidth) return
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (!d) return
      const before = el.scrollLeft
      el.scrollLeft += e.deltaMode === 1 ? d * 32 : d
      if (el.scrollLeft !== before) e.preventDefault()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => { el.removeEventListener('wheel', onWheel); ro.disconnect() }
  }, [])

  // Keep the chosen playlist in view.
  useEffect(() => {
    const b = ref.current?.querySelector('button.on')
    b?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected, shown])

  // Click and drag to scroll (a click that turned into a drag doesn't pick a playlist).
  const onPointerDown = (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    drag.current = { x: e.clientX, left: ref.current.scrollLeft, moved: false, id: e.pointerId }
  }
  const onPointerMove = (e) => {
    const d = drag.current
    if (!d) return
    // The button was let go outside the bar, so no pointerup came here to end the drag.
    if (!(e.buttons & 1)) {
      drag.current = null
      ref.current.classList.remove('dragging')
      return
    }
    const dx = e.clientX - d.x
    if (!d.moved && Math.abs(dx) > 5) {
      d.moved = true
      ref.current.setPointerCapture?.(d.id)
      ref.current.classList.add('dragging')
    }
    if (d.moved) ref.current.scrollLeft = d.left - dx
  }
  const endDrag = () => {
    const d = drag.current
    ref.current?.classList.remove('dragging')
    if (d?.moved) {
      // Swallow the click that ends the drag.
      const stop = (ev) => { ev.stopPropagation(); ev.preventDefault() }
      window.addEventListener('click', stop, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0)
    }
    drag.current = null
  }

  const page = (dir) => {
    const el = ref.current
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' })
  }

  return (
    <div className="plbar">
      <div className={`plscroll${ends.l ? ' fl' : ''}${ends.r ? ' fr' : ''}`}>
        <div className="pls" ref={ref} role="group" aria-label="Playlists" onScroll={measure}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
          {shown.map((x) => (
            <button key={x.id} className={x.id === selected ? 'on' : ''} aria-pressed={x.id === selected} onClick={() => onSelect(x.id)}>{covers && (x.liked ? <Heart /> : <Cover src={pickImage(x.images, 30)} />)}{x.name}</button>
          ))}
          {shown.length === 0 && <span className="muted plnone">No playlists in the bar</span>}
        </div>
        {ends.l && <button className="plarrow l" onClick={() => page(-1)} aria-label="Scroll playlists left" tabIndex={-1}>‹</button>}
        {ends.r && <button className="plarrow r" onClick={() => page(1)} aria-label="Scroll playlists right" tabIndex={-1}>›</button>}
      </div>
      <button className="pledit" onClick={onEdit} aria-label="Edit the playlist bar" title="Choose and order the playlists in this bar">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17.2V20h2.8l8.3-8.3-2.8-2.8zM19.7 7.1a1 1 0 0 0 0-1.4l-1.4-1.4a1 1 0 0 0-1.4 0l-1.3 1.3 2.8 2.8z" /></svg>
      </button>
    </div>
  )
}

// Pick which playlists show in the bar and drag them (or use the arrows) into
// the order you want.
export function PlaylistBarEditor({ playlists, order, hidden, onSave, onClose }) {
  const [list, setList] = useState(() => barPlaylists(playlists, order, []).map((pl) => pl.id))
  const [off, setOff] = useState(() => new Set(hidden || []))
  const [q, setQ] = useState('')
  const [dragId, setDragId] = useState(null)
  const byId = new Map(playlists.map((pl) => [pl.id, pl]))
  const ql = q.trim().toLowerCase()

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const move = (id, to) => setList((l) => {
    const from = l.indexOf(id)
    if (from < 0 || to < 0 || to >= l.length || from === to) return l
    const n = l.slice()
    n.splice(from, 1)
    n.splice(to, 0, id)
    return n
  })
  const flip = (id) => setOff((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n })
  // Before the playlists have loaded there is nothing to save, only your settings to lose.
  const save = () => { if (playlists.length) onSave(list, [...off].filter((id) => byId.has(id))); onClose() }
  const reset = () => { setList(playlists.map((pl) => pl.id)); setOff(new Set()) }
  const shownCount = list.filter((id) => !off.has(id)).length

  return (
    <div className="dlg open" role="dialog" aria-modal="true" aria-labelledby="barH" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bared">
        <h3 id="barH">Playlist bar</h3>
        <p className="muted">Tick the playlists you want in the bar and drag them into order. {shownCount} of {list.length} shown.</p>
        <div className="barq">
          <input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a playlist" spellCheck="false" aria-label="Find a playlist" />
          <button className="chip" onClick={() => setOff(new Set())}>Show all</button>
          <button className="chip" onClick={() => setOff(new Set(list))}>Hide all</button>
        </div>
        <ul className="barlist">
          {list.map((id, i) => {
            const pl = byId.get(id)
            if (!pl || (ql && !pl.name.toLowerCase().includes(ql))) return null
            const on = !off.has(id)
            return (
              <li key={id} className={`${on ? '' : 'off'}${dragId === id ? ' drag' : ''}`}
                draggable={!ql}
                onDragStart={(e) => { setDragId(id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id) }}
                onDragOver={(e) => { if (!dragId || dragId === id) return; e.preventDefault(); move(dragId, i) }}
                onDragEnd={() => setDragId(null)}
                onDrop={(e) => { e.preventDefault(); setDragId(null) }}>
                {!ql && <span className="grip" aria-hidden="true">⋮⋮</span>}
                <label>
                  <input type="checkbox" checked={on} onChange={() => flip(id)} />
                  {pl.liked ? <Heart /> : pl.images?.at(-1)?.url ? <img src={pl.images.at(-1).url} alt="" loading="lazy" /> : <i />}
                  <span>{pl.name}</span>
                </label>
                <span className="updown">
                  <button onClick={() => move(id, i - 1)} disabled={i === 0} aria-label={`Move ${pl.name} up`}>↑</button>
                  <button onClick={() => move(id, i + 1)} disabled={i === list.length - 1} aria-label={`Move ${pl.name} down`}>↓</button>
                </span>
              </li>
            )
          })}
        </ul>
        <div className="barbtns">
          <button className="link" onClick={reset}>Reset to Spotify's order</button>
          <span>
            <button className="chip" onClick={onClose}>Cancel</button>
            <button className="chip browse" onClick={save}>Save</button>
          </span>
        </div>
      </div>
    </div>
  )
}
