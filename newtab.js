let engine = 'https://www.google.com/search?q=';
window.engineAPI?.get().then((e) => { engine = e; });
const api = window.newtabAPI || {
  getSettings: async () => ({}), setSettings: async () => false, pickWallpaper: async () => null,
};
const $ = (id) => document.getElementById(id);

const DEFAULTS = {
  wallpaper: null,
  dim: 0.1,
  showWidgets: true,
  shortcuts: [
    { name: 'LLGAMES', url: 'https://llgames.ir' },
    { name: 'YouTube', url: 'https://www.youtube.com' },
    { name: 'ChatGPT', url: 'https://chatgpt.com' },
    { name: 'Spotify', url: 'https://open.spotify.com' },
    { name: 'GitHub', url: 'https://github.com' },
    { name: 'Aparat', url: 'https://www.aparat.com' },
  ],
  todos: [],
};
let S = structuredClone(DEFAULTS);
const save = () => api.setSettings(S);

function normalize(input) {
  input = (input || '').trim();
  if (!input) return '';
  if (/^(https?|file|about|chrome):/i.test(input)) return input;
  const host = !/\s/.test(input) && (/^localhost(:\d+)?(\/.*)?$/i.test(input) ||
    /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/.*)?$/.test(input) || /^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(input));
  return host ? 'https://' + input : engine + encodeURIComponent(input);
}
const go = (u) => { if (u) location.href = u; };

/* ---------- appearance ---------- */
const isVideoUrl = (u) => !!u && /\.(mp4|webm|m4v|ogv)$/i.test(u.split('?')[0]);
let shownWallpaper;
function applyWallpaper() {
  if (shownWallpaper === S.wallpaper) return;
  shownWallpaper = S.wallpaper;
  const vid = $('bgVideo'), prev = $('wpPreview');
  prev.innerHTML = '';
  prev.style.backgroundImage = '';
  document.body.style.backgroundImage = '';
  vid.pause(); vid.removeAttribute('src'); vid.load(); vid.hidden = true;
  if (!S.wallpaper) return;
  if (isVideoUrl(S.wallpaper)) {
    vid.src = S.wallpaper; vid.hidden = false; vid.play().catch(() => {});
    const pv = document.createElement('video');
    pv.muted = true; pv.preload = 'metadata'; pv.src = S.wallpaper + '#t=0.1';
    prev.append(pv);
  } else {
    document.body.style.backgroundImage = `url("${S.wallpaper}")`;
    prev.style.backgroundImage = `url("${S.wallpaper}")`;
  }
}
document.addEventListener('visibilitychange', () => {
  const v = $('bgVideo');
  if (v.hidden || !v.getAttribute('src')) return;
  document.hidden ? v.pause() : v.play().catch(() => {});
});

function applyAppearance() {
  applyWallpaper();
  document.documentElement.style.setProperty('--dim', S.dim);
  $('widgets').style.display = S.showWidgets ? '' : 'none';
  $('dim').value = S.dim;
  $('showWidgets').checked = S.showWidgets;
}
async function changeWallpaper() {
  const url = await api.pickWallpaper();
  if (url) { S.wallpaper = url; save(); applyAppearance(); }
}
function resetWallpaper() { S.wallpaper = null; save(); applyAppearance(); }

/* ---------- search ---------- */
$('searchForm').addEventListener('submit', (e) => { e.preventDefault(); go(normalize($('q').value)); });

/* ---------- shortcuts ---------- */
function renderTiles() {
  const box = $('tiles');
  box.innerHTML = '';
  S.shortcuts.forEach((s, i) => {
    const t = document.createElement('div');
    t.className = 'tile';
    t.onclick = () => { if (!document.body.classList.contains('editing')) go(s.url); };
    const ico = document.createElement('div'); ico.className = 'ico';
    let host = '';
    try { host = new URL(s.url).hostname; } catch {}
    const img = document.createElement('img');
    img.src = `https://www.google.com/s2/favicons?domain=${host}&sz=64`;
    img.onerror = () => { img.remove(); const l = document.createElement('span'); l.textContent = (s.name[0] || '?').toUpperCase(); ico.append(l); };
    ico.append(img);
    const name = document.createElement('div'); name.className = 'name'; name.textContent = s.name;
    const rm = document.createElement('button'); rm.className = 'rm'; rm.textContent = '×';
    rm.onclick = (e) => { e.stopPropagation(); S.shortcuts.splice(i, 1); save(); renderTiles(); };
    t.append(ico, name, rm);
    box.append(t);
  });
  if (document.body.classList.contains('editing')) {
    const add = document.createElement('div');
    add.className = 'tile';
    add.innerHTML = '<div class="ico"><span>+</span></div><div class="name">Add</div>';
    add.onclick = () => { $('addName').value = ''; $('addUrl').value = ''; $('addDlg').showModal(); $('addName').focus(); };
    box.append(add);
  }
}
$('addCancel').onclick = () => $('addDlg').close();
$('addOk').onclick = () => {
  const url = normalize($('addUrl').value);
  if (!url || !/^https?:/i.test(url)) return;
  let name = $('addName').value.trim();
  if (!name) { try { name = new URL(url).hostname.replace(/^www\./, ''); } catch { name = url; } }
  S.shortcuts.push({ name, url });
  save(); renderTiles(); $('addDlg').close();
};

