const api = window.downloadsAPI;
const $ = (id) => document.getElementById(id);
const listEl = $('list');
const els = new Map();

const fmt = (b) => {
  if (b == null || isNaN(b)) return '?';
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0;
  while (b >= 1024 && i < 3) { b /= 1024; i++; }
  return (i ? b.toFixed(1) : Math.round(b)) + ' ' + u[i];
};
const fmtTime = (s) => (s >= 3600 ? Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm' : s >= 60 ? Math.floor(s / 60) + 'm ' + Math.round(s % 60) + 's' : Math.round(s) + 's');
const emojiFor = (ext) => ({ '.zip': '🗜', '.rar': '🗜', '.7z': '🗜', '.exe': '⚙', '.msi': '⚙', '.pdf': '📕', '.mp4': '🎬', '.mkv': '🎬', '.webm': '🎬', '.mp3': '🎵', '.wav': '🎵' }[ext] || '📄');

const TEMPLATE = `
  <div class="thumb"></div>
  <div class="info"><div class="name" dir="auto"></div><div class="meta"></div><div class="bar"><i></i></div></div>
  <div class="acts">
    <button data-act="pause">Pause</button>
    <button data-act="resume">Resume</button>
    <button data-act="cancel">Cancel</button>
    <button data-act="open">Open</button>
    <button data-act="show">Show in folder</button>
    <button data-act="remove">Remove</button>
  </div>`;

function fill(el, r) {
  el.dataset.state = r.state;
  el.querySelector('.name').textContent = r.name;

  const key = r.thumb || r.ext;
  if (el._thumbKey !== key) {
    el._thumbKey = key;
    const t = el.querySelector('.thumb');
    t.innerHTML = '';
    if (r.thumb) {
      const img = document.createElement('img');
      img.src = r.thumb;
      img.onerror = () => { t.textContent = emojiFor(r.ext); };
      t.append(img);
    } else t.textContent = emojiFor(r.ext);
  }

  const s = r.state;
  let meta;
  if (s === 'progressing') {
    const left = r.speed > 0 && r.total > 0 ? ' — ' + fmtTime((r.total - r.received) / r.speed) + ' left' : '';
    meta = `${fmt(r.received)} of ${r.total > 0 ? fmt(r.total) : '?'} — ${fmt(r.speed)}/s${left}`;
  } else if (s === 'paused') meta = `Paused — ${fmt(r.received)} of ${r.total > 0 ? fmt(r.total) : '?'}`;
  else if (s === 'completed') meta = `${fmt(r.total || r.received)} — ${r.source}`;
  else if (s === 'cancelled') meta = 'Cancelled';
  else meta = r.canResume ? 'Interrupted — you can resume' : 'Failed';
  el.querySelector('.meta').textContent = meta;

  const bar = el.querySelector('.bar');
  bar.classList.toggle('indeterminate', s === 'progressing' && !(r.total > 0));
  el.querySelector('.bar i').style.width = r.total > 0 ? (r.received / r.total) * 100 + '%' : '';

  const show = {
    pause: s === 'progressing',
    resume: s === 'paused' || (s === 'interrupted' && r.canResume),
    cancel: s === 'progressing' || s === 'paused',
    open: s === 'completed',
    show: s === 'completed',
    remove: true,
  };
  for (const b of el.querySelectorAll('button')) b.hidden = !show[b.dataset.act];
}

function render(list) {
  const seen = new Set();
  list.forEach((r, i) => {
    seen.add(r.id);
    let el = els.get(r.id);
    if (!el) { el = document.createElement('div'); el.className = 'item'; el.dataset.id = r.id; el.innerHTML = TEMPLATE; els.set(r.id, el); }
    fill(el, r);
    if (listEl.children[i] !== el) listEl.insertBefore(el, listEl.children[i] || null);
  });
  for (const [id, el] of els) if (!seen.has(id)) { el.remove(); els.delete(id); }
  $('empty').style.display = list.length ? 'none' : '';
}

listEl.addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const el = b.closest('.item'), id = +el.dataset.id, act = b.dataset.act;
  if (act === 'open') {
    const res = await api.open(id);
    if (res) el.querySelector('.meta').textContent = res === 'missing' ? 'File not found (moved or deleted)' : 'Cannot open file';
  } else if (act === 'resume') {
    if (!(await api.resume(id))) el.querySelector('.meta').textContent = 'Cannot resume this download';
  } else api[act](id);
});

$('clear').onclick = () => api.clear();
$('chooseFolder').onclick = async () => { const c = await api.chooseFolder(); if (c) $('folder').textContent = c.folder; };
$('ask').onchange = (e) => api.setAsk(e.target.checked);

api.onUpdate(render);
(async () => {
  const { list, cfg } = await api.list();
  $('folder').textContent = cfg.folder;
  $('ask').checked = cfg.ask;
  render(list);
})();
