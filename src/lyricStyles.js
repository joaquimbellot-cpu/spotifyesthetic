// The ways the lyrics-only screen can show a song, and the colours it uses.
// The drawing itself is in components/LyricStage.jsx and lyric-stage.css.
//
//   bg     the style's own background: cover (blurred album cover), deep (its
//          darkest shade), night (a sky full of stars), black
//   early  the whole line is on screen a moment before it is sung
//   rise   how long (ms) a word takes to be clearly there: it starts that much
//          sooner, so in every style it can be read at the same moment (`lead`)
//   max    longer lines are split so that no more words than this show at once
//   font   the style's own typeface
//   plain  has no highlight colour unless you pick one
//   full   always as large as the screen allows, so 100% is the largest size
//   tile   how much larger the words are in the little preview (%)
import { TOUCH } from './sung.js'

export const STYLES = [
  { id: 'edit', name: 'Edit', about: 'Big and small words mixed, like the lyric edits on Reels', bg: 'cover', max: 9, rise: 70, tile: 125, font: 'Manrope' },
  { id: 'poster', full: true, name: 'Poster', about: 'Tall capitals that fill the whole screen', bg: 'deep', max: 9, rise: 20, font: 'Anton' },
  { id: 'sing', name: 'Karaoke', about: 'The line fills with colour as it is sung', bg: 'cover', early: true, rise: 0, tile: 145, font: 'Manrope' },
  { id: 'wall', plain: true, name: 'Wall', about: 'The whole song scrolls by, click a line to jump to it', bg: 'cover', early: true, rise: 50, tile: 150, font: 'Manrope' },
  { id: 'chat', name: 'Messages', about: 'Every line is a text message, and now and then one gets a reaction', bg: 'black', early: true, rise: 80, tile: 210, font: 'Manrope' },
  { id: 'type', name: 'Typewriter', about: 'Typed letter by letter on a dark page', bg: 'black', early: true, rise: 60, tile: 190, font: '"Special Elite"' },
  { id: 'neon', name: 'Neon', about: 'Glass tubes that flicker on, with a soft glow all around the screen', bg: 'black', early: true, rise: 65, tile: 135, font: '"Tilt Neon"' },
  { id: 'stars', name: 'Constellation', about: 'Each line is drawn from star to star, in the dark with a few faint stars', bg: 'night', max: 7, rise: 200, tile: 155, font: '"Josefin Sans"' },
  { id: 'deep', name: 'Tunnel', about: 'Words come in and sink away, strong ones hit, and opposites answer each other', bg: 'deep', rise: 70, font: '"Big Shoulders Display"' },
].map((s) => ({ ...s, lead: TOUCH + s.rise }))
// The same for the looks of the lyrics in Aesthetic mode: one for each vibe
// (vibe.js), and the two without one.
export const RISE = { hype: 50, party: 80, chill: 160, sad: 190, love: 150, dark: 115, dreamy: 175, plain: 85, edit: 90 }
export const styleOf = (id) => STYLES.find((s) => s.id === id) || STYLES[0]

// "Match each song": the style that suits the song's vibe (src/vibe.js).
export const AUTO = { hype: 'poster', party: 'neon', chill: 'sing', sad: 'type', love: 'edit', dark: 'deep', dreamy: 'stars' }

export const FONTS = [
  { id: 'Manrope', name: 'Clean', w: 800 },
  { id: '"Inter Tight"', name: 'Tight', w: 800 },
  { id: 'Anton', name: 'Tall', w: 400 },
  { id: 'Unbounded', name: 'Wide', w: 700, wide: 1.1 },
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

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

export const hexToRgb = (colour) => { const n = parseInt(colour.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255] }

// How light a colour looks, 0 black … 1 white (the WCAG formula).
export function luminance(colour) {
  const [r, g, b] = hexToRgb(colour).map((x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 })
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
    cover: null, video: null, black: '#050507', night: '#020308',
    deep: grey ? '#101012' : hsl(a.h, clamp(a.s, 0.3, 0.7), 0.1),
    flat: grey ? '#dedad2' : bright(a.h, clamp(a.s + 0.1, 0.5, 0.88), 0.6),
  }
  let bg = set.lyBg === 'colour' ? 'colour' : set.lyBg || style.bg
  let colour = bg === 'colour' ? set.lyBgColour || own.flat : own[bg]
  const DIM = '#1b1c22' // the blurred cover and the video are kept about this dark
  // Words in a colour you picked must not vanish in a background you didn't pick:
  // it then becomes a dark or a bright one of the same cover.
  if ((set.lyText || set.lyKey) && (!set.lyBg || (bg === 'colour' && !set.lyBgColour))) {
    const ways = [colour || DIM, own.deep, own.flat, dimmed(a.h, clamp(a.s, 0, 0.6)), PAPER]
    const score = (c) => Math.min(set.lyText ? contrast(set.lyText, c) / 3 : 9, set.lyKey ? contrast(set.lyKey, c) / 2.4 : 9)
    const best = ways.find((c) => score(c) >= 1) || ways.reduce((x, c) => (score(c) > score(x) ? c : x))
    if (best !== ways[0]) { colour = best; bg = 'flat' }
  }
  const on = colour || DIM
  const light = luminance(on) > 0.2 // where black text starts to read better than white
  const text = set.lyText || (light ? INK : '#ffffff')
  const key = set.lyKey || (style.plain ? text : readable(b.h, clamp(b.s + 0.2, 0.7, 1), light ? 0.42 : 0.62, on, light ? 3.2 : 4.5))
  const alt = set.lyText || readable(a.h, clamp(a.s + 0.2, 0.7, 1), light ? 0.4 : 0.66, on, light ? 3.2 : 4.5)
  // The word that the highlighted one is the opposite of: in the other colour of the
  // cover, or across the colour wheel if that one looks too much like the highlight.
  const [hue, much] = rgbToHsl(...hexToRgb(key))
  const same = much > 0.15 && Math.abs(((((a.h - hue) % 360) + 540) % 360) - 180) < 55
  return {
    bg,
    colour,
    light,
    text,
    key,
    onKey: luminance(key) > 0.2 ? INK : '#ffffff', // words on top of the highlight
    alt,
    versus: set.lyText || !same ? alt : readable(hue + 180, 0.75, light ? 0.4 : 0.7, on, light ? 3.2 : 4.5),
    own: Boolean(set.lyText || set.lyKey), // you picked the colours: nothing else changes them
  }
}
