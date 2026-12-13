const $ = (id) => document.getElementById(id);
const tabsEl = $('tabs'), address = $('address');
let state = { tabs: [], activeId: null };

let seen = new Set();

function render() {
  tabsEl.innerHTML = '';
  for (const t of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (t.id === state.activeId ? ' active' : '');
    if (t.private) el.classList.add('private');
    if (!seen.has(t.id)) el.classList.add('enter');
    if (t.pinned) { el.classList.add('pinned'); el.title = t.title; }
    el.draggable = true;
    el.ondragstart = (e) => e.dataTransfer.setData('tab', String(t.id));
    el.ondragover = (e) => e.preventDefault();
    el.ondrop = (e) => { e.preventDefault(); browserAPI.moveTab(Number(e.dataTransfer.getData('tab')), t.id); };
    el.oncontextmenu = (e) => { e.preventDefault(); browserAPI.tabMenu(t.id); };
    el.onclick = () => browserAPI.switchTab(t.id);
    el.onauxclick = (e) => { if (e.button === 1) browserAPI.closeTab(t.id); };

    if (t.loading) {
      const d = document.createElement('div'); d.className = 'dot'; el.append(d);
    } else if (t.favicon) {
      const i = document.createElement('img'); i.src = t.favicon; el.append(i);
    }
    const title = document.createElement('span');
    title.className = 'title'; title.textContent = (t.private ? '🕶 ' : '') + t.title;
    const close = document.createElement('button');
    close.className = 'close'; close.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    close.onclick = (e) => { e.stopPropagation(); browserAPI.closeTab(t.id); };
    el.append(title, close);
    tabsEl.append(el);
  }
  seen = new Set(state.tabs.map((t) => t.id));
  const a = state.tabs.find((t) => t.id === state.activeId);
  if (a) {
    $('back').disabled = !a.canGoBack;
    $('forward').disabled = !a.canGoForward;
    $('star').classList.toggle('on', !!a.bookmarked);
    $('reload').classList.toggle('loading', !!a.loading);
    if (document.activeElement !== address) {
      const u = a.url.split(/[?#]/)[0];
      address.value = (a.url === 'about:blank' || /newtab\.html$/i.test(u)) ? '' : /downloads\.html$/i.test(u) ? 'llgames://downloads' : /settings\.html$/i.test(u) ? 'llgames://settings' : a.url;
    }
  }
}

browserAPI.onState((s) => { state = s; render(); });
browserAPI.onFocusAddress(() => { address.focus(); address.select(); });

$('newtab').onclick = () => browserAPI.newTab();
$('back').onclick = () => browserAPI.back();
$('forward').onclick = () => browserAPI.forward();
$('reload').onclick = () => browserAPI.reload();
$('home').onclick = () => browserAPI.home();
address.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { browserAPI.navigate(address.value); address.blur(); }
  if (e.key === 'Escape') { address.blur(); render(); }
});
address.addEventListener('focus', () => address.select());

$('star').onclick = () => browserAPI.bookmark();
$('menu').onclick = () => browserAPI.menu();

// Inline address completion from history and bookmarks
address.addEventListener('input', async (e) => {
  if (e.inputType !== 'insertText') return;
  const typed = address.value;
  const full = await browserAPI.suggest(typed);
  if (!full || address.value !== typed) return;
  address.value = typed + full.slice(typed.length);
  address.setSelectionRange(typed.length, full.length);
});

const findbar = $('findbar'), findInput = $('findInput');
browserAPI.onFind((open) => {
  findbar.hidden = !open;
  if (open) { findInput.focus(); findInput.select(); }
});
findInput.addEventListener('input', () => browserAPI.find(findInput.value, true, false));
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') browserAPI.find(findInput.value, !e.shiftKey, true);
  if (e.key === 'Escape') browserAPI.findClose();
});
browserAPI.onTheme((c) => { $('toolbar').style.background = c; });

$('downloads').onclick = () => browserAPI.openDownloads();
browserAPI.onDownloadSummary(({ active, percent }) => {
  $('dlPct').textContent = active ? (percent != null ? percent + '%' : '…') : '';
  $('downloads').classList.toggle('dl-active', !!active);
});
