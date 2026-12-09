import { useState } from 'react'
import { Clock } from './Clock.jsx'
import { Buttons, Line } from './Controls.jsx'
import { Queue } from './Queue.jsx'

export function Focus({ p, set, toAes, toVideo, queueProps }) {
  const browse = queueProps.openLib
  const [open, setOpen] = useState(false)
  const t = p.track
  return (
    <main id="foc" aria-label="Focus mode">
      <div className="fbox">
        {set.focusClock && <Clock small />}
        <div className="fbar">
          {t?.image ? <img src={t.image} alt="" /> : <i />}
          <div><b>{t?.name || 'Not playing'}</b><span>{t?.artists || 'Press L to pick music'}</span></div>
          <Buttons p={p} />
          <Line p={p} />
        </div>
        <div className="fnav">
          <span>
            <button onClick={browse}>Browse · L</button>
            <button onClick={() => setOpen((o) => !o)}>{open ? 'Hide list' : 'Up next'}</button>
          </span>
          <span>
            <button onClick={toVideo}>Video · V</button>
            <button onClick={toAes}>Aesthetic · F</button>
          </span>
        </div>
        {open && <Queue p={p} compact {...queueProps} />}
      </div>
    </main>
  )
}
