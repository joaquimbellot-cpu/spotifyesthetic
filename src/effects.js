import { plain } from './strong.js'

// Messages: what happens to a message when a certain word is sung.
//
//   icon    the little reaction that sits on the message
//   bits    what drifts around, and `move` how:
//             rain   falls slowly over the whole screen   float  rises from the message
//             cross  passes below it                      drip   falls from it
//             spark  twinkles around it
//   bubble  what the message itself does (.fx-… in lyric-stage.css)
export const EFFECTS = {
  money: { icon: '🤑', bits: ['💵', '💸', '💵', '💰'], move: 'rain' },
  love: { icon: '❤️', bits: ['❤️', '💕', '💖'], move: 'float' },
  kiss: { icon: '💋', bits: ['💋', '😘'], move: 'float' },
  broken: { icon: '💔', bits: ['💔'], move: 'drip' },
  fire: { icon: '🔥', bits: ['🔥'], move: 'float' },
  rain: { icon: '☔', bits: ['💧'], move: 'rain' },
  cry: { icon: '😢', bits: ['💧'], move: 'drip' },
  party: { icon: '🥳', bits: ['🎉', '🎊', '✨', '🎈'], move: 'float' },
  dance: { icon: '💃', bits: ['🎶', '✨', '🕺'], move: 'float' },
  music: { icon: '🎧', bits: ['🎵', '🎶'], move: 'float' },
  star: { icon: '⭐', bits: ['✨', '⭐'], move: 'spark' },
  shine: { icon: '✨', bits: ['✨'], move: 'spark' },
  moon: { icon: '🌙', bits: ['✨'], move: 'spark' },
  night: { icon: '🌙' },
  sun: { icon: '☀️', bits: ['☀️', '✨'], move: 'spark' },
  cold: { icon: '🥶', bits: ['❄️'], move: 'rain' },
  sea: { icon: '🌊', bits: ['🌊'], move: 'cross' },
  plane: { icon: '✈️', bits: ['✈️'], move: 'cross' },
  bird: { icon: '🕊️', bits: ['🕊️'], move: 'cross' },
  butterfly: { icon: '🦋', bits: ['🦋'], move: 'float' },
  car: { icon: '🚗', bits: ['🚗', '💨'], move: 'cross' },
  train: { icon: '🚆', bits: ['🚆'], move: 'cross' },
  rocket: { icon: '🚀', bits: ['🚀'], move: 'cross' },
  run: { icon: '🏃' },
  phone: { icon: '☎️', bubble: 'buzz' },
  loud: { icon: '📢' },
  quiet: { icon: '🤫', bubble: 'quiet' },
  shake: { icon: '🫨' },
  bounce: { icon: '🤸' },
  boom: { icon: '💥', bits: ['💥', '💨'], move: 'float' },
  thunder: { icon: '⚡', bits: ['⚡'], move: 'float' },
  photo: { icon: '📸' },
  dead: { icon: '🥀' }, // nothing flies: these lines are often sad ones
  skull: { icon: '💀', bits: ['💀'], move: 'float' },
  ghost: { icon: '👻', bits: ['👻'], move: 'float', bubble: 'quiet' },
  devil: { icon: '😈', bits: ['🔥', '😈'], move: 'float' },
  angel: { icon: '😇', bits: ['✨', '🤍'], move: 'float' },
  pray: { icon: '🙏' },
  king: { icon: '👑', bits: ['✨', '👑'], move: 'spark' },
  gold: { icon: '💎', bits: ['💎', '✨'], move: 'spark' },
  win: { icon: '🏆', bits: ['🎉', '✨'], move: 'float' },
  fight: { icon: '🥊', bits: ['💥'], move: 'float' },
  strong: { icon: '💪' },
  drink: { icon: '🥂', bits: ['🥂', '🍾', '🍹'], move: 'float' },
  smoke: { icon: '💨', bits: ['💨'], move: 'float' },
  sleep: { icon: '😴', bits: ['💤'], move: 'float', bubble: 'quiet' },
  dream: { icon: '💭', bits: ['💭', '✨'], move: 'float' },
  laugh: { icon: '😂', bits: ['😂', '🤣'], move: 'float' },
  smile: { icon: '😊' },
  crazy: { icon: '🤪' },
  angry: { icon: '😡' },
  flower: { icon: '🌹', bits: ['🌸', '🌹', '🌷'], move: 'rain' },
  wind: { icon: '🍃', bits: ['🍃', '🍂'], move: 'cross' },
  eyes: { icon: '👀' },
  time: { icon: '⏳' },
  home: { icon: '🏠' },
  world: { icon: '🌍' },
  bye: { icon: '👋' },
  sweet: { icon: '🍯' },
  cake: { icon: '🎂', bits: ['🎂', '🎉'], move: 'float' },
  coffee: { icon: '☕' },
  letter: { icon: '💌' },
  ring: { icon: '💍', bits: ['✨'], move: 'spark' },
  beach: { icon: '🏝️' },
  road: { icon: '🛣️' },
  city: { icon: '🌃' },
  hundred: { icon: '💯' },
}

