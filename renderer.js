const $ = (id) => document.getElementById(id);
const tabsEl = $('tabs'), address = $('address');
let state = { tabs: [], activeId: null };

let seen = new Set();

function render() {
  tabsEl.innerHTML = '';
  for (const t of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (t.id === state.activeId ? ' active' : '');
    if (!seen.has(t.id)) el.classList.add('enter');
    el.onclick = () => browserAPI.switchTab(t.id);
    el.onauxclick = (e) => { if (e.button === 1) browserAPI.closeTab(t.id); };

    if (t.loading) {
      const d = document.createElement('div'); d.className = 'dot'; el.append(d);
    } else if (t.favicon) {
      const i = document.createElement('img'); i.src = t.favicon; el.append(i);
    }
    const title = document.createElement('span');
    title.className = 'title'; title.textContent = t.title;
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
    $('reload').classList.toggle('loading', !!a.loading);
    if (document.activeElement !== address) {
      const u = a.url.split(/[?#]/)[0];
      address.value = (a.url === 'about:blank' || /newtab\.html$/i.test(u)) ? '' : /downloads\.html$/i.test(u) ? 'llgames://downloads' : a.url;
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

$('downloads').onclick = () => browserAPI.openDownloads();
browserAPI.onDownloadSummary(({ active, percent }) => {
  $('dlPct').textContent = active ? (percent != null ? percent + '%' : '…') : '';
  $('downloads').classList.toggle('dl-active', !!active);
});
