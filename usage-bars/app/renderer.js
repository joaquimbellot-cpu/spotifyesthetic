const $ = (id) => document.getElementById(id);
let current = null;

function resetText(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d - Date.now() < 20 * 36e5 && d.getDate() === new Date().getDate()) return `Resets at ${time}`;
  if (d - Date.now() < 24 * 36e5) return `Resets at ${time} tomorrow`;
  return `Resets ${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}

function agoText(t) {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return 'Updated just now';
  const m = Math.round(s / 60);
  if (m < 60) return `Updated ${m} min ago`;
  return `Updated ${Math.round(m / 60)} h ago`;
}

function render(s) {
  current = s;
  $('loading').hidden = s.status !== 'loading';
  $('login').hidden = s.status !== 'login';
  $('error').hidden = s.status !== 'error';
  $('errorText').textContent = s.error || '';
  $('stale').hidden = !(s.status === 'ok' && s.error);
  $('stale').textContent = s.error ? `Last refresh failed (${s.error}). Showing the last numbers.` : '';
  $('logout').hidden = s.status === 'login' || s.prefs.sample;
  $('onTop').checked = s.prefs.onTop;
  $('autostart').checked = s.prefs.autostart;
  $('updated').textContent = agoText(s.updatedAt) + (s.prefs.sample ? ' · sample data' : '');

  const box = $('bars');
  box.replaceChildren();
  if (s.status === 'ok' && s.bars.length === 0) {
    box.innerHTML = '<p class="tip">claude.ai answered, but with no limits in it. Your plan may not have any right now.</p>';
  }
  for (const b of s.bars) {
    const row = document.createElement('div');
    row.className = 'row';
    const pct = Math.round(b.pct);
    const level = b.pct >= 90 ? 'bad' : b.pct >= 75 ? 'warn' : '';
    row.innerHTML = `
      <div class="top"><span class="name"></span><span class="pct">${pct}%</span></div>
      <div class="track"><div class="fill ${level}" style="width:${Math.min(100, b.pct)}%"></div></div>
      <div class="reset"></div>`;
    row.querySelector('.name').textContent = b.name;
    row.querySelector('.reset').textContent = resetText(b.resetsAt);
    box.appendChild(row);
  }
}

window.usage.onState(render);

$('refresh').onclick = async () => {
  $('refresh').classList.add('spin');
  try { await window.usage.refresh(); } finally { $('refresh').classList.remove('spin'); }
};
$('retry').onclick = () => $('refresh').click();
$('loginBtn').onclick = () => window.usage.login();
$('linkGo').onclick = async () => {
  const ok = await window.usage.login($('link').value.trim());
  if (!ok) $('link').value = 'That needs to be a claude.ai link';
};
$('logout').onclick = () => window.usage.logout();
$('openPage').onclick = () => window.usage.openSettingsPage();
$('onTop').onchange = (e) => window.usage.setOnTop(e.target.checked);
$('autostart').onchange = (e) => window.usage.setAutostart(e.target.checked);

setInterval(() => { if (current) $('updated').textContent = agoText(current.updatedAt) + (current.prefs.sample ? ' · sample data' : ''); }, 20000);
