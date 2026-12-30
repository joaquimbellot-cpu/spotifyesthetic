// Fake Spotify / YouTube / LRCLIB servers for the memory test (run.sh). Nothing
// here talks to the real services.
const fs = require('node:fs')
const path = require('node:path')
const MEDIA = path.join(__dirname, 'media')

const SONG_MS = +(process.env.MT_SONG_MS || 8000)
const T0 = Date.now() + 5000

const img = (idx, s) => `https://i.scdn.co/image/${idx}-${s}`
function track(idx) {
  return {
    uri: `spotify:track:t${idx}`, id: `t${idx}`, type: 'track', name: `Song number ${idx}`,
    artists: [{ id: `a${idx % 7}`, uri: `spotify:artist:a${idx % 7}`, name: `Artist ${idx % 7}` }],
    album: { name: `Album ${idx}`, uri: `spotify:album:al${idx}`, images: [{ url: img(idx, 640), width: 640, height: 640 }, { url: img(idx, 300), width: 300, height: 300 }, { url: img(idx, 64), width: 64, height: 64 }] },
    duration_ms: SONG_MS,
  }
}
const idxNow = () => Math.max(0, Math.floor((Date.now() - T0) / SONG_MS))

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } })
const file = (f, type) => new Response(fs.readFileSync(path.join(MEDIA, f)), { headers: { 'content-type': type, 'access-control-allow-origin': '*' } })
const html = (s) => new Response(s, { headers: { 'content-type': 'text/html' } })
const js = (s) => new Response(s, { headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' } })

function spotifyApi(u, method) {
  const p = u.pathname.replace(/^\/v1/, '')
  if (method !== 'GET') return new Response(null, { status: 204 })
  if (p === '/me') return json({ id: 'me', display_name: 'Tester', product: 'premium', images: [] })
  if (p === '/me/playlists') {
    return json({ items: Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, uri: `spotify:playlist:p${i}`, name: `Playlist ${i}`, owner: { id: 'me' }, images: [{ url: img(1000 + i, 300) }], tracks: { total: 50 }, items: { total: 50 } })), next: null })
  }
  if (p === '/me/player/devices') return json({ devices: [{ id: 'dev1', name: 'Aesthetic Player', type: 'Computer', is_active: true, volume_percent: 70 }] })
  if (p === '/me/player') {
    const i = idxNow()
    return json({ is_playing: true, progress_ms: (Date.now() - T0) % SONG_MS, item: track(i), device: { id: 'dev1', name: 'Aesthetic Player', type: 'Computer', is_active: true, volume_percent: 70 }, context: { uri: 'spotify:playlist:p0' } })
  }
  if (p === '/me/player/queue') return json({ queue: Array.from({ length: 10 }, (_, k) => track(idxNow() + 1 + k)) })
  if (p === '/me/library/contains') return json([false])
  if (p.startsWith('/artists/')) return json({ genres: ['pop'] })
  if (p.startsWith('/tracks/')) return json(track(+p.split('/t').pop() || 0))
  if (p.startsWith('/playlists/')) return json({ items: Array.from({ length: 50 }, (_, k) => ({ item: track(k) })), next: null })
  return json({}, 200)
}

function lyrics() {
  const lines = []
  for (let k = 0; k < 120; k++) {
    const t = k * 2.5
    const mm = String(Math.floor(t / 60)).padStart(2, '0'), ss = (t % 60).toFixed(2).padStart(5, '0')
    lines.push(`[${mm}:${ss}] neon lights are falling down on the city ${k} tonight`)
  }
  return { syncedLyrics: lines.join('\n'), duration: SONG_MS / 1000 }
}

