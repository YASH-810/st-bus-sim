// Pictures of the game: save one, or share the result as a card.
const FONT = 'system-ui,"Nirmala UI","Noto Sans Devanagari",sans-serif';
const blob = c => new Promise(ok => c.toBlob(ok, 'image/jpeg', .9));
// Phones get their own share sheet; elsewhere the picture is saved
export async function give(canvas, name, text) {
  const file = new File([await blob(canvas)], name + '.jpg', { type: 'image/jpeg' });
  try { if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return 'Shared'; } } catch (e) { if (e.name === 'AbortError') return ''; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return 'Picture saved';
}
// A copy of the screen. Call it right after drawing: the browser empties the canvas later
export function copy(canvas, w = canvas.width, h = canvas.height) { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), k = Math.max(w / canvas.width, h / canvas.height), W = canvas.width * k, H = canvas.height * k; c.getContext('2d').drawImage(canvas, (w - W) / 2, (h - H) / 2, W, H); return c; }
export function resultCard(photo, { title, route, score, lines }) {
  const c = copy(photo, 1080, 1080), g = c.getContext('2d'), shade = g.createLinearGradient(0, 380, 0, 1080); shade.addColorStop(0, '#14201f00'); shade.addColorStop(.45, '#14201fd8'); shade.addColorStop(1, '#14201f'); g.fillStyle = shade; g.fillRect(0, 380, 1080, 700);
  const put = (t, x, y, size, color, weight = 700) => { g.fillStyle = color; g.font = `${weight} ${size}px ${FONT}`; g.fillText(t, x, y, 1080 - x - 60); }; put(title, 60, 90, 46, '#fff'); put(route, 60, 730, 52, '#ffc93c'); put(`${score}`, 60, 890, 150, '#fff', 800); const w = g.measureText(`${score}`).width; put('/ 100', 80 + w, 890, 52, '#fff'); lines.forEach((t, i) => put(t, 60, 950 + i * 44, 34, '#fff', 500)); return c;
}
