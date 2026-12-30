// Aesthetic Player in the GNOME top bar.
//
// A small ♪ button next to the clock/battery. Hover it (or click it) to see the
// song that is playing, play/pause, skip, and search for a song to play.
// It talks to the Aesthetic Player app on this computer (127.0.0.1) using the
// port and secret token the app writes to ~/.config/aesthetic-player/topbar.json
// every time it starts. The app installs and updates this extension itself.

import GObject from 'gi://GObject'
import GLib from 'gi://GLib'
import Gio from 'gi://Gio'
import St from 'gi://St'
import Clutter from 'gi://Clutter'
import Pango from 'gi://Pango'
import Soup from 'gi://Soup?version=3.0'

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js'
import * as Main from 'resource:///org/gnome/shell/ui/main.js'
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js'
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js'
import { PACKAGE_VERSION } from 'resource:///org/gnome/shell/misc/config.js'

const SHELL = parseInt(PACKAGE_VERSION, 10)
const CONFIG = GLib.build_filenamev([GLib.get_user_config_dir(), 'aesthetic-player', 'topbar.json'])
const APP_DESKTOP_ID = 'aesthetic-player.desktop'
const HOVER_OPEN_MS = 160
const LEAVE_CLOSE_MS = 700

// St.BoxLayout's "vertical" became "orientation" in GNOME 48.
function vbox(params = {}) {
  const box = new St.BoxLayout(params)
  if (SHELL >= 48) box.orientation = Clutter.Orientation.VERTICAL
  else box.vertical = true
  return box
}
const label = (text, style_class) => {
  const l = new St.Label({ text, style_class, y_align: Clutter.ActorAlign.CENTER })
  l.clutter_text.ellipsize = Pango.EllipsizeMode.END
  return l
}
const fmt = (ms) => {
  const s = Math.max(0, Math.floor((ms || 0) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const shorten = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const artStyle = (file) => (file ? `background-image: url("${GLib.filename_to_uri(file, null)}");` : '')

// ---------- talking to the app ----------

class AppLink {
  constructor() {
    this._session = new Soup.Session({ timeout: 6 })
    this._cancel = new Gio.Cancellable()
    this._conf = null
  }

  _readConf() {
    try {
      const [ok, bytes] = GLib.file_get_contents(CONFIG)
      if (ok) this._conf = JSON.parse(new TextDecoder().decode(bytes))
    } catch { this._conf = null }
    return this._conf
  }

  request(method, path, body, retry = true) {
    const conf = this._conf || this._readConf()
    if (!conf?.port || !conf?.token) return Promise.reject(new Error('closed'))
    return new Promise((resolve, reject) => {
      const msg = Soup.Message.new(method, `http://127.0.0.1:${conf.port}${path}`)
      msg.request_headers.append('X-Topbar-Token', conf.token)
      if (body) msg.set_request_body_from_bytes('application/json', new GLib.Bytes(new TextEncoder().encode(JSON.stringify(body))))
      this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, this._cancel, (session, res) => {
        try {
          const bytes = session.send_and_read_finish(res)
          if (msg.get_status() !== 200) throw new Error(`status ${msg.get_status()}`)
          resolve(JSON.parse(new TextDecoder().decode(bytes.get_data())))
        } catch (e) {
          // The app restarted (new port or token): read the file again once.
          this._conf = null
          if (retry && !this._cancel.is_cancelled()) this.request(method, path, body, false).then(resolve, reject)
          else reject(e)
        }
      })
    })
  }

  destroy() {
    this._cancel.cancel()
    this._session.abort()
  }
}

// ---------- the top-bar button and its popup ----------

const TopbarPlayer = GObject.registerClass(
class TopbarPlayer extends PanelMenu.Button {
  _init() {
    super._init(0.5, 'Aesthetic Player', false)
    this.add_style_class_name('ap-button')
    this._link = new AppLink()
    this._state = { running: false }
    this._stateAt = Date.now()
    this._timers = new Set()
    this._searchSeq = 0
    this._sent = '' // the text of the search on its way
    this._entered = '' // Enter was pressed for this text before its results came

    // In the bar: a note and the song name.
    const bar = new St.BoxLayout({ style_class: 'panel-status-menu-box ap-bar' })
    bar.add_child(new St.Icon({ icon_name: 'audio-x-generic-symbolic', style_class: 'system-status-icon ap-bar-icon' }))
    this._barLabel = label('', 'ap-bar-label')
    this._barLabel.hide()
    bar.add_child(this._barLabel)
    this.add_child(bar)

    // The popup.
    this.menu.actor.add_style_class_name('ap-menu')
    const item = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false, style_class: 'ap-item' })
    const box = vbox({ style_class: 'ap-box', x_expand: true })
    item.add_child(box)
    this.menu.addMenuItem(item)

    // Now playing.
    this._now = new St.BoxLayout({ style_class: 'ap-now', x_expand: true })
    this._art = new St.Bin({ style_class: 'ap-art' })
    this._now.add_child(this._art)
    const info = vbox({ style_class: 'ap-info', x_expand: true, y_align: Clutter.ActorAlign.CENTER })
    this._title = label('', 'ap-title')
    this._artist = label('', 'ap-artist')
    this._device = label('', 'ap-device')
    info.add_child(this._title)
    info.add_child(this._artist)
    info.add_child(this._device)
    this._now.add_child(info)
    box.add_child(this._now)

    // Progress bar with times.
    this._progRow = new St.BoxLayout({ style_class: 'ap-prog-row', x_expand: true })
    this._posLabel = label('0:00', 'ap-time')
    this._durLabel = label('0:00', 'ap-time')
    this._track = new St.Widget({ style_class: 'ap-prog', x_expand: true, y_align: Clutter.ActorAlign.CENTER })
    this._fill = new St.Widget({ style_class: 'ap-prog-fill' })
    this._track.add_child(this._fill)
    this._progRow.add_child(this._posLabel)
    this._progRow.add_child(this._track)
    this._progRow.add_child(this._durLabel)
    box.add_child(this._progRow)

    // Buttons.
    this._controls = new St.BoxLayout({ style_class: 'ap-controls', x_align: Clutter.ActorAlign.CENTER })
    this._prevBtn = this._iconButton('media-skip-backward-symbolic', 'Previous', () => this._cmd('prev'))
    this._playBtn = this._iconButton('media-playback-start-symbolic', 'Play or pause', () => this._cmd('toggle'), 'ap-play')
    this._nextBtn = this._iconButton('media-skip-forward-symbolic', 'Next', () => this._cmd('next'))
    for (const b of [this._prevBtn, this._playBtn, this._nextBtn]) this._controls.add_child(b)
    box.add_child(this._controls)

    // Message line (app closed, not logged in, errors).
    this._message = label('', 'ap-message')
    this._message.clutter_text.line_wrap = true
    this._message.clutter_text.ellipsize = Pango.EllipsizeMode.NONE
    box.add_child(this._message)

    // Search.
    this._entry = new St.Entry({
      style_class: 'ap-search',
      hint_text: 'Search a song…',
      can_focus: true,
      x_expand: true,
      primary_icon: new St.Icon({ icon_name: 'edit-find-symbolic', style_class: 'ap-search-icon' }),
    })
    this._entry.clutter_text.connect('text-changed', () => this._onSearchChanged())
    this._entry.clutter_text.connect('activate', () => this._playFirst())
    box.add_child(this._entry)
    this._results = vbox({ style_class: 'ap-results', x_expand: true })
    box.add_child(this._results)

    // Open the full app.
    this._openBtn = new St.Button({ style_class: 'ap-open', label: 'Open Aesthetic Player', x_align: Clutter.ActorAlign.CENTER, can_focus: true })
    this._openBtn.connect('clicked', () => this._openApp())
    box.add_child(this._openBtn)

    // Hover to open; leave (with an empty search box) to close.
    this.connect('enter-event', () => {
      this._clear('hover')
      if (!this.menu.isOpen) this._later('hover', HOVER_OPEN_MS, () => { if (this.hover && !this.menu.isOpen) { this.menu.open(); this._byHover = true } })
    })
    this.connect('leave-event', () => this._clear('hover'))
    // While the popup is open GNOME closes it on any click outside it, the
    // button included. When hovering opened it, the first click on the button
    // keeps it open instead (a second click closes it, as usual).
    // (Connected before GNOME's own handler, so it runs first.)
    this.menu.actor.connect('captured-event', (_actor, event) => {
      const t = event.type()
      if ((t === Clutter.EventType.BUTTON_PRESS || t === Clutter.EventType.TOUCH_BEGIN) &&
          this._byHover && this.contains(global.stage.get_event_actor(event))) {
        this._byHover = false
        return Clutter.EVENT_STOP
      }
      return Clutter.EVENT_PROPAGATE
    })
    this.menu.connect('open-state-changed', (_m, open) => {
      if (open) {
        this._refresh()
        this._every('tick', 1000, () => this._tick())
        this._every('poll', 1500, () => this._refresh())
        this._every('leave', 150, () => this._checkLeave())
      } else {
        for (const k of ['tick', 'poll', 'leave']) this._clear(k)
        this._byHover = false
        this._entry.set_text('')
      }
    })

    this._render()
    this._refresh()
    this._every('idle', 3000, () => { if (!this.menu.isOpen) this._refresh() })
  }

  _iconButton(icon, name, onClick, extra = '') {
    const b = new St.Button({ style_class: `ap-ctl ${extra}`, can_focus: true, accessible_name: name, child: new St.Icon({ icon_name: icon, style_class: 'ap-ctl-icon' }) })
    b.connect('clicked', onClick)
    return b
  }

  // ----- timers (all removed in destroy) -----
  _later(key, ms, fn) {
    this._clear(key)
    const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { this._timers.delete(key); this[`_t_${key}`] = 0; fn(); return GLib.SOURCE_REMOVE })
    this[`_t_${key}`] = id
    this._timers.add(key)
  }
  _every(key, ms, fn) {
    this._clear(key)
    this[`_t_${key}`] = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { fn(); return GLib.SOURCE_CONTINUE })
    this._timers.add(key)
  }
  _clear(key) {
    if (this[`_t_${key}`]) GLib.source_remove(this[`_t_${key}`])
    this[`_t_${key}`] = 0
    this._timers.delete(key)
  }

  // Close the popup a moment after the pointer leaves it (unless you're searching).
  _checkLeave() {
    const [x, y] = global.get_pointer()
    const inside = (a) => {
      if (!a?.visible) return false
      const [ax, ay] = a.get_transformed_position()
      const [w, h] = a.get_transformed_size()
      return x >= ax && x < ax + w && y >= ay && y < ay + h
    }
    const busy = this._entry.get_text() || Date.now() < (this._holdUntil || 0)
    if (inside(this) || inside(this.menu.actor) || busy) { this._outSince = 0; return }
    if (!this._outSince) this._outSince = Date.now()
    else if (Date.now() - this._outSince > LEAVE_CLOSE_MS) { this._outSince = 0; this.menu.close() }
  }

  // ----- state -----
  // One state request at a time: an app that stops answering would otherwise
  // leave them piling up inside GNOME. One asked for meanwhile runs afterwards.
  async _refresh() {
    if (this._refreshing) { this._again = true; return }
    this._refreshing = true
    let s
    try { s = await this._link.request('GET', '/topbar/state') } catch { s = { running: false } }
    this._refreshing = false
    if (this._destroyed) return
    this._state = s
    this._stateAt = Date.now()
    this._render()
    if (this._again) { this._again = false; this._refresh() }
  }

  _position() {
    const s = this._state
    if (!s.track) return 0
    const p = s.paused ? s.position : s.position + (Date.now() - this._stateAt)
    return Math.min(p || 0, s.track.duration || 0)
  }

  _tick() {
    const s = this._state
    if (!s.track) return
    const pos = this._position()
    this._posLabel.text = fmt(pos)
    const w = this._track.width
    this._fill.set_width(Math.round(w * (s.track.duration ? pos / s.track.duration : 0)))
  }

  _render() {
    const s = this._state
    const t = s.track
    const ready = s.running && s.loggedIn

    // Top bar text.
    if (t) {
      this._barLabel.text = shorten(t.name, 24)
      this._barLabel.show()
    } else this._barLabel.hide()
    this.accessible_name = t ? `Aesthetic Player: ${t.name} by ${t.artists}` : 'Aesthetic Player'

    this._now.visible = Boolean(t)
    this._progRow.visible = Boolean(t)
    this._controls.visible = ready
    this._entry.visible = ready
    this._results.visible = ready && this._results.get_n_children() > 0
    this._openBtn.visible = !s.running ? Boolean(this._appInfo()) : true

    if (t) {
      this._title.text = t.name
      this._artist.text = t.artists
      const elsewhere = s.device && s.device !== 'Aesthetic Player'
      this._device.text = elsewhere ? `Playing on ${s.device}` : ''
      this._device.visible = Boolean(elsewhere)
      this._art.style = artStyle(t.art)
      this._durLabel.text = fmt(t.duration)
      this._playBtn.child.icon_name = s.paused ? 'media-playback-start-symbolic' : 'media-playback-pause-symbolic'
      this._tick()
    }

    let msg = ''
    if (!s.running) msg = this._appInfo() ? 'Aesthetic Player is closed.' : 'Open Aesthetic Player to use this.'
    else if (!s.loggedIn) msg = 'Log in to Spotify in Aesthetic Player first.'
    else if (!t) msg = 'Nothing playing yet. Search for a song below.'
    if (this._error) msg = this._error
    this._message.text = msg
    this._message.visible = Boolean(msg)
  }

  async _cmd(type, extra = {}) {
    this._error = ''
    if (type === 'toggle' && this._state.track) {
      // Show the change straight away; the next update confirms it.
      this._state = { ...this._state, position: this._position(), paused: !this._state.paused }
      this._stateAt = Date.now()
      this._render()
    }
    try {
      const r = await this._link.request('POST', '/topbar/cmd', { type, ...extra })
      if (r && r.ok === false) this._error = r.error || 'That did not work.'
    } catch { this._error = 'Could not reach Aesthetic Player.' }
    if (this._destroyed) return
    this._render()
    this._later('after-cmd', 500, () => this._refresh())
  }

  // ----- search -----
  _onSearchChanged() {
    const q = this._entry.get_text().trim()
    if (q !== this._entered) this._entered = ''
    // An emptied box must not be filled, or played from, by an earlier search.
    if (!q) { this._clear('search'); this._searchSeq++; this._sent = ''; this._showResults([]); return }
    this._later('search', 300, () => this._search(q))
  }

  async _search(q) {
    const seq = ++this._searchSeq
    this._sent = q
    let r
    try { r = await this._link.request('GET', `/topbar/search?q=${encodeURIComponent(q)}`) } catch { r = { ok: false, error: 'Could not reach Aesthetic Player.' } }
    if (this._destroyed || seq !== this._searchSeq) return
    const wanted = this._entered === q && this._entry.get_text().trim() === q
    this._sent = this._entered = ''
    if (r.ok === false) { this._error = r.error; this._showResults([]); this._render(); return }
    this._error = ''
    this._showResults(r.tracks || [], q)
    if (wanted && this._found.length) this._play(this._found[0])
  }

  _showResults(tracks, q) {
    this._results.destroy_all_children()
    this._found = tracks
    this._foundFor = q
    if (q && !tracks.length) this._results.add_child(label('No songs found.', 'ap-empty'))
    for (const t of tracks) {
      const row = new St.BoxLayout({ style_class: 'ap-result-box', x_expand: true })
      const art = new St.Bin({ style_class: 'ap-result-art', style: artStyle(t.art) })
      const text = vbox({ x_expand: true, y_align: Clutter.ActorAlign.CENTER })
      text.add_child(label(t.name, 'ap-result-title'))
      text.add_child(label(t.artists, 'ap-result-artist'))
      row.add_child(art)
      row.add_child(text)
      row.add_child(label(fmt(t.duration), 'ap-result-time'))
      const btn = new St.Button({ style_class: 'ap-result', child: row, x_expand: true, can_focus: true, accessible_name: `Play ${t.name} by ${t.artists}` })
      btn.connect('clicked', () => this._play(t))
      this._results.add_child(btn)
    }
    this._render()
  }

  // Enter plays the first result for the text in the box, searching first if need be.
  _playFirst() {
    const q = this._entry.get_text().trim()
    if (!q) return
    if (q === this._foundFor) { if (this._found.length) this._play(this._found[0]); return }
    this._entered = q
    if (q !== this._sent) { this._clear('search'); this._search(q) }
  }

  _play(t) {
    // The list folds away; stay open a moment so you can see the new song.
    this._holdUntil = Date.now() + 2500
    this._entry.set_text('')
    this._cmd('play', { uri: t.uri, albumUri: t.albumUri })
  }

  // ----- the full app -----
  _appInfo() {
    if (!this._info) this._info = Gio.DesktopAppInfo.new(APP_DESKTOP_ID) || null
    return this._info
  }

  _openApp() {
    this.menu.close()
    if (this._state.running) { this._link.request('POST', '/topbar/cmd', { type: 'show' }).catch(() => {}); return }
    try { this._appInfo()?.launch([], global.create_app_launch_context(0, -1)) } catch (e) { console.error(e) }
    this._later('after-open', 4000, () => this._refresh())
  }

  destroy() {
    this._destroyed = true
    for (const k of [...this._timers]) this._clear(k)
    this._link.destroy()
    super.destroy()
  }
})

export default class AestheticPlayerTopbar extends Extension {
  enable() {
    this._button = new TopbarPlayer()
    Main.panel.addToStatusArea(this.uuid, this._button, 0, 'right')
  }

  disable() {
    this._button?.destroy()
    this._button = null
  }
}
