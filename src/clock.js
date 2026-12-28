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
const HOLD = 900 // no message for this long: the sound is stuck
const LOST = 4000 // not at the new place after this long: the jump didn't happen
const NEAR = 400

export function soundClock(clock = () => performance.now()) {
  let ahead = [] // the position minus the clock, for the last messages
  let last = 0 // when the last one came
  let first = false // whether there is only one since the sound (re)started
  let works = false // whether "progress" ever came
  let jump = null // { to, at, wait }: a new song or place, no sound heard from there yet
  let odd = 0 // messages since then that are from somewhere else

  // Could a message be from where the song jumped to? (Not one sent just before.)
  const fits = (pos, t) => t - jump.at > LOST || (pos > jump.to - NEAR && pos < jump.to + (t - jump.at) + NEAR)

  return {
    // The sound is at `pos` ms.
    heard(pos) {
      const t = clock()
      // Three from elsewhere: it was moved again meanwhile, so that is the place.
      if (jump && !fits(pos, t) && ++odd < 3) return
      // The first one can be from just before the sound got going: it only counts
      // until there is a second.
      const again = jump || t - last > HOLD
      if (again || first) ahead = []
      first = Boolean(again)
      works = true
      jump = null
      last = t
      ahead = [...ahead, pos - t].slice(-KEEP)
      // A message can be held up but never comes early, so the one furthest ahead
      // is the best. Three in a row behind it: the sound itself fell behind.
      const now = ahead.slice(-3)
      if (Math.max(...now) < Math.max(...ahead) - SLIP) ahead = now
    },
    // The song (this one or another) goes on from `to` ms. `wait`: it still has
    // to load, so stay there until it is heard.
    jump(to, wait = true) { ahead = []; odd = 0; jump = { to, at: clock(), wait } },
    // Where the sound is, or null when the messages can't tell. Without new
    // messages it stays where it is, however long the sound takes to come back.
    now() {
      if (jump) return works && jump.wait ? jump.to : null
      return ahead.length ? Math.max(...ahead) + Math.min(clock(), last + HOLD) : null
    },
  }
}
