import { memo } from 'react'
import { pickImage } from '../util.js'

// The small + at the end of a song: lines it up without stopping the music.
export const AddButton = memo(function AddButton({ t, on, onAdd }) {
  return (
    <button className={`add${on ? ' on' : ''}`} onClick={() => onAdd(t)} aria-label={on ? `${t.name} is in Up next` : `Add ${t.name} to Up next`} title={on ? 'In Up next' : 'Add to Up next'} aria-disabled={on}>
      <span key={on ? 'y' : 'n'}>{on ? '✓' : '+'}</span>
    </button>
  )
})

const names = (t) => (t.artists || []).map((a) => a.name).join(', ')

function Row({ t, onClick, wait, onRemove }) {
  const inside = (
    <>
      <img src={pickImage(t.album?.images, 36)} alt="" loading="lazy" />
      <div><b>{t.name}</b><span>{names(t)}</span></div>
    </>
  )
  return (
    <div className="rowwrap">
      {onClick ? <button className="row" onClick={onClick}>{inside}</button> : <div className={`row still${wait ? ' wait' : ''}`}>{inside}</div>}
      <button className="add out" onClick={onRemove} aria-label={`Remove ${t.name} from Up next`} title="Remove from Up next">✕</button>
    </div>
  )
}

export function UpNext({ p, up, from }) {
  if (!p.track) return <div className="list"><p className="muted">Nothing is playing yet. Songs you line up with + show here.</p></div>
  const l = up.list
  if (!l) return <div className="list"><p className="muted">{up.failed ? "Can't reach Spotify. Trying again…" : 'Loading…'}</p></div>
  const mine = l.mine
  // Just added, and Spotify doesn't list it yet.
  const soon = l.missing
  const jump = p.context && !p.context.startsWith('spotify:artist') ? (t) => p.playContext(p.context, t.uri) : null
  const one = p.repeat === 'track'
  return (
    <div className="list upn">
      {one && <p className="muted">This song is on repeat. Press next to move on.</p>}
      {mine.length + soon.length > 0 && <h3>Lined up</h3>}
      {mine.map((t, i) => <Row key={`m${i}${t.uri}`} t={t} onRemove={() => up.remove(t, true)} onClick={i === 0 && !one ? p.next : null} />)}
      {soon.map((t) => <Row key={`s${t.id}`} t={t} onRemove={() => up.remove(t, true)} wait={!t.sent} />)}
      {l.rest.length > 0 && <h3>{from ? `From ${from}` : 'After that'}{p.shuffle ? ' · shuffled' : ''}</h3>}
      {l.rest.map((t, i) => <Row key={`r${i}${t.uri}`} t={t} onRemove={() => up.remove(t, false)} onClick={jump ? () => jump(t) : i === 0 && !mine.length ? p.next : null} />)}
      {l.end && <p className="muted fin">{p.repeat === 'context' ? 'Then it starts over.' : l.rest.length || mine.length ? `The ${p.context?.startsWith('spotify:album:') ? 'album' : 'list'} ends here.` : 'This is the last song.'}</p>}
    </div>
  )
}

export function UpNote({ note, quiet, close }) {
  if (!note || (quiet && !note.bad)) return null
  return (
    <div className={`upnote${note.bad ? ' bad' : ''}`} role="status" key={note.id}>
      {note.image && <img src={note.image} alt="" />}
      <span>{note.text}</span>
      {note.act && <button className="chip" onClick={note.run}>{note.act}</button>}
      {note.bad && <button className="x" onClick={close} aria-label="Dismiss">✕</button>}
    </div>
  )
}
