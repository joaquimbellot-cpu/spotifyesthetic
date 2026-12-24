// The ways the lyrics-only screen can show a song, and the colours it uses.
// The drawing itself is in components/LyricStage.jsx and lyric-stage.css.
//
//   bg     the style's own background: cover (blurred album cover), flat (one
//          colour from the cover), deep (its darkest shade), paper, night, black
//   early  the whole line is on screen a moment before it is sung
//   lead   words start this many ms before they're sung, so they're there on time
//   max    longer lines are split so that no more words than this show at once
//   font   the style's own typeface
//   plain  has no highlight colour unless you pick one
//   full   always as large as the screen allows, so 100% is the largest size
//   tile   how much larger the words are in the little preview (%)
export const STYLES = [
  { id: 'edit', name: 'Edit', about: 'Big and small words mixed, like the lyric edits on Reels', bg: 'cover', max: 9, lead: 80, tile: 125, font: 'Manrope' },
  { id: 'one', plain: true, name: 'One by one', about: 'One huge word at a time on a flat colour', bg: 'flat', lead: 50, font: '"Inter Tight"' },
  { id: 'poster', full: true, name: 'Poster', about: 'Tall capitals that fill the whole screen', bg: 'deep', max: 9, lead: 60, font: 'Anton' },
  { id: 'sing', name: 'Karaoke', about: 'The line fills with colour as it is sung', bg: 'cover', early: true, lead: 0, tile: 145, font: 'Manrope' },
  { id: 'wall', plain: true, name: 'Wall', about: 'The whole song scrolls by, click a line to jump to it', bg: 'cover', early: true, lead: 60, tile: 150, font: 'Manrope' },
  { id: 'chat', name: 'Messages', about: 'Every line is a text message', bg: 'black', early: true, lead: 60, tile: 210, font: 'Manrope' },
  { id: 'type', name: 'Typewriter', about: 'Typed letter by letter on a dark page', bg: 'black', early: true, lead: 40, tile: 190, font: '"Special Elite"' },
  { id: 'hand', plain: true, name: 'Notebook', about: 'Handwritten in a lined notebook', bg: 'paper', early: true, lead: 60, tile: 135, font: 'Caveat' },
  { id: 'cut', name: 'Cut-out', about: 'Words cut out of magazines and stuck on', bg: 'flat', max: 10, lead: 60, tile: 120, font: '"Alfa Slab One"' },
  { id: 'neon', name: 'Neon', about: 'Glass tubes that flicker on', bg: 'black', early: true, lead: 90, tile: 135, font: '"Tilt Neon"' },
  { id: 'stars', name: 'Constellation', about: 'Each line is drawn from star to star', bg: 'night', max: 7, lead: 120, font: '"Josefin Sans"' },
  { id: 'wheel', name: 'Wheel', about: 'A drum of words that turns to the one being sung', bg: 'black', lead: 110, font: 'Unbounded' },
  { id: 'deep', name: 'Tunnel', about: 'Words fly in and sink into the distance', bg: 'deep', lead: 110, font: '"Big Shoulders Display"' },
  { id: 'film', plain: true, name: 'Subtitles', about: 'Quiet movie subtitles between black bars', bg: 'cover', lead: 60, tile: 210, font: '"Inter Tight"' },
]
export const styleOf = (id) => STYLES.find((s) => s.id === id) || STYLES[0]

// "Match each song": the style that suits the song's vibe (src/vibe.js).
export const AUTO = { hype: 'poster', party: 'cut', chill: 'sing', sad: 'hand', love: 'edit', dark: 'type', dreamy: 'stars' }

export const FONTS = [
  { id: 'Manrope', name: 'Clean', w: 800 },
  { id: '"Inter Tight"', name: 'Tight', w: 800 },
  { id: 'Anton', name: 'Tall', w: 400 },
  { id: 'Unbounded', name: 'Wide', w: 700 },
  { id: 'Quicksand', name: 'Round', w: 600 },
  { id: '"Instrument Serif"', name: 'Elegant', w: 400, italic: true },
  { id: '"Playfair Display"', name: 'Classic', w: 600, italic: true },
  { id: '"Space Mono"', name: 'Code', w: 700 },
  { id: 'Caveat', name: 'Handwriting', w: 700 },
]

export const BACKGROUNDS = [
  { id: 'cover', name: 'Album cover' },
  { id: 'colour', name: 'Colour' },
  { id: 'black', name: 'Black' },
  { id: 'video', name: 'Music video' },
]

export const LYRIC_DEFAULTS = {
  lyStyle: 'edit', lySize: 100, lyFont: null, lyCase: null, lyText: null, lyKey: null,
  lyBg: null, lyBgColour: null, lyTitle: false, lyAwake: true,
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x))

