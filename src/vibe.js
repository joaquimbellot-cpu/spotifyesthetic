// Works out a song's "vibe" so the lyrics can look like the song feels.
//
// Spotify no longer gives new apps a song's mood or tempo (the audio-features
// endpoint answers 403 for apps made after Nov 2024), so this guesses from
// what the app can still see:
//   - the lyrics: how fast the words come (a stand-in for tempo/energy) and
//     which words are used (sad, loving, party, dark…), in English and Spanish
//   - the album art: how bright, colourful and warm it is, plus its colours
//   - the artist's genres, when Spotify still returns them (it often doesn't)
//   - a few words in the song title
// Everything here runs once per song, never per frame.
import { api } from './spotify/api.js'

export const VIBES = {
  hype: { label: 'Hype', icon: '⚡' },
  party: { label: 'Party', icon: '✦' },
  chill: { label: 'Chill', icon: '☁' },
  sad: { label: 'Sad', icon: '☂' },
  love: { label: 'Love', icon: '♥' },
  dark: { label: 'Dark', icon: '✕' },
  dreamy: { label: 'Dreamy', icon: '✧' },
}

const words = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z']+/g) || []
const set = (s) => new Set(s.split(/\s+/))

// Small word lists. A hit counts once per occurrence; scores are per 100 words.
const LEX = {
  sad: set(`cry crying cried tears tear alone lonely sad sorrow pain hurt hurts hurting broken break lost lose losing
    goodbye miss missing empty cold grave gone regret sorry apart ghost ghosts rain fade fading numb wound scars scar
    bleed bleeding drown drowning suffer heartbreak heartache memories memory forget forgotten wish wasted tired
    llorar llorando llanto lagrimas triste tristeza solo sola soledad dolor duele herida olvidar adios perdi extrano
    vacio frio`),
  love: set(`love loved lover loving baby babe darling kiss kisses kissing heart hearts hold honey sweet sweetheart
    beautiful forever together touch arms tonight eyes dear mine yours adore angel romance
    amor amo quiero besame beso besos corazon carino mi vida bonita hermosa mia tuya juntos`),
  party: set(`dance dancing dancer party club shake bounce dancefloor drink drinks shots celebrate fun
    jump alive wild crazy fiesta bailar baila bailando perreo rumba gozar disco
    summer happy smile shine shining sunshine groove funky`),
  hype: set(`money cash racks gang bands drip ice whip ballin boss flex lit fuego savage
    goat winning grind hustle hustlin rich trap hood squad shooters opps
    ayy woo skrrt bitch bitches nigga niggas fuck fuckin motherfucker shit`),
  dark: set(`blood bloody kill killing killed dead death die dying demon demons devil hell knife gun guns war
    sin sins grave darkness dark evil hate rage scream burn burning poison bones skull murder violence
    venom monster beast sangre muerte muerto diablo infierno matar odio`),
  dreamy: set(`dream dreams dreaming dreamer stars star sky skies moon moonlight float floating fly flying clouds cloud
    heaven ocean sea waves wave glow glowing light lights space universe galaxy sleep slowly drift drifting
    haze hazy velvet silver golden soft sueno suenos estrellas cielo luna`),
}

const GENRE = [
  [/\b(trap|drill|rap|hip hop|grime|phonk|crunk|hardstyle|dubstep|drum and bass|dnb|brostep)\b/, { energy: 0.35, valence: -0.05, hype: 2 }],
  [/\b(metal|metalcore|deathcore|hardcore|punk|industrial|nu metal|horrorcore|black metal|doom)\b/, { energy: 0.4, valence: -0.35, dark: 3 }],
  [/\b(edm|house|techno|dance|electro|eurodance|disco|reggaeton|dancehall|latin|funk|k-pop|j-pop|dance pop|electropop|synthpop|latin pop|urbano latino)\b|(^| \| )pop($| \| )/, { energy: 0.2, valence: 0.25, party: 1.5 }],
  [/\b(ambient|lo-?fi|chillhop|chill|acoustic|folk|singer-songwriter|bossa nova|jazz|neo soul|new age|sleep|piano|classical)\b/, { energy: -0.35, valence: 0.05, chill: 2 }],
  [/\b(sad|emo|blues|slowcore|ballad|bolero)\b/, { energy: -0.15, valence: -0.35, sad: 2 }],
  [/\b(r&b|soul|romantic|bachata|quiet storm)\b/, { energy: -0.1, valence: 0.15, love: 1.5 }],
  [/\b(dream pop|shoegaze|ethereal|chillwave|synthwave|vaporwave|bedroom pop|indie pop|art pop)\b/, { energy: -0.1, valence: 0.05, dreamy: 2 }],
  [/\b(gothic|darkwave|witch house|dark)\b/, { energy: 0, valence: -0.3, dark: 2 }],
]

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))

