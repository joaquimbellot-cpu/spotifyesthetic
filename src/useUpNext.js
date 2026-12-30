// The songs you lined up, and what plays after them. Spotify is only asked while
// the Up next list is on the screen, and then only when something changed: a
// new song, a song added, or the in-app player (which is free to ask) naming a
// different next song.
//
// Spotify lets apps add songs but not take them out again. So a song you remove
// is only hidden here, and skipped the moment its turn comes: an added one keeps
// its place in `added` as `gone`, one from the playlist itself (or lined up on a
// phone: `byHand`) is in `removed`.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getQueue, songOrder } from './spotify/api.js'
import { arrange, same } from './upnext.js'
import { pickImage } from './util.js'

const FRESH = 6000 // Spotify's list can run a few seconds behind a song just added
let n = 0

export function useUpNext(p, shown) {
  const [added, setAdded] = useState([])
  const [removed, setRemoved] = useState([])
  const [data, setData] = useState(null) // { queue, order, track, context, one: asked while this song repeats }
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState(null)
  const pRef = useRef(p)
  pRef.current = p
  const uri = p.track?.uri || null

  // The last song that came from the playlist itself. A song you added can be in
  // the playlist too, so the song playing doesn't say how far the playlist is.
  const base = useRef({ list: [], context: null })
  const addedRef = useRef(added)
  addedRef.current = added
  const removedRef = useRef(removed)
  removedRef.current = removed
  // You chose something to play yourself: that one isn't skipped, and from
  // another playlist none of the removed songs count any more.
  const picked = useRef(null) // the song you chose, until it shows up
  useEffect(() => {
    if (!p.chosen) return
    const { context, uri } = p.chosen
    picked.current = uri
    removedRef.current = context && uri && context === base.current.context ? removedRef.current.filter((t) => t.uri !== uri) : []
    setRemoved(removedRef.current)
    addedRef.current = addedRef.current.map((a) => (a.gone && a.uri === uri ? { ...a, gone: false } : a))
    setAdded(addedRef.current)
  }, [p.chosen])
  useEffect(() => {
    if (!p.track) return
    let i = addedRef.current.findIndex((a) => same(a, p.track))
    let r = i < 0 && p.context === base.current.context ? removedRef.current.findIndex((t) => same(t, p.track)) : -1
    let skip = i >= 0 ? addedRef.current[i].gone : r >= 0
    if (p.track.uri === picked.current) {
      picked.current = null
      // What matched is another copy with the same name: this one plays, and
      // that one is still skipped when it comes.
      if (skip) { i = r = -1; skip = false }
    }
    if (p.context !== base.current.context) { removedRef.current = []; setRemoved([]) }
    else if (r >= 0) { removedRef.current = removedRef.current.filter((_, k) => k !== r); setRemoved(removedRef.current) }
    if (skip) pRef.current.next()
    if (i >= 0) {
      setAdded((l) => l.slice(l.findIndex((a) => same(a, p.track)) + 1))
      // Most likely its turn came, but you may also have clicked it in the playlist.
      const [last, ...older] = base.current.list
      base.current = { context: p.context, list: [last, p.track, ...older].filter(Boolean).slice(0, 5) }
    } else base.current = { context: p.context, list: [p.track, ...(p.context === base.current.context ? base.current.list : [])].slice(0, 5) }
  }, [uri, p.context])

  const wanted = open && shown && Boolean(uri)
  const round = useRef(0)
  const load = useCallback(async (tries = 0) => {
    const my = ++round.current
    const context = pRef.current.context
    try {
      const [r, order] = await Promise.all([getQueue(), songOrder(context)])
      if (my !== round.current) return
      const now = pRef.current.track
      // The Web API runs a second or so behind: an answer about the song before
      // this one is no use, ask again shortly.
      if (r.current && now && !same(r.current, now) && tries < 3) { setTimeout(() => my === round.current && load(tries + 1), 1200); return }
      // While a song repeats, Spotify lists only that song, 20 times, and still
      // does for a moment after repeat is off again.
      const one = pRef.current.repeat === 'track'
      if (!one && r.queue.length > 1 && order?.length !== 1 && r.queue.every((t) => same(t, now)) && tries < 3) { setTimeout(() => my === round.current && load(tries + 1), 1200); return }
      setFailed(false)
      setData({ queue: r.queue, order, track: now, context, one })
    } catch { if (my === round.current) setFailed(true) }
  }, [])
  const nextUri = p.local ? p.upcoming?.uri || 'none' : ''
  const sent = added.filter((a) => a.sent).length
  useEffect(() => {
    if (!wanted) return
    const id = setTimeout(load, data ? 500 : 0)
    // Nothing tells us about a song added on a phone behind the next one.
    const every = setInterval(load, 30000)
    return () => { clearTimeout(id); clearInterval(every) }
  }, [wanted, uri, nextUri, sent, p.context, p.shuffle, p.repeat, p.local, load])
  useEffect(() => { // back online
    if (!failed || !wanted) return
    const id = setInterval(load, 5000)
    return () => clearInterval(id)
  }, [failed, wanted, load])

  const list = useMemo(() => {
    if (!data || (data.one && p.repeat !== 'track')) return null
    let queue = data.queue
    // The song just changed and Spotify hasn't answered yet: move the list up.
    const at = same(data.track, p.track) ? -1 : queue.findIndex((t) => same(t, p.track))
    if (at >= 0) queue = queue.slice(at + 1)
    return arrange({
      queue, added, base: base.current.list, order: data.order, shuffle: p.shuffle, repeat: p.repeat, ended: p.local && !p.upcoming && !added.length,
    })
  }, [data, added, uri, p.shuffle, p.repeat, p.local, nextUri])

  // Without the songs you took out.
  const seen = useMemo(() => {
    if (!list) return null
    const gone = added.filter((a) => a.gone)
    if (!gone.length && !removed.length) return list
    const mine = list.mine.slice(), own = removed.filter((t) => !t.byHand)
    for (const a of [...gone, ...removed.filter((t) => t.byHand)]) { const i = mine.findIndex((t) => same(t, a)); if (i >= 0) mine.splice(i, 1) }
    return { ...list, mine, missing: list.missing.filter((a) => !a.gone), rest: list.rest.filter((t) => !own.some((x) => same(x, t))) }
  }, [list, added, removed])

  // Songs Spotify no longer lists were removed or played elsewhere.
  useEffect(() => {
    if (!list?.missing.length || !same(data.track, p.track) || data.queue.length >= 20 && added.length >= 20) return
    const old = list.missing.filter((a) => a.sent && Date.now() - a.sent > FRESH)
    if (old.length) { setAdded((l) => l.filter((a) => !old.includes(a))); return }
    const id = setTimeout(load, FRESH)
    return () => clearTimeout(id)
  }, [list])

  const say = useCallback((x) => setNote({ ...x, id: ++n }), [])
  useEffect(() => {
    if (!note) return
    const id = setTimeout(() => setNote(null), note.bad ? 6000 : 2200)
    return () => clearTimeout(id)
  }, [note])

  // One at a time, so songs added quickly end up in the order you pressed them.
  const line = useRef(Promise.resolve())
  const add = useCallback((t) => {
    const pl = pRef.current
    const old = t?.uri && addedRef.current.find((a) => a.uri === t.uri)
    if (old?.gone) { // taken out before, and Spotify still has it: it only has to count again
      addedRef.current = addedRef.current.map((a) => (a === old ? { ...a, gone: false } : a))
      setAdded(addedRef.current)
      say({ text: `Added “${t.name}”`, image: pickImage(t.album?.images, 36) })
      return
    }
    if (!t?.uri || old) return
    if (!(pl.track || pl.notSong) || !pl.device) { // a song can wait behind a podcast too
      say({ bad: true, text: 'Nothing is playing yet.', act: 'Play it now', run: () => { setNote(null); pRef.current.playTrack(t.uri, t.album?.uri) } })
      return
    }
    const item = { uri: t.uri, name: t.name, artists: t.artists, album: t.album, id: ++n }
    addedRef.current = [...addedRef.current, item]
    setAdded(addedRef.current)
    line.current = line.current.then(() => pRef.current.queueAdd(t.uri)).then(() => {
      setAdded((l) => l.map((a) => (a.id === item.id ? { ...a, sent: Date.now() } : a)))
      say({ text: `Added “${t.name}”`, image: pickImage(t.album?.images, 36) })
    }).catch((e) => {
      setAdded((l) => l.filter((a) => a.id !== item.id))
      say({ bad: true, text: !e.status ? `Couldn't add “${t.name}”. Check your internet connection.`
        : e.status === 404 ? 'Nothing is playing right now. Press play first, then add it.'
        : e.status === 403 ? 'This device doesn’t let other apps add songs.' : e.message })
    })
  }, [say])

  // `byHand`: the song was lined up; the same one can also come later in the playlist.
  const remove = useCallback((t, byHand) => {
    picked.current = null // what you take out after choosing counts again
    const a = byHand && addedRef.current.find((x) => !x.gone && same(x, t))
    if (a) { addedRef.current = addedRef.current.map((x) => (x === a ? { ...a, gone: true } : x)); setAdded(addedRef.current) }
    else { removedRef.current = [...removedRef.current, { ...t, byHand }]; setRemoved(removedRef.current) }
  }, [])

  const lined = useMemo(() => added.filter((a) => !a.gone), [added])
  const waiting = useMemo(() => new Set(lined.map((a) => a.uri)), [lined])
  // Will this song be skipped? (For the name of the next song on the Next button.)
  const isOut = (t) => Boolean(t) && (added.some((a) => a.gone && same(a, t)) || (!waiting.has(t.uri) && removed.some((x) => same(x, t))))
  return { list: seen, failed, added: lined, waiting, add, remove, isOut, open, setOpen, note, say, clearNote: () => setNote(null) }
}
