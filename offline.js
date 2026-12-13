const c = document.getElementById('c');
const g = c.getContext('2d');
const target = new URLSearchParams(location.search).get('u') || '';
let x = 300, dir = 0, rocks = [], score = 0, best = 0, over = false;

const retry = () => { if (/^https?:/i.test(target)) location.replace(target); };
document.getElementById('retry').onclick = retry;
addEventListener('online', retry);
const restart = () => { if (over) { rocks = []; score = 0; over = false; } };
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') dir = -1;
  if (e.key === 'ArrowRight') dir = 1;
  if (e.key === ' ') restart();
});
addEventListener('keyup', () => { dir = 0; });
c.onmousemove = (e) => { x = (e.offsetX * c.width) / c.clientWidth; };
c.onclick = restart;

function frame() {
  if (!over) {
    score++;
    x = Math.max(15, Math.min(585, x + dir * 6));
    if (Math.random() < 0.03 + score / 100000) rocks.push({ x: Math.random() * 600, y: -20, r: 8 + Math.random() * 14 });
    for (const r of rocks) {
      r.y += 3 + score / 900;
      if (Math.hypot(r.x - x, r.y - 325) < r.r + 11) { over = true; best = Math.max(best, score); }
    }
    rocks = rocks.filter((r) => r.y < 390);
  }
  g.clearRect(0, 0, 600, 360);
  g.fillStyle = '#8f7bff';
  g.beginPath(); g.moveTo(x, 308); g.lineTo(x - 14, 340); g.lineTo(x + 14, 340); g.fill();
  g.fillStyle = '#b9674a';
  for (const r of rocks) { g.beginPath(); g.arc(r.x, r.y, r.r, 0, 7); g.fill(); }
  g.fillStyle = '#fff';
  g.font = '16px Tahoma';
  g.textAlign = 'left';
  g.fillText(`${score}  |  ${best}`, 12, 24);
  if (over) { g.textAlign = 'center'; g.fillText('باختی! برای شروع دوباره کلیک کن', 300, 180); }
  requestAnimationFrame(frame);
}
frame();