// The words, by language. A plural in -s is found by itself; "~" adds the other
// forms of an English verb (burn~: burns, burned, burning, burnin').
const WORDS = {
  en: {
    money: 'money cash dollar buck cheque paycheck rich richer millionaire billionaire racks bands payday wallet coin spend~ payroll', love: 'love~ lover lovin heart sweetheart adore~ darling valentine romance romantic', kiss: 'kiss~ lipstick',
    broken: 'heartbreak heartbroken heartache brokenhearted shattered breakup', fire: 'fire flame hot hotter burn~ burnt ablaze blaze~ inferno ignite~ lava spark matches gasoline', rain: 'rain~ rainy storm~ stormy umbrella raindrop pouring', cry: 'cry crying cried cries cryin tears teardrop weep~ sob~ sobbing',
    party: 'party~ partying partied celebrate~ confetti fiesta birthday', dance: 'dance~ dancer dancefloor disco ballerina waltz twirl~', music: 'music song melody guitar piano radio playlist sing sang singing singin violin symphony lullaby chorus saxophone', star: 'star stardust starlight starry superstar constellation galaxy', shine: 'shine~ shiny shone sparkle~ glitter~ glow~ twinkle~',
    moon: 'moon moonlight midnight', night: 'night tonight', sun: 'sun sunshine sunlight sunrise sunny summer summertime sunset', cold: 'snow~ ice icy cold colder freeze~ freezing frozen winter blizzard frost', sea: 'ocean sea wave tide surf~ sail~ sailor', plane: 'airplane plane airport jet flight', bird: 'bird dove eagle raven crow sparrow swan feather wings fly flying flyin flew',
    butterfly: 'butterfly butterflies', car: 'car drive driving drivin drove driver cadillac chevy porsche ferrari lambo bentley mercedes lamborghini mustang benz truck highway', train: 'train railroad railway', rocket: 'rocket spaceship astronaut outerspace', run: 'run runs running runnin ran runaway chase~',
    phone: 'phone telephone cellphone call~ ringing text texting dial~ voicemail', loud: 'loud louder scream~ shout~ yell~ holler~ roar~ megaphone', quiet: 'whisper~ quiet quietly silence silent hush secret', shake: 'shake~ shook tremble~ shiver~ earthquake quake', bounce: 'bounce~ jump~ trampoline', boom: 'boom bomb bang explode~ explosion dynamite kaboom blast',
    thunder: 'thunder lightning electric electricity thunderstorm', photo: 'photograph photo picture camera polaroid selfie paparazzi', dead: 'dead die dies died dying death graveyard grave coffin', skull: 'skull skeleton', ghost: 'ghost haunt~ phantom', devil: 'devil demon hell satan evil', angel: 'angel heaven heavenly halo paradise', pray: 'pray~ prayer amen hallelujah god lord jesus church',
    king: 'king queen crown throne princess prince royal royalty', gold: 'gold golden diamond jewel jewelry treasure platinum pearl', win: 'win winner winning champion trophy victory', fight: 'fight fighting fighter fought punch~ boxing', strong: 'strong stronger power powerful muscle unbreakable', drink: 'drink~ drank drunk champagne wine whiskey whisky vodka tequila beer liquor bottle cocktail cheers hennessy', smoke: 'smoke~ smokin cigarette',
    sleep: 'sleep~ sleepy slept asleep insomnia tired', dream: 'dream~ dreamer nightmare imagine~', laugh: 'laugh~ laughter funny joke haha hahaha', smile: 'smile~ happy happiness', crazy: 'crazy insane lunatic wild', angry: 'angry anger rage furious mad', flower: 'flower rose roses daisy petal tulip garden blossom sunflower', wind: 'wind breeze autumn',
    eyes: 'eye', time: 'clock hour minute yesterday tomorrow', home: 'home house', world: 'world planet earth', bye: 'goodbye bye farewell hello', sweet: 'honey sugar candy chocolate', cake: 'cake', coffee: 'coffee', letter: 'letter postcard', ring: 'wedding marry married diamondring bride', beach: 'beach island', road: 'road', city: 'city downtown skyline', hundred: 'hundred',
  },
  es: {
    money: 'dinero plata billete lana pasta millones billetes dolar dolares euros', love: 'amor amo amas amar amarte corazon quererte enamorado enamorada enamorao', kiss: 'beso besos besar besarte besame boca labios', fire: 'fuego quema quemar quemando arde ardiendo candela', rain: 'lluvia llueve llover tormenta', cry: 'llorar lloro llora lloras llorando llanto lagrima lagrimas', party: 'fiesta rumba parranda celebrar cumpleanos', dance: 'bailar baila bailo bailas bailando baile perreo perrear', music: 'musica cancion canciones guitarra cantar canto cantando',
    star: 'estrella estrellas', shine: 'brilla brillar brillo brillas brillando', moon: 'luna medianoche', night: 'noche', sun: 'sol verano', cold: 'frio nieve hielo invierno', sea: 'mar oceano olas ola', bird: 'volar vuela vuelo volando alas paloma', butterfly: 'mariposa mariposas', plane: 'avion', car: 'carro coche', run: 'correr corre corriendo', phone: 'telefono celular llamada llamame', loud: 'grita gritar grito gritando', quiet: 'silencio secreto callado', bounce: 'salta saltar brinca', thunder: 'trueno rayo relampago', photo: 'foto', dead: 'muerte muerto muerta morir muero', ghost: 'fantasma', devil: 'diablo infierno demonio', angel: 'angel cielo paraiso', pray: 'dios rezar',
    king: 'rey reina corona princesa', gold: 'oro diamante diamantes', win: 'ganar gane campeon', strong: 'fuerte fuerza', drink: 'tequila cerveza ron botella trago tomar borracho borracha champana', smoke: 'humo fumar fumando', sleep: 'dormir duermo dormido', dream: 'sueno suenos sonar sonando', laugh: 'risa reir', smile: 'sonrisa feliz sonrie', crazy: 'loco loca locos locura', flower: 'flor flores rosa rosas', wind: 'viento', eyes: 'ojos', time: 'tiempo reloj', home: 'casa', world: 'mundo', bye: 'adios', beach: 'playa', road: 'camino', city: 'ciudad', letter: 'carta', broken: 'desamor',
  },
  fr: {
    money: 'argent fric oseille thune thunes billet billets riche', love: 'amour aime aimer aimes coeur amoureux amoureuse adore', kiss: 'bisou bisous baiser embrasse levres', fire: 'feu flamme flammes brule bruler', rain: 'pluie pleut orage', cry: 'pleure pleurer pleurs larme larmes', party: 'fete anniversaire', dance: 'danse danser dansons', music: 'musique chanson chanter chante guitare', star: 'etoile etoiles', shine: 'brille briller', moon: 'lune minuit', night: 'nuit', sun: 'soleil lete dete', cold: 'froid neige glace hiver', sea: 'mer ocean vague vagues', bird: 'oiseau oiseaux voler ailes', butterfly: 'papillon papillons', plane: 'avion', car: 'voiture', run: 'cours courir', phone: 'telephone appelle', loud: 'crie crier cri', quiet: 'silence secret', bounce: 'saute sauter', thunder: 'tonnerre eclair', photo: 'photo photos',
    dead: 'mort morte mourir', ghost: 'fantome', devil: 'diable enfer', angel: 'ange ciel paradis', pray: 'dieu prier priere', king: 'roi reine couronne', gold: 'diamant diamants', strong: 'fort forte', drink: 'boire verre bouteille vin champagne ivre', smoke: 'fumee fumer', sleep: 'dormir dors sommeil', dream: 'reve reves rever', laugh: 'rire rires', smile: 'sourire heureux heureuse', crazy: 'fou folle folie', flower: 'fleur fleurs rose roses', wind: 'vent', eyes: 'yeux', time: 'temps heure heures', home: 'maison', world: 'monde', bye: 'adieu revoir', beach: 'plage', road: 'route', city: 'ville', letter: 'lettre lettres',
  },
  pt: {
    money: 'dinheiro grana milhao rico', love: 'amor amo amar coracao paixao', kiss: 'beijo beijos beijar boca', fire: 'fogo queima', rain: 'chuva chover', cry: 'chorar chora choro lagrima lagrimas', party: 'festa balada', dance: 'dancar danca dancando', music: 'musica cancao cantar', star: 'estrela estrelas', shine: 'brilha brilhar', moon: 'lua', night: 'noite', sun: 'sol verao', cold: 'frio neve gelo', sea: 'mar onda ondas', bird: 'voar voa asas', car: 'carro', run: 'correr', phone: 'telefone celular', loud: 'grita gritar', quiet: 'silencio segredo', dead: 'morte morrer', devil: 'diabo inferno', angel: 'anjo ceu', pray: 'deus', king: 'rei rainha', drink: 'cerveja beber copo', dream: 'sonho sonhos sonhar', smile: 'sorriso feliz', crazy: 'louco louca loucura', flower: 'flor flores', eyes: 'olhos', time: 'tempo', home: 'casa', world: 'mundo', beach: 'praia', city: 'cidade',
  },
  it: {
    money: 'soldi ricco', love: 'amore amo ami cuore', kiss: 'bacio baci baciami', fire: 'fuoco brucia', rain: 'pioggia piove', cry: 'piangere piango piangi lacrime', party: 'festa', dance: 'ballare balla ballo ballando', music: 'musica canzone cantare', star: 'stella stelle', moon: 'luna mezzanotte', night: 'notte', sun: 'sole estate', cold: 'freddo neve ghiaccio', sea: 'mare onde', bird: 'volare volo ali', car: 'macchina', dead: 'morte morire', devil: 'diavolo inferno', angel: 'angelo cielo paradiso', pray: 'dio', king: 're regina', dream: 'sogno sogni sognare', smile: 'sorriso felice', crazy: 'pazzo pazza follia', flower: 'fiore fiori rosa rose', wind: 'vento', eyes: 'occhi', time: 'tempo', home: 'casa', world: 'mondo', city: 'citta', quiet: 'silenzio',
  },
  de: {
    money: 'geld kohle reich', love: 'liebe liebst lieben herz verliebt', kiss: 'kuss kusse kussen', fire: 'feuer flammen brennt brennen', rain: 'regen sturm', cry: 'weinen weine tranen trane', party: 'feiern', dance: 'tanzen tanz tanze tanzt', music: 'musik lied singen', star: 'stern sterne', moon: 'mond mitternacht', night: 'nacht', sun: 'sonne sommer', cold: 'kalt schnee eis winter', sea: 'meer wellen', bird: 'fliegen vogel flugel', car: 'auto fahren', dead: 'tod sterben', devil: 'teufel holle', angel: 'engel himmel', pray: 'gott', king: 'konig konigin', gold: 'diamanten', dream: 'traum traume traumen', smile: 'glucklich lacheln', crazy: 'verruckt', flower: 'blumen rosen', eyes: 'augen', time: 'zeit', home: 'zuhause', world: 'welt', city: 'stadt', drink: 'trinken', loud: 'laut schreien',
  },
}
// Words that say which language a song is in.
const TELLS = {
  en: 'the you and i im my me to it in on that your we dont is of for with be its so all', es: 'que y el la los las de en no te me mi tu yo un una por con pero como es lo se si', fr: 'je tu il elle les des et est que dans pas un une pour mon ma toi moi on ce sur jai cest le',
  pt: 'que nao voce eu e o os um uma com pra meu minha mas em te ta', it: 'che non di il un una per io mi ti sono con ma nel della piu se come ho hai mai questo quando le lo la', de: 'ich du und die der das nicht ist ein eine mir mich dich wir es zu mit auf',
}
// English words that mean something else in that language.
const FALSE = {
  es: 'pie once red sea seas calles planes grave', fr: 'mad tear car rose dates sail train grave coin blaze', pt: 'come sob grave', it: 'die dove camera grave lava piano',
  de: 'die dies mad hell war gift tag car bang ran',
}