const FAKE_SDK = `
(() => {
  const SONG_MS = ${SONG_MS}, T0 = ${T0}
  const idx = () => Math.max(0, Math.floor((Date.now() - T0) / SONG_MS))
  const tr = (i) => ({ uri: 'spotify:track:t' + i, id: 't' + i, name: 'Song number ' + i, duration_ms: SONG_MS,
    artists: [{ name: 'Artist ' + (i % 7), uri: 'spotify:artist:a' + (i % 7) }],
    album: { name: 'Album ' + i, uri: 'spotify:album:al' + i, images: [{ url: 'https://i.scdn.co/image/' + i + '-640', width: 640, height: 640 }, { url: 'https://i.scdn.co/image/' + i + '-300', width: 300, height: 300 }, { url: 'https://i.scdn.co/image/' + i + '-64', width: 64, height: 64 }] } })
  class Player {
    constructor(o) { this.o = o; this.l = {}; this.paused = false }
    addListener(ev, fn) { (this.l[ev] ||= []).push(fn); return true }
    emit(ev, d) { (this.l[ev] || []).forEach((f) => f(d)) }
    state() {
      const i = idx()
      return { paused: this.paused, loading: false, position: (Date.now() - T0) % SONG_MS, duration: SONG_MS,
        track_window: { current_track: tr(i), next_tracks: [tr(i + 1)], previous_tracks: i ? [tr(i - 1)] : [] }, context: { uri: 'spotify:playlist:p0' } }
    }
    async connect() {
      await new Promise((r) => this.o.getOAuthToken(r))
      if (!this.frame) {
        this.frame = document.createElement('iframe')
        this.frame.src = 'https://sdk.scdn.co/embedded/index.html'
        this.frame.style.display = 'none'
        this.frame.allow = 'encrypted-media; autoplay'
        document.body.appendChild(this.frame)
      }
      setTimeout(() => this.emit('ready', { device_id: 'dev1' }), 300)
      let last = -1
      clearInterval(this.t)
      this.t = setInterval(() => { const i = idx(); if (i !== last) { last = i; this.emit('player_state_changed', this.state()) } }, 250)
      return true
    }
    disconnect() { clearInterval(this.t) }
    getCurrentState() { return Promise.resolve(this.state()) }
    activateElement() { return Promise.resolve() }
    resume() { this.paused = false; this.emit('player_state_changed', this.state()); return Promise.resolve() }
    pause() { this.paused = true; this.emit('player_state_changed', this.state()); return Promise.resolve() }
    togglePlay() { return this.paused ? this.resume() : this.pause() }
    nextTrack() { return Promise.resolve() }
    previousTrack() { return Promise.resolve() }
    seek() { return Promise.resolve() }
    setVolume() { return Promise.resolve() }
  }
  window.Spotify = { Player }
  setTimeout(() => window.onSpotifyWebPlaybackSDKReady && window.onSpotifyWebPlaybackSDKReady(), 50)
})()`

// The real player starts Widevine, which runs in a process of its own, before any
// song plays: ask for it here too, so the totals count that process.
const SDK_FRAME = `<!doctype html><audio autoplay loop src="https://sdk.scdn.co/embedded/a.webm"></audio>
<script>
navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{ initDataTypes: ['cenc'], audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }] }])
  .then((a) => a.createMediaKeys())
  .then((keys) => { window.keys = keys }) // (held, or the process may end)
  .catch((e) => console.log('[mt] no Widevine, so the totals miss its process: ' + e.message))
</script>`

