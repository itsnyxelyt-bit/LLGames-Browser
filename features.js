// Saved data (history, bookmarks, session, theme) + a small ad blocker
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const file = () => path.join(app.getPath('userData'), 'browser-data.json');
const data = { history: [], bookmarks: [], session: null, theme: '#2a2c36', perms: {}, settings: { engine: 'google', home: '', sleep: 10, adblock: true } };
const ENGINES = { google: 'https://www.google.com/search?q=', bing: 'https://www.bing.com/search?q=', duckduckgo: 'https://duckduckgo.com/?q=' };
let timer;
const flush = () => { clearTimeout(timer); try { fs.writeFileSync(file(), JSON.stringify(data)); } catch {} };
const save = () => { clearTimeout(timer); timer = setTimeout(flush, 1000); };
const load = () => { try { const saved = JSON.parse(fs.readFileSync(file(), 'utf8')); Object.assign(data, saved, { settings: { ...data.settings, ...saved.settings } }); } catch {} };

function visit(url, title) {
  if (!/^https?:/i.test(url)) return;
  const old = data.history.find((h) => h.url === url);
  data.history = data.history.filter((h) => h.url !== url);
  data.history.unshift({ url, title: title || old?.title || url, n: (old?.n || 0) + 1 });
  data.history.length = Math.min(data.history.length, 2000);
  save();
}
const strip = (u) => u.replace(/^https?:\/\/(www\.)?/i, '');
function suggest(text) {
  const q = String(text).toLowerCase();
  if (!q) return '';
  const hit = [...data.bookmarks, ...[...data.history].sort((a, b) => b.n - a.n)]
    .find((h) => strip(h.url).toLowerCase().startsWith(q));
  return hit ? strip(hit.url) : '';
}

const ADS = ['doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adservice.google.com',
  'adnxs.com', 'taboola.com', 'outbrain.com', 'criteo.com', 'popads.net', 'propellerads.com', 'amazon-adsystem.com'];
const focus = { until: 0 };
const inFocusList = (host) => Date.now() < focus.until && (data.focusSites || []).some((s) => host === s || host.endsWith('.' + s));
function blockAds(ses) {
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => {
    const host = new URL(d.url).hostname;
    if (d.resourceType === 'mainFrame' && inFocusList(host)) return cb({ cancel: true });
    cb({ cancel: data.settings.adblock && d.resourceType !== 'mainFrame' && ADS.some((a) => host === a || host.endsWith('.' + a)) });
  });
}
module.exports = { focus, inFocusList, ENGINES, data, save, flush, load, visit, suggest, blockAds };