const set = (s) => new Set(s.split(' '))
const tells = Object.entries(TELLS).map(([l, s]) => [l, set(s)])

const tables = {}
function table(lang) {
  if (tables[lang]) return tables[lang]
  const map = new Map()
  for (const [fx, list] of Object.entries(WORDS[lang])) for (const w of list.split(' ')) {
    const verb = w.endsWith('~'), base = verb ? w.slice(0, -1) : w
    const stem = verb ? base.replace(/e$/, '') : null
    for (const x of [base, ...(/^(en|es|fr|pt)$/.test(lang) ? [`${base}s`] : []), ...(verb ? [`${stem}es`, `${stem}ed`, `${stem}ing`, `${stem}in`] : [])]) if (!map.has(x)) map.set(x, fx)
  }
  return (tables[lang] = map)
}

export function languageOf(song) {
  const n = Object.fromEntries(tells.map(([l]) => [l, 0]))
  for (const line of song) for (const w of line.words) { const b = plain(w.text); for (const [l, has] of tells) if (has.has(b)) n[l]++ }
  const [best, second] = Object.entries(n).sort((a, b) => b[1] - a[1])
  return best[1] > 2 && best[1] > second[1] * 1.1 ? best[0] : 'en'
}

// The effect a word stands for, if any. Also finds it in "l'amour" and "fire-proof".
function effectOf(text, lang) {
  const parts = [plain(text), ...text.split(/[-'’\u00a0]/).map(plain).filter((x) => x.length > 2)]
  for (const w of parts) {
    const own = table(lang).get(w)
    if (own) return own
    const en = lang !== 'en' && w.length > 2 && !set(FALSE[lang] || '').has(w) && table('en').get(w)
    if (en) return en
  }
  return null
}

// What the rest of the line makes of it: a heart can be broken, and "drive me
// crazy" is not about a car.
const HEART = /^(hearts?|corazon|coeurs?|coracao|cuore|herz)$/
const BREAK = /^(break\w*|broken?|ach(e|es|ed|in|ing)|tear(s|ing|in)?|tore|torn|romp\w*|roto|partid?o|partiu|bris\w*|spezz\w*|gebrochen|brich\w*|brach)$/
function inLine(id, words, at, lang) {
  const w = words[at]
  if (id === 'love' && HEART.test(w) && words.some((x) => BREAK.test(x))) return 'broken'
  if (id === 'car' && /^dr[io]v/.test(w) && words.some((x) => /^(crazy|mad|insane|wild)$/.test(x))) return 'crazy'
  // "te quiero" is I love you, "te quiero ver" is I want to see you
  if (!id && lang === 'es' && w === 'quiero' && words[at - 1] === 'te' && !/[aei]r(l[aeo]s?|me|te|nos)?$/.test(words[at + 1] || '')) return 'love'
  return id
}

// Nothing happens more often than this, and things only drift around once in a
// while (ms): the song is a chat, and now and then something small happens in it.
const REST = 12000, AGAIN = 30000

// For each line: null, or { at, id, …, shows, big }: the word that does it,
// whether it gets its reaction, and whether things may drift around as well. One
// word per message, the most telling one.
export function effectsFor(song) {
  const lang = languageOf(song)
  let before = null
  const found = song.map((line) => {
    let best = null
    const words = line.words.map((w) => plain(w.text))
    line.words.forEach((w, at) => {
      const id = inLine(effectOf(w.text, lang), words, at, lang)
      if (!id) return
      const e = EFFECTS[id], rank = (e.move ? 2 : 0) + (e.bubble ? 1 : 0) + (id === before ? -2.5 : 0)
      if (!best || rank > best.rank) best = { at, id, rank }
    })
    if (!best) return null
    before = best.id
    return { at: best.at, id: best.id, ...EFFECTS[best.id], t: line.words[best.at].t, shows: false, big: false }
  })
  // The most telling words choose their moment first, money before all others.
  const all = found.filter(Boolean), free = (e, what, ms) => all.every((o) => !o[what] || Math.abs(o.t - e.t) >= ms)
  for (const e of [...all.filter((x) => x.id === 'money'), ...all.filter((x) => x.move)]) if (!e.big && free(e, 'big', AGAIN)) e.shows = e.big = true
  for (const e of all) if (!e.shows && free(e, 'shows', REST)) e.shows = true
  return found
}
