// A PDF made on the device. Each page is a picture, so Greek letters need no font inside the file.
const text = s => Uint8Array.from(s, c => c.charCodeAt(0));
export function makePDF(jpegs, width, height) {
  const parts = [], offsets = []; let size = 0;
  const put = x => { const b = typeof x === 'string' ? text(x) : x; parts.push(b); size += b.length; };
  const object = (...body) => { offsets.push(size); put(`${offsets.length} 0 obj\n`); body.forEach(put); put('\nendobj\n'); };
  const draw = 'q 595 0 0 842 0 0 cm /I Do Q';
  put('%PDF-1.4\n');
  object('<< /Type /Catalog /Pages 2 0 R >>');
  object(`<< /Type /Pages /Count ${jpegs.length} /Kids [${jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  jpegs.forEach((jpeg, i) => {
    const n = 3 + i * 3;
    object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /I ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    object(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream');
    object(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  });
  const start = size;
  put(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  const out = new Uint8Array(size); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
export function wrap(value, max, measure) {
  const out = [];
  for (const row of value.split('\n')) {
    let line = '';
    for (let word of row.split(' ')) {
      if (line && measure(`${line} ${word}`) <= max) { line += ' ' + word; continue; }
      if (line) out.push(line);
      while (measure(word) > max && word.length > 1) { let n = word.length - 1; while (n > 1 && measure(word.slice(0, n)) > max) n--; out.push(word.slice(0, n)); word = word.slice(n); }
      line = word;
    }
    out.push(line);
  }
  return out;
}

// The inventory of the page, as pages of A4. It reads what the page shows, so both always say the same.
const W = 794, H = 1123, SCALE = 2, LEFT = 48, RIGHT = W - 48, TOP = 52, BOTTOM = H - 62;
const BODY = '15px Commissioner, sans-serif', BOLD = '700 15px Commissioner, sans-serif', SMALL = '13px Commissioner, sans-serif', H1 = "30px 'GFS Didot', Georgia, serif", H2 = "23px 'GFS Didot', Georgia, serif";
export function paperPDF(article) {
  const canvas = document.createElement('canvas'); canvas.width = W * SCALE; canvas.height = H * SCALE;
  const c = canvas.getContext('2d'), pages = [[]]; let y = TOP;
  const fold = (value, font, max) => { c.font = font; return wrap(value, max, s => c.measureText(s).width); };
  const put = (value, x, font, color = '#14242b', align = 'left') => pages.at(-1).push([value, x, y, font, color, align]);
  const rule = () => pages.at(-1).push([null, y]);
  const next = () => { pages.push([]); y = TOP; };
  const room = need => { if (y + need > BOTTOM) { next(); return true; } return false; };
  const block = (value, font, height) => { for (const l of fold(value, font, RIGHT - LEFT)) { room(height); y += height; put(l, LEFT, font); } };
  for (const n of article.children) {
    if (n.tagName === 'H2') { block(n.textContent, H1, 38); y += 6; continue; }
    if (n.tagName === 'P') { block(n.textContent, BODY, 21); y += 7; continue; }
    const cells = tr => [...tr.children].map(x => x.textContent), step = 120, columns = n.querySelectorAll('thead th').length - 1, wide = RIGHT - LEFT - columns * step - 10;
    const line = (list, font) => { list.slice(1).forEach((v, i) => put(v, RIGHT - (columns - 1 - i) * step, font, undefined, 'right')); };
    const heads = () => { const list = cells(n.querySelector('thead tr')); y += 20; put(list[0], LEFT, BOLD); line(list, '700 13px Commissioner, sans-serif'); y += 9; rule(); };
    room(130); y += 38; put(n.querySelector('h3').textContent, LEFT, H2); y += 4; heads();
    for (const tr of n.querySelectorAll('tbody tr')) {
      const [first] = tr.children, name = fold(first.querySelector('strong').textContent, BOLD, wide), more = [...first.querySelectorAll('div')].flatMap(d => fold(d.textContent, SMALL, wide)), height = name.length * 20 + more.length * 18 + 16;
      if (height < BOTTOM - TOP - 40 && room(height)) heads();
      name.forEach((l, i) => { if (room(20)) heads(); y += 20; put(l, LEFT, BOLD); if (!i) line(cells(tr), BODY); });
      for (const l of more) { if (room(18)) heads(); y += 18; put(l, LEFT, SMALL, '#52606a'); }
      y += 9; rule();
    }
    if (room(32)) heads(); const total = cells(n.querySelector('tfoot tr')); y += 20; put(total[0], LEFT, BOLD); line(total, BOLD); y += 9; rule();
  }
  const pictures = pages.map((list, i) => {
    c.setTransform(SCALE, 0, 0, SCALE, 0, 0); c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
    for (const [value, x, at, font, color, align] of [...list, [`${i + 1} / ${pages.length}`, W / 2, H - 28, SMALL, '#52606a', 'center']]) {
      if (value === null) { c.fillStyle = '#c6c1b6'; c.fillRect(LEFT, x, RIGHT - LEFT, 1); continue; }
      c.font = font; c.fillStyle = color; c.textAlign = align; c.fillText(value, x, at);
    }
    return text(atob(canvas.toDataURL('image/jpeg', .85).split(',')[1]));
  });
  canvas.width = canvas.height = 0; // Safari keeps the memory of a canvas until it is emptied
  return makePDF(pictures, W * SCALE, H * SCALE);
}
