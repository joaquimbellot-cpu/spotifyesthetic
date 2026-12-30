// Aesthetic mode's background: the album's colours come in from the edges of
// the screen and fade into the middle, softer there but never grey or black.
// It is worked out once per song, very small (W × H); the screen stretches it.
export const W = 64, H = 40
export const N = 12 // the cover is read as N × N dots

// Oklab: the same step looks equally big in every colour, so a yellow and a
// blue cover end up equally dark behind the words.
const lin = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
const gam = (x) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055)
export function toLab(r, g, b) {
  r = lin(r / 255); g = lin(g / 255); b = lin(b / 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
// The last colour worked out. They all go into this one array: a new one for each
// of the many thousands on a screen made the browser work twice as long.
const RGB = new Float64Array(3)
function toRgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  RGB[0] = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  RGB[1] = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  RGB[2] = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
}
// Whether a screen can show the colour.
const within = (v) => v >= -0.0005 && v <= 1.0005
function fits(L, a, b) {
  toRgb(L, a, b)
  return within(RGB[0]) && within(RGB[1]) && within(RGB[2])
}
// This hue as strong as asked, or as strong as a screen can show it.
function shade(L, C, h) {
  const x = Math.cos(h), y = Math.sin(h)
  if (!fits(L, C * x, C * y)) {
    let lo = 0, hi = C
    for (let k = 0; k < 9; k++) { const mid = (lo + hi) / 2; if (fits(L, mid * x, mid * y)) lo = mid; else hi = mid }
    toRgb(L, lo * x, lo * y)
  }
  return [gam(clamp(RGB[0])) * 255, gam(clamp(RGB[1])) * 255, gam(clamp(RGB[2])) * 255]
}

const DEG = Math.PI / 180
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
// Dark yellow and dark orange look like mud, so they lean to amber; yellowish
// greens lean to a real green.
const clean = (h) => {
  const d = (((h / DEG) % 360) + 360) % 360
  return (d < 42 || d > 140 ? d : d < 114 ? 42 + (d - 42) * 0.58 : 126 + (d - 114) * 0.54) * DEG
}
// From colour a to colour b around the colour circle: the short way, but blue and
// orange meet through purple, like a sunset, and not through green.
const way = (a, b) => {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a)), mid = (((a + d / 2) / DEG) % 360 + 360) % 360
  return Math.abs(d) > 130 * DEG && mid > 80 && mid < 200 ? d - Math.sign(d) * 360 * DEG : d
}
// The same hue at its brightest (up to `top` strong), for the glow around the edge of the screen.
function vivid(h, top) {
  let best, most = 0
  for (let L = 0.58; L < 0.86; L += 0.03) {
    let C = 0
    while (C < top && fits(L, (C + 0.01) * Math.cos(h), (C + 0.01) * Math.sin(h))) C += 0.01
    if (C > most + 0.005) { most = C; best = shade(L, C, h) }
  }
  return `rgb(${best.map(Math.round).join(',')})`
}

