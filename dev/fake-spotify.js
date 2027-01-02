// A pretend Spotify (developers only, never part of the app). Runs inside the
// page before the app does and stands in for the Spotify Web API, the in-app
// player SDK, LRCLIB, YouTube search and MusicBrainz, so the player can be
// tried and checked without an account. Everything it knows is in window.fake.
(() => {
  const opt = window.__fakeOptions || {}
  const SONG_MS = opt.songMs || 180000
  const NAMES = ['Paper Lanterns', 'Night Swim', 'Copper Sky', 'Slow Elevator', 'Glass Garden', 'Radio Silence', 'Soft Collision', 'Velvet Static', 'Second Sunrise', 'Low Tide', 'Neon Orchard', 'Half Moon Bay']
  const ARTISTS = ['The Harbour Lights', 'Mina Sol', 'Coast & Co', 'Ivory Drive', 'Luz Marea']
  const img = (i) => [640, 300, 64].map((s) => ({ url: `https://i.scdn.co/image/${i}-${s}`, width: s, height: s }))
  const track = (i) => ({
    uri: `spotify:track:t${i}`, id: `t${i}`, type: 'track', duration_ms: SONG_MS,
    name: opt.names?.[i] ?? (i < NAMES.length ? NAMES[i] : `${NAMES[i % NAMES.length]} ${Math.floor(i / NAMES.length) + 1}`),
    artists: [{ id: `a${i % 5}`, uri: `spotify:artist:a${i % 5}`, name: ARTISTS[i % 5] }],
    album: { id: `al${i % 40}`, name: `${NAMES[(i * 5) % 12]} LP`, uri: `spotify:album:al${i % 40}`, images: opt.coverless?.includes(i) ? [] : img(i % 40), artists: [{ name: ARTISTS[i % 5] }] },
    // Spotify sends the list of countries with every song (~185 of them).
    available_markets: Array.from({ length: 185 }, (_, k) => String.fromCharCode(65 + (k % 26)) + String.fromCharCode(65 + (k >> 3))),
    ...opt.tracks?.[i], // a check can give a song another name or artist
  })
  const PLAYLISTS = (opt.playlists || [12, 60, 500, 30, 0, 25, 40, 18]).map((n, i) => ({
    id: `p${i}`, uri: `spotify:playlist:p${i}`, type: 'playlist', snapshot_id: `s${i}`, images: img(i + 20),
    name: ['Late night drive', 'Morning coffee', 'Everything I like', 'Gym', 'Empty one', 'Rainy days', 'Party', 'Followed mix'][i] || `Playlist ${i}`,
    owner: i === 7 ? { id: 'someone', display_name: 'Someone' } : { id: 'me', display_name: 'Tester' }, items: { total: n }, n, first: i * 7,
  }))
  const DEV = 'dev-app'
  const st = {
    listed: false, // whether the Web API knows this player
    active: opt.active ?? true, uris: [], i: 0, context: null, paused: true, pos: 0, at: Date.now(),
    shuffle: false, repeat: opt.repeat || 0, volume: 70, queue: [], now: null, remote: opt.remote || null, saved: new Set(['t1', 't3']), made: [],
  }
  const calls = [] // every request the app made: { t, method, path, q }
  const players = new Set()
  const num = (uri) => +uri.split(':t').pop()
  const trackOf = (uri) => track(num(uri))
  // `st.stuck`: when the sound got stuck (see hang), or 0.
  const position = () => (st.paused ? st.pos : st.pos + ((st.stuck || Date.now()) - st.at))
  const hang = async (ms) => { st.stuck = Date.now(); await new Promise((r) => setTimeout(r, ms)); st.at += Date.now() - st.stuck; st.stuck = 0 }
  const setPos = (ms) => { st.pos = ms; st.at = Date.now() }
  const emit = () => { seen = { pos: Math.max(0, position() - (st.paused ? 0 : BEHIND)), at: Date.now() }; players.forEach((p) => p.fire('player_state_changed', p.state())) }
  // The real player's state is behind the sound: it holds the position of up to
  // a quarter of a second ago, dated as new, and counts on from there. Only its
  // "progress" messages, 4 a second while there is sound, say where that is.
  const BEHIND = opt.behind ?? 180
  let seen = { pos: 0, at: Date.now() }
  const sdkPosition = () => (st.paused ? st.pos : seen.pos + (Date.now() - seen.at))
  // With `opt.load` (ms) a new song first has to load. Its state is there already
  // then, and says it is playing and counts on.
  let loads = 0
  const begin = () => {
    st.loading = false; st.stuck = 0
    if (!opt.load || st.paused) return emit()
    const n = ++loads
    st.loading = true; st.stuck = st.at
    emit()
    setTimeout(() => { if (n !== loads || !st.loading) return; st.loading = false; if (!st.paused) st.at = Date.now(); st.stuck = 0; emit() }, opt.load)
  }
  if (opt.progress !== false) setInterval(() => { if (!st.paused && !st.stuck && st.uris.length && st.active && !st.remote) players.forEach((p) => p.fire('progress', { position: position() })) }, 266)
  const urisOf = (ctx) => {
    const [, kind, id] = ctx.split(':')
    if (kind === 'playlist') { const p = PLAYLISTS.find((x) => x.id === id); return Array.from({ length: p?.n || 0 }, (_, k) => `spotify:track:t${p.first + k}`) }
    if (kind === 'album') return Array.from({ length: opt.longAlbums ? 80 : 10 }, (_, k) => `spotify:track:t${+id.slice(2) + k * 40}`)
    return Array.from({ length: 10 }, (_, k) => `spotify:track:t${k * 5}`)
  }
  // The song playing: an added one (st.now) or the one st.i points at in the playlist or album.
  const cur = () => st.now || st.uris[st.i]
  const start = (uris, i, ctx) => { st.now = null; st.uris = uris; st.i = Math.max(0, i); st.context = ctx; st.paused = false; setPos(0); begin() }
  const skip = (d, auto) => {
    if (d > 0 && st.queue.length && !(auto && st.repeat === 2)) st.now = st.queue.shift()
    else if (d < 0 && st.now) st.now = null
    else if (!(auto && st.repeat === 2)) {
      st.now = null
      if (st.i + d >= st.uris.length) { if (st.repeat === 1) st.i = 0; else { st.i = 0; st.paused = true } } else st.i = Math.max(0, st.i + d)
    }
    setPos(0); begin()
  }
  setInterval(() => { if (!st.paused && st.uris.length && position() >= SONG_MS) skip(1, true) }, 100)

  const json = (o, status = 200, headers = {}) => new Response(o === null ? null : JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...headers } })
  const page = (list, u) => {
    const limit = +(u.searchParams.get('limit') || 20), offset = +(u.searchParams.get('offset') || 0)
    return { items: list.slice(offset, offset + limit), total: list.length, limit, offset, next: offset + limit < list.length ? 'more' : null }
  }
  const upcoming = () => [...st.queue, ...st.uris.slice(st.i + 1), ...(st.repeat === 1 ? st.uris.slice(0, st.i + 1) : [])]
  // What GET /me/player/queue really answers, as developers report it: always
  // filled up to 20 by going round the playlist or album again, even with
  // repeat off, and the same song 20 times while one song repeats.
  const reported = () => {
    if (!st.uris.length) return []
    if (st.repeat === 2) return Array(20).fill(cur())
    const out = [...st.queue, ...st.uris.slice(st.i + 1)]
    while (out.length < 20) out.push(...st.uris)
    return out.slice(0, 20)
  }
  function api(u, method, body) {
    const p = u.pathname.replace(/^\/v1/, ''), q = u.searchParams
    const noDevice = () => json({ error: { status: 404, message: 'Player command failed: No active device found', reason: 'NO_ACTIVE_DEVICE' } }, 404)
    if (p === '/me') return json({ id: 'me', display_name: 'Tester', images: [] })
    if (p === '/me/playlists' && method === 'GET') return json(page([...st.made, ...PLAYLISTS], u))
    if (p === '/me/playlists' && method === 'POST') { const x = { id: `new${st.made.length}`, uri: `spotify:playlist:new${st.made.length}`, name: body.name, owner: { id: 'me' }, images: [], items: { total: 0 }, n: 0, first: 0 }; st.made.unshift(x); return json(x, 201) }
    let m = p.match(/^\/playlists\/(\w+)\/items$/)
    if (m) { if (method !== 'GET') return json({ snapshot_id: 'x' }, 201); return json(page(urisOf(`spotify:playlist:${m[1]}`).map((x) => ({ added_at: '2026-01-01', item: trackOf(x) })), u)) }
    if ((m = p.match(/^\/albums\/(\w+)\/tracks$/))) return json(page(urisOf(`spotify:album:${m[1]}`).map((x) => { const t = trackOf(x); delete t.album; return t }), u))
    if ((m = p.match(/^\/tracks\/t(\d+)$/))) return json(track(+m[1]))
    if ((m = p.match(/^\/artists\/(\w+)$/))) return json({ id: m[1], name: ARTISTS[+m[1].slice(1)], genres: opt.genres || [], images: img(3) })
    if (p === '/me/tracks') return json(page(Array.from({ length: opt.liked ?? 130 }, (_, k) => ({ added_at: '2026-01-01', track: track(k * 3) })), u))
    if (p === '/me/library/contains') return json(q.get('uris').split(',').map((x) => st.saved.has(x.split(':').pop())))
    if (p === '/me/library') { q.get('uris').split(',').forEach((x) => (method === 'PUT' ? st.saved.add(x.split(':').pop()) : st.saved.delete(x.split(':').pop()))); return json(null, 204) }
    if (p === '/me/player/recently-played') return json({ items: Array.from({ length: 20 }, (_, k) => ({ track: track(k), played_at: new Date(Date.now() - k * 200000).toISOString() })) })
    if (p.startsWith('/me/top/')) return opt.scopes?.includes('user-top-read') ? json(page(Array.from({ length: 50 }, (_, k) => track(k)), u)) : json({ error: { status: 403, message: 'Insufficient client scope' } }, 403)
    if (p === '/search') {
      const s = (q.get('q') || '').toLowerCase()
      const hit = Array.from({ length: 200 }, (_, k) => track(k)).filter((t) => `${t.name} ${t.artists[0].name}`.toLowerCase().includes(s))
      return json({ tracks: { items: hit.slice(0, 10) }, artists: { items: ARTISTS.map((name, k) => ({ id: `a${k}`, uri: `spotify:artist:a${k}`, name, images: img(k + 9) })).filter((a) => a.name.toLowerCase().includes(s)) }, albums: { items: hit.slice(0, 5).map((t) => t.album) }, playlists: { items: PLAYLISTS.filter((x) => x.name.toLowerCase().includes(s)) } })
    }
    if (p === '/me/player/devices') return json({ devices: [...(st.listed ? [{ id: DEV, name: 'Aesthetic Player', type: 'Computer', is_active: st.active && !st.remote, volume_percent: st.volume }] : []), ...(st.remote ? [{ ...st.remote, is_active: true, volume_percent: st.volume }] : [])] })
    if (p === '/me/player/queue' && method === 'GET') return json({ currently_playing: st.uris.length ? trackOf(cur()) : null, queue: (opt.queueLoops === false ? upcoming().slice(0, 20) : reported()).map(trackOf) })
    if (p === '/me/player' && method === 'GET') {
      if (!st.uris.length) return json(null, 204)
      return json({ timestamp: Math.round(st.at), is_playing: !st.paused, progress_ms: position(), item: trackOf(cur()), shuffle_state: st.shuffle, repeat_state: ['off', 'context', 'track'][st.repeat], context: st.context ? { uri: st.context } : null, device: st.remote ? { ...st.remote, is_active: true, volume_percent: st.volume } : { id: DEV, name: 'Aesthetic Player', type: 'Computer', is_active: true, volume_percent: st.volume } })
    }
    if (p === '/me/player' && method === 'PUT') { st.active = true; if (body?.device_ids?.[0] === DEV) st.remote = null; if (body?.play && st.paused) { st.paused = false; st.at = Date.now() } emit(); return json(null, 204) }
    if (p.startsWith('/me/player/')) {
      const cmd = p.slice(11)
      if (!st.listed && !st.remote) return noDevice()
      if (!st.uris.length && cmd !== 'play') return noDevice()
      if (cmd === 'play' && q.get('device_id') === DEV) { st.remote = null; st.active = true }
      if (cmd === 'play') {
        if (body?.context_uri || body?.uris) {
          const uris = body.uris || urisOf(body.context_uri)
          if (!uris.length) return json({ error: { status: 400, message: 'Nothing to play' } }, 400)
          start(uris, body.offset?.uri ? uris.indexOf(body.offset.uri) : body.offset?.position || 0, body.context_uri || null)
        } else if (st.paused) { st.at = Date.now(); st.paused = false; emit() }
      } else if (cmd === 'pause') { st.pos = position(); st.paused = true; emit() }
      else if (cmd === 'next') skip(1)
      else if (cmd === 'previous') skip(-1)
      else if (cmd === 'seek') { setPos(+q.get('position_ms')); emit() }
      else if (cmd === 'volume') st.volume = +q.get('volume_percent')
      else if (cmd === 'shuffle') { st.shuffle = q.get('state') === 'true'; emit() }
      else if (cmd === 'repeat') { st.repeat = ['off', 'context', 'track'].indexOf(q.get('state')); emit() }
      else if (cmd === 'queue') { st.queue.push(q.get('uri')); emit() }
      return json(null, 204)
    }
    return json({ error: { status: 404, message: `Fake Spotify has no ${method} ${p}` } }, 404)
  }

  // Made-up lyrics: a line every 3 s, with exact times for each word when
  // opt.words is on (the way LRCLIB gives them for many songs).
  const LINES = ['The lamps along the river start to glow', 'I count the windows on the way back home', 'Your coat is still hanging by the door', 'And every road is quiet in the rain', 'Hold on hold on the night is young', 'We were paper boats on silver water', 'Say my name and turn the radio low', 'Nothing here is heavy anymore']
  function lyrics(u) {
    if (opt.lyrics === 'none') return null
    const mk = (ms) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${((ms % 60000) / 1000).toFixed(2).padStart(5, '0')}`
    const lines = []
    for (let t = 1000, k = 0; t < SONG_MS - 3000; t += 3000, k++) {
      const all = opt.lines || LINES // your own lines; '' = nobody sings for 3 s
      const text = all[k % all.length], w = text.split(' ')
      if (!text) continue
      // Uneven on purpose: real singing isn't evenly spaced.
      let at = t
      const words = w.map((x, j) => { const d = 120 + ((j * 7 + k * 3) % 5) * 90; const o = { text: x + ' ', start_ms: at, end_ms: at + d }; at += d + 20; return o })
      lines.push({ text, start_ms: t, end_ms: at, words })
    }
    const q1 = (s) => JSON.stringify(s)
    const words = opt.words !== false
    const file = ['version: "1.0"', 'metadata:', '  title: x', 'lines:', ...lines.flatMap((l) => [`- text: ${q1(l.text)}`, `  start_ms: ${l.start_ms}`, `  end_ms: ${l.end_ms}`, ...(words ? ['  words:', ...l.words.flatMap((x) => [`  - text: ${q1(x.text)}`, `    start_ms: ${x.start_ms}`, `    end_ms: ${x.end_ms}`])] : [])])].join('\n') + '\n'
    return { id: 1, trackName: u.searchParams.get('track_name') || 'x', artistName: u.searchParams.get('artist_name') || 'x', albumName: 'x', duration: SONG_MS / 1000, instrumental: false, hasWordSync: words, plainLyrics: lines.map((l) => l.text).join('\n'), syncedLyrics: lines.map((l) => `[${mk(l.start_ms)}] ${l.text}`).join('\n'), lyricsfile: file }
  }

  const real = window.fetch.bind(window)
  window.fetch = async (input, init = {}) => {
    const u = new URL(typeof input === 'string' ? input : input.url || String(input), location.href)
    if (u.origin === location.origin) return real(input, init)
    const method = (init.method || 'GET').toUpperCase()
    calls.push({ t: Date.now(), method, host: u.hostname, path: u.pathname.replace(/^\/v1/, ''), q: u.search })
    await new Promise((r) => setTimeout(r, typeof opt.latency === 'function' ? opt.latency(u) : opt.latency ?? 40))
    if (window.fake.offline) throw new TypeError('Failed to fetch')
    const over = window.fake.respond?.(u, method, init)
    if (over) return over
    if (u.hostname === 'api.spotify.com') return api(u, method, init.body ? JSON.parse(init.body) : null)
    if (u.hostname === 'accounts.spotify.com') return json({ access_token: `fake-${Date.now()}`, expires_in: 3600, refresh_token: 'r', scope: (opt.scopes || []).join(' ') })
    if (u.hostname === 'lrclib.net') {
      const l = lyrics(u)
      if (u.pathname.endsWith('/get')) return l ? json(l) : json({ code: 404, name: 'TrackNotFound' }, 404)
      return json(l ? [l] : [])
    }
    return json({ error: 'not faked' }, 404)
  }

  class Player {
    constructor(o) { this.o = o; this.l = {}; st.volume = Math.round((o.volume ?? 1) * 100); window.fake.sdkOptions = o }
    addListener(ev, fn) { (this.l[ev] ||= []).push(fn); return true }
    removeListener(ev) { delete this.l[ev] }
    fire(ev, d) { (this.l[ev] || []).forEach((f) => f(d)) }
    state() {
      if (!st.uris.length || !st.active || st.remote) return null
      return { paused: st.paused, loading: Boolean(st.loading), position: sdkPosition(), duration: SONG_MS, shuffle: st.shuffle, repeat_mode: st.repeat, context: { uri: st.context },
        track_window: { current_track: trackOf(cur()), next_tracks: upcoming().slice(0, 2).map(trackOf), previous_tracks: st.i ? [trackOf(st.uris[st.i - 1])] : [] } }
    }
    async connect() {
      await new Promise((r) => this.o.getOAuthToken(r))
      if (window.fake.offline) return false
      players.add(this)
      setTimeout(() => { this.fire('ready', { device_id: DEV }); setTimeout(() => { st.listed = true; if (this.state()) emit() }, 100) }, 100)
      return true
    }
    disconnect() { players.delete(this) }
    async getCurrentState() { return this.state() }
    async activateElement() {}
    async resume() { window.fake.sdk.push('resume'); if (st.paused) { st.at = Date.now(); st.paused = false; emit() } }
    async pause() { window.fake.sdk.push('pause'); st.pos = position(); st.paused = true; emit() }
    async togglePlay() { return st.paused ? this.resume() : this.pause() }
    async nextTrack() { window.fake.sdk.push('next'); skip(1) }
    async previousTrack() { window.fake.sdk.push('prev'); skip(-1) }
    async seek(ms) { window.fake.sdk.push('seek'); setPos(ms); emit() }
    async setVolume(v) { window.fake.sdk.push('volume'); st.volume = Math.round(v * 100) }
    async getVolume() { return st.volume / 100 }
  }
  window.fake = { st, calls, sdk: [], Player, players, fire: (ev, d) => players.forEach((p) => p.fire(ev, d)), track, position, sdkPosition, hang, setPos, skip, emit, cur, upcoming, playlists: PLAYLISTS, offline: Boolean(opt.offline), start }
  if (opt.playing !== false) { const c = opt.context || 'spotify:playlist:p0'; st.uris = urisOf(c); st.context = c; st.i = opt.index || 0; st.paused = Boolean(opt.paused); setPos(opt.position || 0); seen = { pos: Math.max(0, st.pos - (st.paused ? 0 : BEHIND)), at: Date.now() } }

  if (opt.loggedIn !== false && !localStorage.getItem('sp-token')) localStorage.setItem('sp-token', JSON.stringify({ access_token: 'fake', refresh_token: 'r', expires_at: Date.now() + 3600e3 }))
  if (opt.settings && !localStorage.getItem('player-settings')) localStorage.setItem('player-settings', JSON.stringify(opt.settings))
})()
