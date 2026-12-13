// PiP, reader mode, sidebar links and bookmark import
const { dialog } = require('electron');
const fs = require('fs');
const store = require('./features');

const run = (wc, fn) => wc?.executeJavaScript(`(${fn})()`, true).catch(() => null);

const pip = (wc) => run(wc, function () {
  if (document.pictureInPictureElement) return document.exitPictureInPicture();
  const v = [...document.querySelectorAll('video')].filter((x) => x.readyState > 0)
    .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  if (!v) return alert('No video found on this page');
  v.disablePictureInPicture = false;
  return v.requestPictureInPicture();
});

const reader = (wc) => run(wc, function () {
  if (window.__reader) return location.reload();
  const score = new Map();
  for (const p of document.querySelectorAll('p')) score.set(p.parentElement, (score.get(p.parentElement) || 0) + p.innerText.length);
  const best = [...score].sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] < 300) return alert('No article found on this page');
  const art = best[0].cloneNode(true);
  art.querySelectorAll('script,style,iframe,form,button,nav,aside,svg').forEach((e) => e.remove());
  art.querySelectorAll('*').forEach((e) => { e.removeAttribute('style'); e.removeAttribute('class'); e.removeAttribute('id'); });
  const h = document.createElement('h1');
  h.textContent = document.querySelector('h1')?.innerText || document.title;
  const body = document.createElement('body');
  body.dir = getComputedStyle(best[0]).direction;
  body.setAttribute('style', 'max-width:700px;margin:0 auto;padding:40px 20px;background:#f7f3ea;color:#222;font:20px/1.8 Georgia,Tahoma,serif');
  body.append(h, art);
  document.querySelectorAll('style,link[rel=stylesheet]').forEach((e) => e.remove());
  const css = document.createElement('style');
  css.textContent = 'img{max-width:100%;height:auto}';
  document.head.append(css);
  document.body.replaceWith(body);
  window.__reader = true;
});

const SIDEBAR = [
  'https://llgames.ir', 'https://meet.llgames.ir', 'https://web.telegram.org', 'https://web.whatsapp.com',
];

// Firefox and Chrome both export bookmarks as an HTML file
async function importBookmarks(win) {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Bookmarks HTML', extensions: ['html', 'htm'] }] });
  if (r.canceled) return;
  const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const have = new Set(store.data.bookmarks.map((b) => b.url));
  let n = 0;
  for (const [, url, title] of fs.readFileSync(r.filePaths[0], 'utf8').matchAll(/<a\s[^>]*href="(https?:[^"]+)"[^>]*>([^<]*)<\/a>/gi)) {
    const u = decode(url);
    if (have.has(u)) continue;
    have.add(u);
    store.data.bookmarks.push({ url: u, title: decode(title) || u });
    n++;
  }
  store.save();
  dialog.showMessageBox(win, { message: `${n} bookmarks imported` });
}
module.exports = { pip, reader, SIDEBAR, importBookmarks };