// How fast the words come, in words per second (median over sung lines).
function wordRate(lines) {
  const rates = []
  for (let i = 0; i < lines.length - 1; i++) {
    const n = words(lines[i].text).length
    const dur = lines[i + 1].time - lines[i].time
    if (n && dur > 500 && dur < 9000) rates.push(n / (dur / 1000))
  }
  if (rates.length < 4) return null
  rates.sort((a, b) => a - b)
  return rates[Math.floor(rates.length / 2)]
}

export function lyricSignals(ly) {
  const text = ly?.lines?.length ? ly.lines.map((l) => l.text).join('\n') : ly?.plain || ''
  const w = words(text)
  const out = { n: w.length, wps: ly?.lines?.length ? wordRate(ly.lines) : null, lex: {} }
  for (const k of Object.keys(LEX)) out.lex[k] = 0
  for (let i = 0; i < w.length; i++) {
    for (const k in LEX) if (LEX[k].has(w[i])) out.lex[k]++
  }
  // Per 100 words, so long and short songs compare fairly.
  const per = w.length ? 100 / w.length : 0
  for (const k in out.lex) out.lex[k] *= per
  // Shouting: "!" and ALL-CAPS words.
  out.shout = w.length ? ((text.match(/!/g) || []).length + (text.match(/\b[A-Z]{3,}\b/g) || []).length) * per : 0
  // Choruses: how much of the song repeats.
  const ls = (ly?.lines || []).map((l) => l.text.trim().toLowerCase()).filter(Boolean)
  out.repeat = ls.length ? 1 - new Set(ls).size / ls.length : 0
  return out
}

// Album art: average brightness and colourfulness, how warm it is, and its
// main colours (most vivid first). Reads a 24×24 copy of the cover.
export function readArt(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null)
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const cv = document.createElement('canvas')
        cv.width = cv.height = 24
        const cx = cv.getContext('2d', { willReadFrequently: true })
        cx.drawImage(img, 0, 0, 24, 24)
        resolve(artStats(cx.getImageData(0, 0, 24, 24).data))
      } catch { resolve(null) }
    }
    img.onerror = () => resolve(null)
    img.src = url
  })
}

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

export function artStats(d) {
  let lum = 0, sat = 0, warm = 0, wsum = 0, n = 0
  const buckets = Array.from({ length: 12 }, () => ({ w: 0, h: 0, s: 0, l: 0 }))
  for (let i = 0; i < d.length; i += 4) {
    const [h, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2])
    lum += l; n++
    const vivid = s * (1 - Math.abs(l - 0.5) * 2) // colourful and not near black/white
    sat += vivid
    if (vivid > 0.12) {
      wsum += vivid
      if (h < 70 || h >= 290) warm += vivid
      const b = buckets[Math.floor(h / 30) % 12]
      b.w += vivid; b.h += h * vivid; b.s += s * vivid; b.l += l * vivid
    }
  }
  const colors = buckets.filter((b) => b.w > 0.6).sort((a, b) => b.w - a.w).slice(0, 3)
    .map((b) => ({ h: b.h / b.w, s: b.s / b.w, l: b.l / b.w, w: b.w }))
  return { lum: lum / n, sat: sat / n, warm: wsum ? warm / wsum : 0.5, colors }
}

// Artist genres. Spotify marks them deprecated and often sends none, so when
// it does, MusicBrainz (a free open music database) tags fill in. Remembered
// per artist so each one is only looked up once.
const GKEY = 'artist-genres'
const readG = () => { try { return JSON.parse(localStorage.getItem(GKEY) || '{}') } catch { return {} } }
const genreMem = new Map()

async function spotifyGenres(id) {
  try {
    const a = await api(`/artists/${id}`)
    return Array.isArray(a?.genres) ? a.genres : []
  } catch { return [] }
}

async function musicbrainzGenres(name) {
  try {
    const q = new URLSearchParams({ query: `artist:"${name.replace(/"/g, '')}"`, fmt: 'json', limit: '1' })
    const res = await fetch(`https://musicbrainz.org/ws/2/artist/?${q}`, { headers: { Accept: 'application/json' } })
    if (!res.ok) return []
    const a = (await res.json())?.artists?.[0]
    if (!a || a.score < 90 || a.name.toLowerCase() !== name.toLowerCase()) return []
    return (a.tags || []).filter((t) => t.count > 0).sort((x, y) => y.count - x.count).slice(0, 8).map((t) => t.name)
  } catch { return [] }
}

