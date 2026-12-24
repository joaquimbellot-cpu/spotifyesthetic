// The songs you lined up, and what plays after them. Spotify is only asked while
// the Up next list is on the screen, and then only when something changed: a
// new song, a song added, or the in-app player (which is free to ask) naming a
// different next song.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getQueue, songOrder } from './spotify/api.js'
import { arrange, same } from './upnext.js'
import { pickImage } from './util.js'

const FRESH = 6000 // Spotify's list can run a few seconds behind a song just added
let n = 0

export function useUpNext(p, shown) {
  const [added, setAdded] = useState([])
  const [data, setData] = useState(null) // { queue, order, track, context }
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
  useEffect(() => {
    if (!p.track) return
    const i = addedRef.current.findIndex((a) => same(a, p.track))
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
      setFailed(false)
      setData({ queue: r.queue, order, track: now, context })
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
    if (!data) return null
    let queue = data.queue
    // The song just changed and Spotify hasn't answered yet: move the list up.
    const at = same(data.track, p.track) ? -1 : queue.findIndex((t) => same(t, p.track))
    if (at >= 0) queue = queue.slice(at + 1)
    return arrange({
      queue, added, base: base.current.list, order: data.order, shuffle: p.shuffle, repeat: p.repeat, ended: p.local && !p.upcoming && !added.length,
    })
  }, [data, added, uri, p.shuffle, p.repeat, p.local, nextUri])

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
    if (!t?.uri || addedRef.current.some((a) => a.uri === t.uri)) return
    if (!pl.track || !pl.device) {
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

  const waiting = useMemo(() => new Set(added.map((a) => a.uri)), [added])
  return { list, failed, added, waiting, add, open, setOpen, note, clearNote: () => setNote(null) }
}
