const list = document.getElementById('list');
let items = [];
const save = () => window.bookmarksAPI.set(items);

function render() {
  list.replaceChildren(...items.map((b, i) => {
    const row = document.createElement('div');
    row.className = 'row';
    for (const [key, cls, hint] of [['title', 't', 'Title'], ['url', 'u', 'Address'], ['folder', 'f', 'Folder']]) {
      const input = document.createElement('input');
      input.className = cls;
      input.placeholder = hint;
      input.value = b[key] || '';
      input.onchange = () => { b[key] = input.value; save(); };
      row.append(input);
    }
    const del = document.createElement('button');
    del.textContent = 'Delete';
    del.onclick = () => { items.splice(i, 1); save(); render(); };
    row.append(del);
    return row;
  }));
  if (!items.length) list.textContent = 'No bookmarks yet.';
}
window.bookmarksAPI.get().then((b) => { items = b; render(); });