export async function getGenres(track) {
  const id = track?.artistIds?.[0]
  const key = id || track?.artist
  if (!key) return []
  if (genreMem.has(key)) return genreMem.get(key)
  const stored = readG()[key]
  if (stored) { genreMem.set(key, stored); return stored }
  const job = (async () => {
    let g = id ? await spotifyGenres(id) : []
    if (!g.length && track.artist) g = await musicbrainzGenres(track.artist)
    // Only remember real answers, so an offline moment is retried next time.
    if (g.length) try {
      const all = readG()
      all[key] = g
      const keys = Object.keys(all)
      for (const k of keys.slice(0, Math.max(0, keys.length - 400))) delete all[k]
      localStorage.setItem(GKEY, JSON.stringify(all))
    } catch { /* ignore */ }
    return g
  })()
  genreMem.set(key, job)
  return job
}

// Turns the signals into energy (0 calm … 1 intense), valence (0 sad … 1 happy)
// and a vibe name. Returns the scores too so the choice can be explained.
export function scoreVibe({ lyr, art, genres = [], title = '' }) {
  let energy = 0.45, valence = 0.5
  const bonus = { hype: 0, party: 0, chill: 0, sad: 0, love: 0, dark: 0, dreamy: 0 }
  const why = []

  if (lyr?.wps != null) {
    // ~1.2 words/s is a slow ballad, ~3.5+ is rap.
    energy += (clamp((lyr.wps - 1.2) / 2.4) - 0.4) * 0.7
    why.push(`${lyr.wps.toFixed(1)} words/s`)
    // Rap-speed verses are the clearest sign of a hype track.
    if (lyr.wps > 2.8) bonus.hype += 1.5 + (lyr.wps - 2.8) * 2
    if (lyr.wps < 1.5) bonus.chill += 0.5
  }
  if (lyr?.n > 20) {
    const L = lyr.lex
    valence += clamp((L.love + L.party * 1.2 - L.sad * 1.4 - L.dark * 1.2) / 6, -0.4, 0.4)
    energy += clamp((L.party + L.hype * 1.3 + L.dark * 0.8 + lyr.shout * 0.5 - L.sad * 0.5 - L.dreamy * 0.5) / 10, -0.25, 0.3)
    // Sad and loving words weigh less in a fast song (a sad word in a rap
    // verse doesn't make it a ballad).
    const fast = clamp(((lyr.wps ?? 1.8) - 1.6) / 1.6)
    const damp = { sad: 1 - fast * 0.7, love: 1 - fast * 0.4 }
    for (const k in L) bonus[k] += Math.min(3, L[k] * 0.9) * (damp[k] ?? 1)
    if (lyr.repeat > 0.45) bonus.party += 0.6
    const top = Object.entries(L).sort((a, b) => b[1] - a[1])[0]
    if (top && top[1] > 0.8) why.push(`${top[0]} words`)
  } else if (lyr) {
    // No lyrics: probably instrumental; lean calm unless the rest says otherwise.
    energy -= 0.1
    bonus.chill += 0.6; bonus.dreamy += 0.4
  }

  if (art) {
    valence += (art.lum - 0.4) * 0.5 + (art.warm - 0.5) * 0.25
    energy += (art.sat - 0.18) * 0.6
    if (art.lum < 0.17) { bonus.dark += 1; bonus.sad += 0.3 }
    if (art.lum > 0.55 && art.sat < 0.22) bonus.dreamy += 0.8
    if (art.sat > 0.35 && art.lum > 0.35) bonus.party += 0.6
    if (art.warm > 0.7 && art.colors[0]?.h > 300) bonus.love += 0.5
  }

  const gtext = genres.join(' | ').toLowerCase()
  if (gtext) {
    why.push(genres.slice(0, 2).join(', '))
    for (const [re, fx] of GENRE) {
      if (!re.test(gtext)) continue
      energy += fx.energy * 0.6; valence += fx.valence * 0.6
      for (const k in fx) if (k in bonus) bonus[k] += fx[k]
    }
  }

  const tw = words(title)
  for (const k of ['sad', 'love', 'party', 'dark', 'dreamy']) if (tw.some((x) => LEX[k].has(x))) bonus[k] += 0.8

  energy = clamp(energy); valence = clamp(valence)

  // Base pick from the energy/mood quadrant, then let strong word themes win.
  const base = {
    hype: energy * 2.2 + (1 - valence) * 0.8,
    party: energy * 1.8 + valence * 1.4,
    chill: (1 - energy) * 1.8 + valence * 0.8,
    sad: (1 - energy) * 1.4 + (1 - valence) * 1.8,
    love: (1 - Math.abs(energy - 0.4)) * 1.0 + valence * 0.9,
    dark: energy * 1.0 + (1 - valence) * 1.6,
    dreamy: (1 - Math.abs(energy - 0.3)) * 1.1 + 0.4,
  }
  const scores = {}
  for (const k in base) scores[k] = base[k] + bonus[k]
  // Dark needs real evidence (words, genre or a near-black cover), not just "sad but fast".
  if (bonus.dark < 1) scores.dark -= 1
  if (bonus.love < 0.8) scores.love -= 1
  if (bonus.dreamy < 0.6) scores.dreamy -= 0.6
  const vibe = Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0]
  return { vibe, energy, valence, scores, why }
}

