// A focus (Pomodoro-style) timer that keeps running across modes and reloads.
import { useCallback, useEffect } from 'react'
import { useStored } from './util.js'

export const PRESETS = [
  { label: '25 / 5', focus: 25, short: 5, long: 15 },
  { label: '50 / 10', focus: 50, short: 10, long: 20 },
  { label: '90 / 15', focus: 90, short: 15, long: 30 },
]

const INIT = { preset: 0, phase: 'focus', running: false, endAt: 0, left: 25 * 60000, done: 0, task: '', pauseOnBreak: false }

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
  const [s, setS] = useStored('focus-timer', INIT)

  const remaining = useCallback(() => (s.running ? Math.max(0, s.endAt - Date.now()) : s.left), [s])

  // Move to the next phase when time runs out.
  useEffect(() => {
    if (!s.running) return
    const id = setInterval(() => {
      if (Date.now() < s.endAt) return
      chime()
      setS((o) => {
        const finishedFocus = o.phase === 'focus'
        const done = finishedFocus ? o.done + 1 : o.done
        const phase = finishedFocus ? (done % 4 === 0 ? 'long' : 'short') : 'focus'
        const len = lengthOf(o, phase)
        onPhase?.(phase, o)
        return { ...o, phase, done, running: true, endAt: Date.now() + len, left: len }
      })
    }, 500)
    return () => clearInterval(id)
  }, [s.running, s.endAt, setS, onPhase])

  const api = {
    ...s,
    total: lengthOf(s, s.phase),
    remaining,
    toggle: () => setS((o) => (o.running ? { ...o, running: false, left: Math.max(0, o.endAt - Date.now()) } : { ...o, running: true, endAt: Date.now() + o.left })),
    reset: () => setS((o) => ({ ...o, running: false, phase: 'focus', left: lengthOf(o, 'focus') })),
    skip: () => setS((o) => {
      const phase = o.phase === 'focus' ? ((o.done + 1) % 4 === 0 ? 'long' : 'short') : 'focus'
      const done = o.phase === 'focus' ? o.done + 1 : o.done
      const len = lengthOf(o, phase)
      return { ...o, phase, done, left: len, endAt: Date.now() + len }
    }),
    setPreset: (i) => setS((o) => { const n = { ...o, preset: i, phase: 'focus', running: false }; return { ...n, left: lengthOf(n, 'focus') } }),
    setTask: (task) => setS((o) => ({ ...o, task })),
    setPauseOnBreak: (v) => setS((o) => ({ ...o, pauseOnBreak: v })),
    newDay: () => setS((o) => ({ ...o, done: 0 })),
  }
  return api
}