/* ---------- world clocks ---------- */
const ZONES = [['Tehran', 'Asia/Tehran'], ['Berlin', 'Europe/Berlin'], ['Sydney', 'Australia/Sydney'], ['New York', 'America/New_York']];
function renderClocks() {
  const now = new Date();
  $('clocks').innerHTML = ZONES.map(([city, tz]) => {
    const time = now.toLocaleTimeString('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
    const off = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' })
      .formatToParts(now).find((p) => p.type === 'timeZoneName')?.value || '';
    return `<div class="clock"><div>${city}<small>${off}</small></div><div class="t">${time}</div></div>`;
  }).join('');
}

/* ---------- focus timer ---------- */
let mode = 'focus', seconds = 25 * 60, endAt = 0, tick = null;
const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
function showTime() { $('time').textContent = fmt(seconds); }
function stopTimer() { clearInterval(tick); tick = null; $('playBtn').textContent = '▶'; }
function startTimer() {
  endAt = Date.now() + seconds * 1000;
  $('playBtn').textContent = '❚❚';
  tick = setInterval(() => {
    seconds = Math.max(0, Math.round((endAt - Date.now()) / 1000));
    showTime();
    if (seconds === 0) { stopTimer(); $('time').textContent = 'Done!'; }
  }, 250);
}
$('playBtn').onclick = () => { if (tick) stopTimer(); else { if (seconds === 0) seconds = mode === 'focus' ? 1500 : 300; startTimer(); } };
$('plus').onclick = () => { if (!tick) { seconds += 300; showTime(); } };
$('minus').onclick = () => { if (!tick) { seconds = Math.max(60, seconds - 300); showTime(); } };
function setMode(m) {
  mode = m; stopTimer(); seconds = m === 'focus' ? 1500 : 300; showTime();
  $('modeFocus').classList.toggle('on', m === 'focus');
  $('modeBreak').classList.toggle('on', m === 'break');
}
$('modeFocus').onclick = () => setMode('focus');
$('modeBreak').onclick = () => setMode('break');

/* ---------- checklist ---------- */
function renderTodos() {
  const ul = $('todoList');
  ul.innerHTML = '';
  S.todos.forEach((t, i) => {
    const li = document.createElement('li');
    li.className = t.done ? 'done' : '';
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = t.done;
    cb.onchange = () => { t.done = cb.checked; save(); renderTodos(); };
    const sp = document.createElement('span'); sp.dir = 'auto'; sp.textContent = t.text;
    const del = document.createElement('button'); del.textContent = '×';
    del.onclick = () => { S.todos.splice(i, 1); save(); renderTodos(); };
    li.append(cb, sp, del);
    ul.append(li);
  });
}
$('todoForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('todoInput').value.trim();
  if (!v) return;
  S.todos.push({ text: v, done: false });
  $('todoInput').value = '';
  save(); renderTodos();
});

/* ---------- weather (Tehran, Open-Meteo) ---------- */
async function loadWeather() {
  try {
    const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=35.69&longitude=51.39&current=temperature_2m&daily=temperature_2m_max,temperature_2m_min&timezone=auto');
    const d = await r.json();
    $('weather').innerHTML = `<div class="city">Tehran</div><div class="temp">${Math.round(d.current.temperature_2m)}°C</div>` +
      `<div class="range">↑${Math.round(d.daily.temperature_2m_max[0])}° ↓${Math.round(d.daily.temperature_2m_min[0])}°</div>`;
  } catch { $('weather').style.display = 'none'; }
}

/* ---------- customize panel ---------- */
$('customizeBtn').onclick = () => { $('panel').hidden = !$('panel').hidden; };
$('setWp').onclick = changeWallpaper;
$('panelWp').onclick = changeWallpaper;
$('resetWp').onclick = resetWallpaper;
$('panelReset').onclick = resetWallpaper;
$('dim').oninput = (e) => { S.dim = +e.target.value; applyAppearance(); };
$('dim').onchange = save;
$('showWidgets').onchange = (e) => { S.showWidgets = e.target.checked; save(); applyAppearance(); };
$('editTiles').onchange = (e) => { document.body.classList.toggle('editing', e.target.checked); renderTiles(); };

/* ---------- init ---------- */
(async () => {
  const saved = await api.getSettings();
  S = { ...structuredClone(DEFAULTS), ...saved };
  applyAppearance(); renderTiles(); renderTodos(); showTime();
  renderClocks(); setInterval(renderClocks, 15000);
  loadWeather();
})();