export function hslToRgb(h, s, l) {
  const f = (n) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }
  return [f(0), f(8), f(4)].map((x) => Math.round(x * 255))
}
const hex = (rgb) => `#${rgb.map((x) => x.toString(16).padStart(2, '0')).join('')}`
const hsl = (h, s, l) => hex(hslToRgb(((h % 360) + 360) % 360, clamp(s, 0, 1), clamp(l, 0, 1)))

// How light a colour looks, 0 black … 1 white (the WCAG formula).
export function luminance(colour) {
  const n = parseInt(colour.slice(1), 16)
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

// A shade of this hue that can be read on `bg`: starts at `l` and moves away
// from the background until it stands out enough.
function readable(h, s, l, bg, need) {
  const step = luminance(bg) > 0.2 ? -0.04 : 0.04
  let c = hsl(h, s, l)
  for (; contrast(c, bg) < need && l > 0 && l < 1; l += step) c = hsl(h, s, l)
  return c
}

// One bright colour, light enough for black words to stand out on.
function bright(h, s, l) {
  let c = hsl(h, s, l)
  for (; luminance(c) < 0.32 && l < 0.95; l += 0.02) c = hsl(h, s, l)
  return c
}

// Halfway between black and white to the eye, so both can be read on it.
function dimmed(h, s) {
  let l = 0.2, c = hsl(h, s, l)
  for (; luminance(c) < 0.165 && l < 0.6; l += 0.01) c = hsl(h, s, l)
  return c
}

const INK = '#14120e'
const PAPER = '#f3ecdc'

// Everything the stage needs to draw: which background, and the colours. `art`
// is the album cover's colours (readArt in vibe.js); `set` your own choices,
// which always win.
export function lookFor(style, set, art) {
  const grey = art && !art.colors.length // a black and white cover
  const a = art?.colors?.[0] || (grey ? { h: 44, s: 0.8 } : { h: 214, s: 0.75 })
  const b = art?.colors?.[1] || { h: a.h + (grey ? 0 : 45), s: a.s }
  const own = {
    cover: null, video: null, black: '#050507', night: '#070a1a', paper: PAPER,
    deep: grey ? '#101012' : hsl(a.h, clamp(a.s, 0.3, 0.7), 0.1),
    flat: grey ? '#dedad2' : bright(a.h, clamp(a.s + 0.1, 0.5, 0.88), 0.6),
  }
  let bg = set.lyBg === 'colour' ? 'colour' : set.lyBg || style.bg
  let colour = bg === 'colour' ? set.lyBgColour || own.flat : own[bg]
  const DIM = '#1b1c22' // the blurred cover and the video are kept about this dark
  // Words in a colour you picked must not vanish in a background you didn't pick:
  // it then becomes a dark or a bright one of the same cover. (The cut-outs
  // bring their own paper.)
  if ((set.lyText || set.lyKey) && (!set.lyBg || (bg === 'colour' && !set.lyBgColour)) && style.id !== 'cut') {
    const ways = [colour || DIM, own.deep, own.flat, dimmed(a.h, clamp(a.s, 0, 0.6)), PAPER]
    const score = (c) => Math.min(set.lyText ? contrast(set.lyText, c) / 3 : 9, set.lyKey ? contrast(set.lyKey, c) / 2.4 : 9)
    const best = ways.find((c) => score(c) >= 1) || ways.reduce((x, c) => (score(c) > score(x) ? c : x))
    if (best !== ways[0]) { colour = best; if (bg !== 'paper') bg = 'flat' }
  }
  const on = colour || DIM
  const light = luminance(on) > 0.2 // where black text starts to read better than white
  // (Before and between the lines, the cut-outs style writes on the background too.)
  const text = (style.id === 'cut' && set.lyText && contrast(set.lyText, on) < 3 ? null : set.lyText) || (light ? INK : style.id === 'film' ? '#ffe45c' : '#ffffff')
  const key = set.lyKey || (style.plain ? text : readable(b.h, clamp(b.s + 0.2, 0.7, 1), light ? 0.42 : 0.62, on, light ? 3.2 : 4.5))
  return {
    bg,
    colour,
    light,
    text,
    key,
    onKey: luminance(key) > 0.2 ? INK : '#ffffff', // words on top of the highlight
    alt: set.lyText || readable(a.h, clamp(a.s + 0.2, 0.7, 1), light ? 0.4 : 0.66, on, light ? 3.2 : 4.5),
    // Only your own choices, for the style that comes with its own paper and ink.
    ink: set.lyText,
    pap: set.lyText && (luminance(set.lyText) > 0.25 ? INK : '#f6f2e8'),
    hl: set.lyKey,
  }
}
