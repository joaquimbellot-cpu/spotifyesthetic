// A focus (Pomodoro-style) timer that keeps running across modes and reloads.
import { useCallback, useEffect, useRef } from 'react'
import { useStored } from './util.js'

export const PRESETS = [
  { label: '25 / 5', focus: 25, short: 5, long: 15 },
  { label: '50 / 10', focus: 50, short: 10, long: 20 },
  { label: '90 / 15', focus: 90, short: 15, long: 30 },
]

const INIT = { preset: 0, phase: 'focus', running: false, endAt: 0, left: 25 * 60000, done: 0, task: '', pauseOnBreak: false }

// Where the countdown is: these are saved as one.
const CLOCK = ['preset', 'phase', 'running', 'endAt', 'left']

// Longer than a hidden tab's timers can be held back (a minute): a phase this far
// past its end ran out while the computer slept or the app was closed.
const MISSED = 2 * 60000

const lengthOf = (s, phase) => {
  const pr = PRESETS[s.preset] || PRESETS[0]
  return (phase === 'focus' ? pr.focus : phase === 'long' ? pr.long : pr.short) * 60000
}

// Gentle two-note chime made in the browser, no sound file needed.
function chime() {
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)()
    ;[660, 880].forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain()
      o.type = 'sine'; o.frequency.value = f
      const t = ac.currentTime + i * 0.22
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 1.2)
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 1.3)
    })
    setTimeout(() => ac.close(), 2000)
  } catch { /* no audio */ }
}

export function useFocusTimer(onPhase) {
  const [s, setS] = useStored('focus-timer', INIT, undefined, CLOCK)

  const remaining = useCallback(() => (s.running ? Math.max(0, s.endAt - Date.now()) : s.left), [s])

  const now = useRef(s)
  now.current = s
  const told = useRef(onPhase)
  told.current = onPhase
  const opened = useRef(Date.now())
  const stopped = (o) => ({ ...o, running: false, phase: 'focus', left: lengthOf(o, 'focus') })

  // On to the next phase. Whether to pause the music is decided here, once, and
  // not inside setS, which React may run more than once or while drawing.
  const advance = useCallback((running, tell = running) => {
    const o = now.current
    const done = o.phase === 'focus' ? o.done + 1 : o.done
    const phase = o.phase === 'focus' ? (done % 4 === 0 ? 'long' : 'short') : 'focus'
    const len = lengthOf(o, phase)
    now.current = { ...o, phase, done, running, endAt: Date.now() + len, left: len }
    setS(now.current)
    if (tell) told.current?.(phase, o)
  }, [setS])

  // Move to the next phase when time runs out.
  useEffect(() => {
    if (!s.running) return
    const id = setInterval(() => {
      const { endAt } = now.current
      const late = Date.now() - endAt
      if (late < 0) return
      // Nobody sat through that one: no chime, nothing counted, the music left alone.
      if (late > MISSED) return setS(stopped)
      chime()
      // A phase that ended before the app was opened doesn't touch the music either.
      advance(true, endAt >= opened.current)
    }, 500)
    return () => clearInterval(id)
  }, [s.running, s.endAt, advance])

  const api = {
    ...s,
    total: lengthOf(s, s.phase),
    remaining,
    toggle: () => setS((o) => (o.running ? { ...o, running: false, left: Math.max(0, o.endAt - Date.now()) } : { ...o, running: true, endAt: Date.now() + o.left })),
    reset: () => setS(stopped),
    skip: () => advance(now.current.running),
    setPreset: (i) => setS((o) => { const n = { ...o, preset: i, phase: 'focus', running: false }; return { ...n, left: lengthOf(n, 'focus') } }),
    setTask: (task) => setS((o) => ({ ...o, task })),
    setPauseOnBreak: (v) => setS((o) => ({ ...o, pauseOnBreak: v })),
    newDay: () => setS((o) => ({ ...o, done: 0 })),
  }
  return api
}
