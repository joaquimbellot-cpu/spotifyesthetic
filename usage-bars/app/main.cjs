// Usage Bars: shows the same limit bars as claude.ai → Settings → Usage.
//
// How it gets the numbers: you log in to claude.ai once inside this app (the login is
// kept in the app's own private storage, nothing is sent anywhere else). A hidden
// claude.ai page then asks claude.ai for /api/organizations/<your org>/usage, which is
// what the Settings → Usage page itself uses. That address is not an official API, so a
// claude.ai update can break this until it is fixed.

const { app, BrowserWindow, Tray, Menu, nativeImage, Notification, session, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const BASE = 'https://claude.ai';
const PARTITION = 'persist:claude';
const REFRESH_MS = 2 * 60 * 1000;
const ALERTS = [75, 90, 100];
const SAMPLE = process.env.USAGE_BARS_SAMPLE === '1';

// claude.ai sometimes refuses browsers that call themselves "Electron": look like plain Chrome.
app.userAgentFallback = app.userAgentFallback
  .replace(/ Electron\/\S+/, '')
  .replace(new RegExp(` ${app.getName()}\\/\\S+`), '');

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let fetcher = null;
let loginWin = null;
let tray = null;
let timer = null;
let busy = false;
let state = { status: 'loading', usage: null, updatedAt: null, error: null };

const prefsFile = () => path.join(app.getPath('userData'), 'prefs.json');
function loadPrefs() {
  try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch { return {}; }
}
let prefs = { onTop: false, alerted: {}, ...loadPrefs() };
function savePrefs() {
  try { fs.writeFileSync(prefsFile(), JSON.stringify(prefs)); } catch {}
}

const claudeSession = () => session.fromPartition(PARTITION);

// ---------- Getting the numbers ----------

function ensureFetcher() {
  if (fetcher && !fetcher.isDestroyed()) return fetcher;
  fetcher = new BrowserWindow({
    show: false,
    webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true },
  });
  fetcher.webContents.setAudioMuted(true);
  fetcher.loadURL(BASE + '/');
  return fetcher;
}

function waitForLoad(wc) {
  if (!wc.isLoading()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); resolve(); };
    const t = setTimeout(done, 30000);
    wc.once('did-finish-load', done);
    wc.once('did-fail-load', done);
  });
}

async function orgFromCookie() {
  const cookies = await claudeSession().cookies.get({ url: BASE, name: 'lastActiveOrg' });
  const raw = cookies[0] ? decodeURIComponent(cookies[0].value) : '';
  const m = raw.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return m ? m[0] : null;
}

async function hasLogin() {
  const cookies = await claudeSession().cookies.get({ url: BASE, name: 'sessionKey' });
  return cookies.length > 0;
}

// Runs inside the hidden claude.ai page, so the request looks exactly like the Settings page's own.
const PAGE_SCRIPT = (org) => `(async () => {
  const get = async (p) => {
    const r = await fetch(p, { credentials: 'include', headers: { accept: 'application/json' } });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, json };
  };
  let org = ${JSON.stringify(org)};
  if (!org) {
    const o = await get('/api/organizations');
    if (o.status !== 200 || !Array.isArray(o.json)) return { step: 'orgs', status: o.status };
    const pick = o.json.find((x) => (x.capabilities || []).includes('chat')) || o.json[0];
    if (!pick) return { step: 'orgs', status: 404 };
    org = pick.uuid;
  }
  const u = await get('/api/organizations/' + org + '/usage');
  return { step: 'usage', status: u.status, json: u.json };
})()`;

async function refresh() {
  if (SAMPLE) return setState({ status: 'ok', usage: sampleUsage(), updatedAt: Date.now(), error: null });
  if (busy) return;
  busy = true;
  try {
    if (!(await hasLogin())) return setState({ status: 'login', usage: null, error: null });
    const f = ensureFetcher();
    await waitForLoad(f.webContents);
    const res = await f.webContents.executeJavaScript(PAGE_SCRIPT(await orgFromCookie()), true);
    if (res.status === 401 || res.status === 403) {
      // Logged out, or claude.ai's bot check got in the way: reload the page once and ask again.
      f.loadURL(BASE + '/');
      await waitForLoad(f.webContents);
      const again = await f.webContents.executeJavaScript(PAGE_SCRIPT(await orgFromCookie()), true);
      if (again.status === 200 && again.json) return gotUsage(again.json);
      return setState({ status: 'login', usage: null, error: null });
    }
    if (res.status === 200 && res.json) return gotUsage(res.json);
    setState({ ...state, status: state.usage ? 'ok' : 'error', error: `claude.ai answered ${res.status} (${res.step})` });
  } catch (e) {
    setState({ ...state, status: state.usage ? 'ok' : 'error', error: String(e.message || e) });
  } finally {
    busy = false;
  }
}

