import { useEffect, useRef } from 'react'
import { Queue } from './Queue.jsx'
import { Buttons, ConnBadge, Line } from './Controls.jsx'
import { PRESETS } from '../focusTimer.js'
import { useTick } from '../util.js'

const mmss = (ms) => {
  const s = Math.ceil(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const LABEL = { focus: 'Focus', short: 'Short break', long: 'Long break' }

function Ring({ timer }) {
  const R = 140, C = 2 * Math.PI * R
  // Often enough that the ring moves at most 0.2 of a unit at a time: short breaks tick faster.
  useTick(timer.running ? Math.min(250, Math.round((timer.total * 0.2) / C)) : null)
  const left = timer.remaining()
  const frac = timer.total ? left / timer.total : 0
  // Only a jump (reset, skip, another length) glides. A glide on every tick never ends, and
  // the glowing ring is then painted again on every frame. The ring holds still while one
  // runs, as a new value would restart it.
  const off = C * (1 - frac), ring = useRef({ off, until: 0 }), now = Date.now()
  if (Math.abs(off - ring.current.off) > 2) ring.current = { off, until: now + 400 }
  else if (now >= ring.current.until) ring.current.off = off
  const glide = now < ring.current.until
  useEffect(() => {
    document.title = timer.running ? `${mmss(left)} · ${LABEL[timer.phase]}` : 'Aesthetic Player'
  })
  useEffect(() => () => { document.title = 'Aesthetic Player' }, [])
  return (
    <div className={`ring ${timer.phase}${timer.running ? ' run' : ''}`}>
      <svg viewBox="0 0 320 320" aria-hidden="true">
        <circle cx="160" cy="160" r={R} className="track" />
        <circle cx="160" cy="160" r={R} className={glide ? 'prog glide' : 'prog'} strokeDasharray={C} strokeDashoffset={ring.current.off} />
      </svg>
      <div className="rin">
        <span className="phase">{LABEL[timer.phase]}</span>
        <b className="time" aria-live="off">{mmss(left)}</b>
        <span className="dots" aria-label={`${timer.done % 4} of 4 focus sessions done`}>
          {[0, 1, 2, 3].map((k) => <i key={k} className={k < timer.done % 4 ? 'on' : ''} />)}
        </span>
      </div>
    </div>
  )
}

function Clock() {
  useTick(1000)
  const d = new Date()
  return <span className="fclock">{d.getHours() % 12 || 12}:{String(d.getMinutes()).padStart(2, '0')}</span>
}

// Focus mode: a calm room with one focus timer, your task, and a quiet music strip.
export function Focus({ p, set, setSet, timer, toAes, queueProps }) {
  const t = p.track
  const side = set.focusList !== false
  return (
    <main id="foc" className={side ? 'withlist' : ''} aria-label="Focus mode">
      <div className="ftop">
        {set.focusClock ? <Clock /> : <span />}
        <nav>
          <ConnBadge p={p} output={set.output} />
          <button onClick={() => setSet((s) => ({ ...s, focusList: !side }))} aria-pressed={side}>{side ? 'Hide playlist' : 'Show playlist'}</button>
          <button onClick={queueProps.openLib}>Browse · L</button>
          <button onClick={toAes}>Aesthetic · F</button>
        </nav>
      </div>

      {side && <Queue p={p} className="fqueue" {...queueProps} />}

      <section className="fcenter">
        <input className="task" id="focus-task" value={timer.task} onChange={(e) => timer.setTask(e.target.value)}
          placeholder="What are you working on?" maxLength={80} aria-label="What are you working on?" />
        <Ring timer={timer} />
        <div className="tctl">
          <button className="ghost" onClick={timer.reset} aria-label="Reset timer">Reset</button>
          <button className="main" onClick={timer.toggle}>{timer.running ? 'Pause' : timer.left < timer.total ? 'Resume' : 'Start'} · T</button>
          <button className="ghost" onClick={timer.skip} aria-label="Skip to next phase">Skip</button>
        </div>
        <div className="presets" role="group" aria-label="Timer length">
          {PRESETS.map((pr, i) => (
            <button key={pr.label} className={timer.preset === i ? 'on' : ''} aria-pressed={timer.preset === i} onClick={() => timer.setPreset(i)}>{pr.label}</button>
          ))}
          <button className={timer.pauseOnBreak ? 'on' : ''} aria-pressed={timer.pauseOnBreak} onClick={() => timer.setPauseOnBreak(!timer.pauseOnBreak)}
            title="Pause the music during breaks and start it again when focus starts">Quiet breaks</button>
        </div>
      </section>

      <div className="fnow">
        {t?.image ? <img src={t.small || t.image} alt="" /> : <i />}
        <div className="fmeta"><b>{t?.name || 'Nothing playing'}</b><span>{t?.artists || 'Press L to pick music'}</span></div>
        <Buttons p={p} />
        <Line p={p} />
      </div>
    </main>
  )
}