// The same hue as light as it takes to read thin letters on `rgb`, for the clock.
const bright = (rgb) => { const [r, g, b] = [...rgb].map((v) => lin(v / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05 }
function legible(h, C, rgb) {
  let L = 0.76, c = shade(L, C, h)
  while (L < 0.96 && bright(c) < bright(rgb) * READ) c = shade(L += 0.01, C, h)
  return `rgb(${c.map(Math.round).join(',')})`
}

// How far the colour of a dot counts: grey ones and JPEG noise don't.
const GREY = 0.014
// Less colour than this in a whole cover: it is a black and white one.
const HARDLY = 0.0012
// How strongly the main colour takes over in the middle of the screen.
const MIDDLE = 1.5
// How much brighter than the background the clock is, at least (as in WCAG contrast).
const READ = 5

// `dots`: N × N pixels of the cover (RGBA), or null when there is none.
// `tint`: a colour like #5b9bff for covers that have none of their own.
export function backdrop(dots, tint) {
  const cells = []
  let light = 0, colour = 0
  for (let i = 0; dots && i < N * N; i++) {
    const [L, a, b] = toLab(dots[i * 4], dots[i * 4 + 1], dots[i * 4 + 2]), C = Math.hypot(a, b)
    const w = Math.max(0, C - GREY) * smooth(0.06, 0.12, L) // (in near black, a colour nobody can see)
    cells.push({ x: ((i % N) + 0.5) / N, y: (Math.floor(i / N) + 0.5) / N, L, C, w, a: a / (C || 1), b: b / (C || 1) })
    light += L / (N * N); colour += w / (N * N)
  }
  const own = colour > HARDLY
  // The cover's main colours, up to three that are clearly different: around the
  // ones there is most of, not the average (red and green would make brown).
  const tones = []
  let strong = 0.1
  if (own) {
    let first = 0
    while (tones.length < 3) {
      let best = null
      for (let k = 0; k < 36; k++) {
        const cx = Math.cos(k * 10 * DEG), cy = Math.sin(k * 10 * DEG)
        let w = 0, a = 0, b = 0, c = 0
        for (const p of cells) if (!p.tone) { const n = Math.max(0, p.a * cx + p.b * cy - 0.8) * 5 * p.w; w += n; a += p.a * n; b += p.b * n; c += p.C * n }
        if (w > (best?.w || 0)) best = { w, h: Math.atan2(b, a), C: c / w }
      }
      if (!best || best.w < first * 0.12) break
      if (!tones.length) { first = best.w; strong = best.C }
      // Then the middle of all that is close to it, so a dot more or less doesn't matter.
      let near
      for (let k = 0; k < 4; k++) {
        const cx = Math.cos(best.h), cy = Math.sin(best.h)
        near = cells.filter((p) => !p.tone && p.w && p.a * cx + p.b * cy > 0.7)
        best.h = Math.atan2(near.reduce((s, p) => s + p.b * p.w, 0), near.reduce((s, p) => s + p.a * p.w, 0))
      }
      tones.push({ h: best.h })
      for (const p of near) p.tone = tones.length
    }
  } else {
    const [, a, b] = toLab(...[1, 3, 5].map((i) => parseInt(tint.slice(i, i + 2), 16)))
    const h = Math.hypot(a, b) > 0.03 ? Math.atan2(b, a) : 262 * DEG
    tones.push({ h })
    light = dots ? light : 0.3
  }
  for (const t of tones) {
    t.gold = Math.exp(-((((t.h / DEG + 360) % 360 - 92) / 24) ** 2)) // yellow needs more light to look like yellow
    t.show = clean(t.h)
    t.way = way(tones[0].show, t.show)
  }
  const rich = clamp(0.62 + strong * 2.6, 0.7, 1)

  const data = new Uint8ClampedArray(W * H * 4)
  // Every dot of the screen takes the colour that is nearest in the cover, so
  // its grey and black parts fill up with the colours next to them.
  const near = (n) => Float32Array.from({ length: n * N }, (_, i) => Math.exp(-((((i % N) + 0.5) / N - (Math.floor(i / N) + 0.5) / n) ** 2) / (2 * 0.17 ** 2)))
  const gx = near(W), gy = near(H), share = new Float64Array(4)
  // A dot's weight is its column's times its row's, so each column of the cover
  // is added up once for a whole row of the screen: all the weight, what each of
  // the main colours has of it, and the light.
  const col = new Float64Array(N * 5)
  for (let y = 0; y < H; y++) {
    col.fill(0)
    if (own) for (let i = 0; i < cells.length; i++) {
      const p = cells[i], g = gy[y * N + Math.floor(i / N)], o = (i % N) * 5
      if (p.tone) col[o + p.tone] += p.w * g
      col[o] += g; col[o + 4] += p.L * g
    }
    for (let x = 0; x < W; x++) {
      const u = ((x + 0.5) / W) * 2 - 1, v = ((y + 0.5) / H) * 2 - 1
      // (a little darker above and below, where the clock and the bar are)
      const edge = smooth(0.05, 1.15, (Math.abs(u) ** 2.4 + Math.abs(v * 0.84) ** 2.4) ** (1 / 2.4))
      let lum = 0, all = 0
      share.fill(0)
      if (own) for (let c = 0; c < N; c++) {
        const g = gx[x * N + c], o = c * 5
        for (let t = 1; t < 4; t++) share[t] += col[o + t] * g
        all += col[o] * g; lum += col[o + 4] * g
      }
      // The main colour has the middle to itself; the others come in from the edges.
      share[1] += colour * all * MIDDLE * (1 - edge) + 1e-9
      let sum = 0, h = 0, gold = 0, apart = 0
      tones.forEach((t, k) => { share[k + 1] **= 3; sum += share[k + 1] })
      tones.forEach((t, k) => { const q = share[k + 1] / sum; h += t.way * q; gold += t.gold * q })
      tones.forEach((t, k) => { apart += (t.way - h) ** 2 * share[k + 1] / sum })
      // Where two very different colours meet they are a bit softer, never grey.
      const soft = 1 - 0.66 * Math.min(1, Math.sqrt(apart) / (Math.PI / 2))
      h += tones[0].show + (u - v) * 5 * DEG
      const L = 0.23 + 0.03 * (1 - edge) ** 2 + 0.055 * gold + 0.04 * light + edge * 0.09 + (own ? clamp(lum / all - light, -0.3, 0.3) * 0.1 : 0)
      const rgb = shade(L, (0.052 + edge * 0.03) * (1 + 0.25 * gold) * rich * soft, h)
      const o = (y * W + x) * 4
      data[o] = rgb[0]; data[o + 1] = rgb[1]; data[o + 2] = rgb[2]; data[o + 3] = 255
    }
  }
  const top = (Math.floor(H * 0.12) * W + W / 2) * 4 // where the clock is
  const much = own ? clamp(strong * 1.3, 0.09, 0.2) : 0.16
  return { data, own, light, many: tones.length > 1, glow: vivid(tones[0].h, much), clock: legible(tones[0].h, much, data.slice(top, top + 3)) }
}