function gotUsage(json) {
  setState({ status: 'ok', usage: json, updatedAt: Date.now(), error: null });
  checkAlerts(json);
}

// ---------- Turning the answer into bars ----------

const NAMES = { five_hour: '5-hour limit', seven_day: 'Weekly · all models' };
function bars(usage) {
  if (!usage) return [];
  const out = [];
  for (const [key, v] of Object.entries(usage)) {
    if (!v || typeof v !== 'object' || typeof v.utilization !== 'number') continue;
    if (key === 'extra_usage') continue;
    if (/oauth/.test(key)) continue; // a background bucket for connected apps, not shown on claude.ai
    let name = NAMES[key];
    if (!name) {
      const m = key.match(/^seven_day_(.+)$/);
      if (!m) continue;
      name = 'Weekly · ' + m[1].replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    }
    out.push({ key, name, pct: Math.max(0, v.utilization), resetsAt: v.resets_at || null });
  }
  const order = (k) => (k === 'five_hour' ? 0 : k === 'seven_day' ? 1 : 2);
  return out.sort((a, b) => order(a.key) - order(b.key) || a.name.localeCompare(b.name));
}

function checkAlerts(usage) {
  for (const b of bars(usage)) {
    for (const level of ALERTS) {
      const id = `${b.key}|${b.resetsAt}|${level}`;
      if (b.pct >= level && !prefs.alerted[id]) {
        prefs.alerted[id] = Date.now();
        if (Notification.isSupported()) {
          new Notification({
            title: level >= 100 ? `${b.name}: limit reached` : `${b.name}: ${Math.round(b.pct)}% used`,
            body: b.resetsAt ? `Resets ${new Date(b.resetsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : '',
          }).show();
        }
      }
    }
  }
  // Forget alerts older than two weeks.
  const cutoff = Date.now() - 14 * 864e5;
  for (const [id, t] of Object.entries(prefs.alerted)) if (t < cutoff) delete prefs.alerted[id];
  savePrefs();
}

function setState(next) {
  state = next;
  if (win && !win.isDestroyed()) win.webContents.send('state', { ...state, bars: bars(state.usage), prefs: publicPrefs() });
  updateTray();
}

const publicPrefs = () => ({ onTop: !!prefs.onTop, autostart: autostartOn(), sample: SAMPLE });

// ---------- Logging in ----------

function openLogin(url) {
  if (loginWin && !loginWin.isDestroyed()) {
    if (url) loginWin.loadURL(url);
    return loginWin.focus();
  }
  loginWin = new BrowserWindow({
    width: 480,
    height: 720,
    title: 'Log in to Claude',
    autoHideMenuBar: true,
    webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true },
  });
  loginWin.webContents.setWindowOpenHandler(() => ({ action: 'allow' }));
  loginWin.loadURL(url || BASE + '/login');
  const check = setInterval(async () => {
    if (!loginWin || loginWin.isDestroyed()) return clearInterval(check);
    const here = loginWin.webContents.getURL();
    if ((await hasLogin()) && !/\/login|\/magic-link|\/onboarding/.test(here)) {
      clearInterval(check);
      loginWin.close();
      if (fetcher && !fetcher.isDestroyed()) fetcher.loadURL(BASE + '/');
      setState({ ...state, status: 'loading' });
      refresh();
    }
  }, 1500);
  loginWin.on('closed', () => { clearInterval(check); loginWin = null; });
}

async function logout() {
  await claudeSession().clearStorageData();
  if (fetcher && !fetcher.isDestroyed()) fetcher.destroy();
  fetcher = null;
  setState({ status: 'login', usage: null, updatedAt: null, error: null });
}

// ---------- Start when I log in (Linux) ----------

const autostartFile = () => path.join(os.homedir(), '.config', 'autostart', 'usage-bars.desktop');
function autostartOn() {
  if (process.platform !== 'linux') return app.getLoginItemSettings().openAtLogin;
  return fs.existsSync(autostartFile());
}
function setAutostart(on) {
  if (process.platform !== 'linux') return app.setLoginItemSettings({ openAtLogin: on });
  if (!on) return fs.rmSync(autostartFile(), { force: true });
  const exe = process.env.APPIMAGE || process.execPath;
  fs.mkdirSync(path.dirname(autostartFile()), { recursive: true });
  fs.writeFileSync(autostartFile(), [
    '[Desktop Entry]', 'Type=Application', 'Name=Usage Bars',
    `Exec="${exe}" --hidden`, 'X-GNOME-Autostart-enabled=true', '',
  ].join('\n'));
}

// ---------- Windows and tray ----------

function createWindow(show = true) {
  win = new BrowserWindow({
    width: 380,
    height: 400,
    minWidth: 300,
    minHeight: 260,
    show: false,
    title: 'Usage Bars',
    backgroundColor: '#141413',
    autoHideMenuBar: true,
    alwaysOnTop: !!prefs.onTop,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => { if (show) win.show(); });
  win.webContents.on('did-finish-load', () => setState(state));
  win.on('focus', () => { if (state.updatedAt && Date.now() - state.updatedAt > 30000) refresh(); });
  win.on('closed', () => { win = null; if (!tray) app.quit(); });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

function showWindow() {
  if (!win) createWindow();
  else { win.show(); win.focus(); }
}

function updateTray() {
  if (!tray) return;
  const list = bars(state.usage);
  const lines = list.length
    ? list.map((b) => ({ label: `${b.name}: ${Math.round(b.pct)}%`, enabled: false }))
    : [{ label: state.status === 'login' ? 'Not logged in' : 'Loading…', enabled: false }];
  tray.setToolTip(list.map((b) => `${b.name}: ${Math.round(b.pct)}%`).join('\n') || 'Usage Bars');
  tray.setContextMenu(Menu.buildFromTemplate([
    ...lines,
    { type: 'separator' },
    { label: 'Show window', click: showWindow },
    { label: 'Refresh now', click: refresh },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

app.on('second-instance', showWindow);

app.whenReady().then(() => {
  ipcMain.handle('refresh', () => refresh());
  ipcMain.handle('login', (_e, url) => {
    if (url && !/^https:\/\/([a-z0-9-]+\.)*claude\.ai\//i.test(url)) return false;
    openLogin(url || null);
    return true;
  });
  ipcMain.handle('logout', () => logout());
  ipcMain.handle('set-on-top', (_e, on) => {
    prefs.onTop = !!on; savePrefs();
    if (win) win.setAlwaysOnTop(prefs.onTop);
    setState(state);
  });
  ipcMain.handle('set-autostart', (_e, on) => { setAutostart(!!on); setState(state); });
  ipcMain.handle('open-settings-page', () => shell.openExternal(BASE + '/settings/usage'));

  try {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')));
    tray.on('click', showWindow);
  } catch { tray = null; }

  createWindow(!process.argv.includes('--hidden') || !tray);
  refresh();
  timer = setInterval(refresh, REFRESH_MS);
});

// Closing the window keeps the app in the tray when there is one (see createWindow).
app.on('window-all-closed', () => {});
app.on('before-quit', () => { clearInterval(timer); if (fetcher && !fetcher.isDestroyed()) fetcher.destroy(); });

// ---------- Sample data for testing without an account ----------

function sampleUsage() {
  const now = Date.now();
  return {
    five_hour: { utilization: 7, resets_at: new Date(now + 2.5 * 36e5).toISOString() },
    seven_day: { utilization: 9, resets_at: new Date(now + 3.6 * 864e5).toISOString() },
    seven_day_fable: { utilization: 10, resets_at: new Date(now + 3.6 * 864e5).toISOString() },
    seven_day_oauth_apps: null,
    extra_usage: { is_enabled: false },
  };
}