// YouTube IFrame API stand-in: makes a real cross-site iframe (own process, like
// YouTube's) that plays a VP9 video whose resolution is picked from the player's
// size, the way YouTube's automatic quality does.
const FAKE_YT_API = `
(() => {
  class Player {
    constructor(el, opts) {
      this.opts = opts; this.s = -1; this.t = 0; this.d = 0
      const f = document.createElement('iframe')
      f.src = 'https://www.youtube.com/embed/?enablejsapi=1'
      f.width = 640; f.height = 390
      f.allow = 'autoplay; encrypted-media'
      el.replaceWith(f)
      this.f = f
      this.onmsg = (e) => {
        if (e.source !== f.contentWindow) return
        const m = e.data || {}
        if (m.ready) { setTimeout(() => opts.events?.onReady?.({ target: this }), 0); return }
        if ('t' in m) { this.t = m.t; this.d = m.d || 0 }
        if ('s' in m && m.s !== this.s) { this.s = m.s; opts.events?.onStateChange?.({ target: this, data: m.s }) }
      }
      window.addEventListener('message', this.onmsg)
    }
    post(m) { this.f.contentWindow?.postMessage(m, '*') }
    loadVideoById({ videoId, startSeconds }) { this.s = 3; this.post({ cmd: 'load', id: videoId, start: startSeconds || 0 }) }
    mute() {}
    playVideo() { this.post({ cmd: 'play' }) }
    pauseVideo() { this.post({ cmd: 'pause' }) }
    seekTo(t) { this.post({ cmd: 'seek', t }) }
    getPlayerState() { return this.s }
    getCurrentTime() { return this.t }
    getDuration() { return this.d }
    getIframe() { return this.f }
    destroy() { window.removeEventListener('message', this.onmsg); this.f.remove() }
  }
  window.YT = { Player }
  setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 30)
})()`

const YT_EMBED = `<!doctype html><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}video{width:100%;height:100%;object-fit:cover}</style>
<video muted playsinline loop></video>
<script>
const v = document.querySelector('video')
const pick = () => { const h = innerHeight * devicePixelRatio, w = innerWidth * devicePixelRatio; const r = Math.max(h, w * 9 / 16); return r > 760 ? 1080 : r > 500 ? 720 : r > 380 ? 480 : 360 }
const send = (m) => parent.postMessage(m, '*')
let st = -1
const report = () => send({ s: st, t: v.currentTime, d: v.duration || 0 })
v.onplaying = () => { st = 1; report() }
v.onpause = () => { st = 2; report() }
v.onwaiting = () => { st = 3; report() }
setInterval(report, 500)
addEventListener('message', (e) => {
  const m = e.data || {}
  if (m.cmd === 'load') { st = 3; v.src = 'https://www.youtube.com/media/v' + pick() + '.webm?id=' + m.id; v.currentTime = m.start % 20; v.play().catch(() => {}); window.q = pick() }
  if (m.cmd === 'play') v.play().catch(() => {})
  if (m.cmd === 'pause') v.pause()
  if (m.cmd === 'seek') v.currentTime = m.t % 20
})
send({ ready: true })
</script>`

function handle(req) {
  const u = new URL(req.url)
  const h = u.hostname
  if (h === 'accounts.spotify.com' && u.pathname === '/api/token') return json({ access_token: 'fake-' + Date.now(), expires_in: 3600, refresh_token: 'r' })
  if (h === 'api.spotify.com') return spotifyApi(u, req.method)
  if (h === 'i.scdn.co') { const [n, sz] = u.pathname.split('/').pop().split('-'); return file(`art${+n % 6}-${sz || 640}.jpg`, 'image/jpeg') }
  if (h === 'sdk.scdn.co') {
    if (u.pathname === '/spotify-player.js') return js(FAKE_SDK)
    if (u.pathname.endsWith('a.webm')) return file('a.webm', 'audio/webm')
    return html(SDK_FRAME)
  }
  if (h === 'lrclib.net') return u.pathname.endsWith('/get') ? json(lyrics()) : json([])
  if (h === 'www.googleapis.com' && u.pathname.startsWith('/youtube/')) {
    const q = u.searchParams.get('q') || ''
    const n = (q.match(/number (\d+)/) || [])[1] || '0'
    return json({ items: [{ id: { videoId: 'vid' + n }, snippet: { title: q.replace(' official music video', '') + ' (Official Music Video)', channelTitle: 'ArtistVEVO' } }] })
  }
  if (h === 'www.youtube.com') {
    if (u.pathname === '/iframe_api') return js(FAKE_YT_API)
    if (u.pathname.startsWith('/embed')) return html(YT_EMBED)
    if (u.pathname.startsWith('/media/')) return file(path.basename(u.pathname), 'video/webm')
  }
  return new Response('offline in test', { status: 404 })
}

module.exports = { handle, SONG_MS, T0 }