// Lyrics colours for a vibe, built from the album's own colours.
const hsl = (h, s, l) => `hsl(${Math.round(((h % 360) + 360) % 360)} ${Math.round(clamp(s) * 100)}% ${Math.round(clamp(l) * 100)}%)`
const mixHue = (a, b, t) => { const d = ((b - a + 540) % 360) - 180; return a + d * t }

export function vibeColors(vibe, art) {
  const c = art?.colors || []
  const a = c[0] || { h: 215, s: 0.7, l: 0.55 }
  const b = c[1] || { h: a.h + 40, s: a.s, l: a.l }
  switch (vibe) {
    case 'hype': return { main: hsl(a.h, 0.95, 0.62), key: hsl(b.h + (c[1] ? 0 : 150), 1, 0.6), glow: hsl(a.h, 1, 0.5), dim: hsl(a.h, 0.4, 0.8) }
    case 'party': return { main: hsl(a.h, 0.9, 0.72), key: hsl(b.h + (c[1] ? 0 : 60), 0.95, 0.65), glow: hsl(b.h, 1, 0.6), dim: hsl(a.h, 0.5, 0.85) }
    case 'chill': return { main: hsl(a.h, 0.45, 0.82), key: hsl(mixHue(b.h, 170, 0.3), 0.55, 0.75), glow: hsl(a.h, 0.5, 0.6), dim: hsl(a.h, 0.25, 0.8) }
    case 'sad': { const h = mixHue(a.h, 220, 0.6); return { main: hsl(h, 0.28, 0.8), key: hsl(h, 0.45, 0.68), glow: hsl(h, 0.4, 0.45), dim: hsl(h, 0.15, 0.7) } }
    case 'love': { const h = mixHue(a.h, 345, 0.55); return { main: hsl(h, 0.75, 0.82), key: hsl(h, 0.9, 0.66), glow: hsl(h, 0.9, 0.55), dim: hsl(h, 0.35, 0.85) } }
    case 'dark': { const h = a.s > 0.3 && (a.h < 30 || a.h > 330) ? a.h : 355; return { main: '#eceae6', key: hsl(h, 0.85, 0.5), glow: hsl(h, 0.9, 0.35), dim: '#8d8a86' } }
    case 'dreamy': { const h = mixHue(a.h, 270, 0.35); return { main: hsl(h, 0.6, 0.88), key: hsl(h + 50, 0.7, 0.8), glow: hsl(h, 0.8, 0.7), dim: hsl(h, 0.3, 0.85) } }
    default: return null
  }
}

// Words appear one after another; how long each vibe spreads a line over (ms per word, max).
export const STAGGER = {
  hype: [35, 320], party: [70, 520], chill: [110, 900], sad: [150, 1300],
  love: [110, 1000], dark: [30, 260], dreamy: [150, 1300],
}

// With real word timing, each word's animation starts this many ms before the
// word is sung, so that it is clearly there (not still fading in) on time.
export const LEAD = { hype: 60, party: 90, chill: 140, sad: 200, love: 130, dark: 80, dreamy: 180 }

// Your own pick for a song wins over the guess. Kept in localStorage.
const PICKS = 'vibe-picks'
export function getPick(uri) {
  try { return JSON.parse(localStorage.getItem(PICKS) || '{}')[uri] || null } catch { return null }
}
export function setPick(uri, vibe) {
  try {
    const all = JSON.parse(localStorage.getItem(PICKS) || '{}')
    delete all[uri]
    if (vibe) all[uri] = vibe
    const keys = Object.keys(all)
    for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete all[k]
    localStorage.setItem(PICKS, JSON.stringify(all))
  } catch { /* ignore */ }
}
