// Where the sound really is, for lyrics that have to be on time.
//
// Spotify's in-app player reports its position in two ways:
//  - its state (player_state_changed, getCurrentState) holds the position of the
//    last quarter of a second or so, dated as if it were new, and counts on from
//    there. So it runs up to 0.25 s behind the music, by another amount after
//    every report, and runs ahead of it while the sound is loading or stuck;
//  - "progress", about four times a second and only while there is sound, is the
//    position of the sound itself. Spotify doesn't document it, so everything
//    still works (as well as the state allows) if it never comes.
const KEEP = 8 // messages to look at: two seconds
const SLIP = 80 // three in a row this far behind: not just messages that were held up
const HOLD = 450 // no message for this long: the sound is stuck
const FELL = 300 // this far behind after that: it really was, and not just the message
const LOST = 4000 // not at the new place after this long: the jump didn't happen
const NEAR = 400
const SILENT = 1000 // playing for this long without a message: this player sends none

export function soundClock(clock = () => performance.now()) {
  let ahead = [] // the position minus the clock, for the last messages
  let last = -Infinity // when the last one came
  let from = 0 // the position it had
  let first = false // whether there is only one since the sound (re)started
  let still = false // the sound stands still
  let works = null // whether "progress" ever comes (null: not known yet)
  let jump = null // { to, at, wait, on, old }: a new song or place, no sound heard from there yet
  let odd = 0 // messages since then that are from somewhere else

  // Could a message be from where the song jumped to? (Not one sent just before.)
  const fits = (pos, t) => t - jump.at > LOST || (pos > jump.to - NEAR && pos < jump.to + (t - jump.at) + NEAR)

  return {
    // The sound is at `pos` ms.
    heard(pos) {
      const t = clock()
      if (jump && !fits(pos, t)) {
        // The end of the song before this one.
        if (jump.old !== null && Math.abs(pos - t - jump.old) < NEAR) return
        // Three from elsewhere: it was moved again meanwhile, so that is the place.
        if (++odd < 3) return
      }
      const best = ahead.length ? Math.max(...ahead) : Infinity
      // It never goes back by itself, so then it was moved, or the song started again.
      const back = pos < from - 20
      still = !jump && !back && pos < from + 5 && t - last > 100
      // The first one can be from just before the sound got going: it only counts
      // until there is a second.
      const again = jump || back || still || (t - last > HOLD && best - (pos - t) > FELL)
      if (again || first) ahead = []
      first = Boolean(again)
      works = true
      jump = null
      last = t
      from = pos
      ahead = [...ahead, pos - t].slice(-KEEP)
      // A message can be held up but never comes early, so the one furthest ahead
      // is the best. Three in a row behind it: the sound itself fell behind.
      const now = ahead.slice(-3)
      if (Math.max(...now) < Math.max(...ahead) - SLIP) ahead = now
    },
    // The song goes on from `to` ms. `wait`: it still has to load, so stay there
    // until it is heard. `other`: it is another song than before.
    jump(to, wait = true, other = false) {
      const old = other && ahead.length ? Math.max(...ahead) : other && jump ? jump.old : null
      ahead = []; odd = 0; still = false
      jump = { to, at: clock(), wait, on: null, old }
    },
    // The player says it is done loading, so the sound should be there any moment.
    loaded() { if (jump) jump.on ??= clock() },
    // Where the sound is, or null when the messages can't tell. Without new
    // messages it stays where it is, however long the sound takes to come back.
    now() {
      const t = clock()
      if (jump) {
        if (works === null && jump.on !== null && t - jump.on > SILENT) works = false
        return jump.wait && works !== false ? jump.to : null
      }
      return ahead.length ? Math.max(...ahead) + (still ? last : Math.min(t, last + HOLD)) : null
    },
    // Whether there is sound right now.
    alive: () => clock() - last < 1000,
  }
}

// The same for music on another device, such as the Spotify app: Spotify's Web API
// is asked every few seconds and says where it was. An answer was right somewhere
// between asking and getting it, so quick ones are the best. Now and then one is a
// second old, or from just before you moved the song.
const SURE = 60 // ms: closer than this makes no difference
const ALIKE = 150 // answers that agree with each other
const SETTLE = 3000 // how long Spotify may take to go along with a seek

export function pollClock() {
  let cur = null // { key, off, err, stamp }: the position minus the clock, and how sure that is
  let low = [] // answers in a row that say it is further back
  let own = null // { to, at, key }: where you moved it yourself, in which song
  let song = null // what the last answer was about
  let sent = 0 // when you last pressed something
  let vague = false // the stamp changes with every answer, so it says nothing
  let was = null // the position in the answer before

  return {
    // Something was pressed here: what was asked before that is out of date.
    pressed(t) { sent = t; low = []; if (cur) cur = { ...cur, err: Infinity } },
    // You moved it to `to` ms.
    jump(to, t) { sent = t; low = []; own = { to, at: t, key: song }; if (cur) cur = { ...cur, off: to - t, err: Infinity } },
    // An answer: what plays (`key` changes with the song), the position, when it was
    // asked and came, and when Spotify says something last changed (`stamp`).
    // Gives { position, at, unsure }: where it is, and whether to ask again soon.
    // null: don't use this answer at all.
    heard({ key, playing, pos, asked, came, stamp }) {
      if (asked < sent) return null
      const at = (asked + came) / 2, err = (came - asked) / 2, off = pos - at
      if (own && (came - own.at > SETTLE || (own.key !== null && own.key !== key))) own = null
      song = key
      if (own) {
        // It may have been paused for a part of the time since.
        const went = at - own.at
        if (pos < own.to - 1200 || pos > own.to + went + 1200) return { position: own.to + (playing ? went : 0), at, unsure: true }
      }
      const stuck = pos === was // it says it plays but doesn't get anywhere
      was = pos
      if (!playing) { cur = null; low = []; return { position: pos, at, unsure: false } }
      const take = () => { cur = { key, off, err, stamp }; low = [] }
      const d = cur ? off - cur.off : 0, near = cur ? cur.err + err + SURE : 0, changed = stamp && cur?.stamp && stamp > cur.stamp
      let unsure = false
      if (!cur || cur.key !== key) { take(); unsure = true } // the first answer about a song is the least sure
      else if (d > near) take() // it can't be early, so the one before was old
      else if (d < -near) {
        // Either an old answer, or it was moved back. Three that agree: moved.
        low = [...low.filter((x) => Math.abs(x - off) < ALIKE), off]
        if ((changed && !vague) || low.length > 2 || stuck) take()
        else unsure = true
      } else {
        low = []
        if (err < cur.err || (changed && !vague)) take()
        else cur.stamp = stamp
        vague = Boolean(changed)
      }
      return { position: at + cur.off, at, unsure }
    },
  }
}
