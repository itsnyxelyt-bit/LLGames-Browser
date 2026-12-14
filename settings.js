const $ = (id) => document.getElementById(id);
const api = window.settingsAPI;
const save = () => api.set({ engine: $('engine').value, home: $('home').value, sleep: $('sleep').value, adblock: $('adblock').checked });

api.get().then((s) => {
  $('engine').value = s.engine;
  $('home').value = s.home;
  $('sleep').value = s.sleep;
  $('adblock').checked = s.adblock;
  for (const id of ['engine', 'home', 'sleep', 'adblock']) $(id).onchange = save;
});
$('clear').onclick = async () => {
  const what = {};
  for (const id of ['history', 'cookies', 'cache', 'perms']) what[id] = $(id).checked;
  $('msg').textContent = 'Clearing…';
  await api.clear(what);
  $('msg').textContent = 'Done';
};

window.focusAPI.get().then((t) => { $('sites').value = t; });
$('sites').onchange = () => window.focusAPI.set($('sites').value);
