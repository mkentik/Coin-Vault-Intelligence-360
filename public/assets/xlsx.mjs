// Reads the first sheet of an Excel file (.xlsx) on the device: a ZIP file with XML inside. Formulas are not run, only the results that
// the file holds are read. The rows go through the same checks as a CSV.
const MAX_OUT = 40e6, MAX_ROWS = 10000, MAX_COLUMNS = 100;
const fail = (el, en) => { throw Object.assign(new Error(el), {en}); };
const unreadable = () => fail('Το αρχείο Excel δεν διαβάζεται. Αποθήκευσέ το ξανά ως .xlsx ή ως CSV.', 'The Excel file cannot be read. Save it again as .xlsx or as CSV.');
const starts = (b, ...sig) => sig.every((x, i) => b[i] === x), OLD = [0xd0, 0xcf, 0x11, 0xe0];
export const isXLSX = b => starts(b, 0x50, 0x4b, 3, 4) || starts(b, ...OLD); // the second kind only gets a clear message

function entries(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Map();
  let end = b.length - 22; while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) unreadable();
  for (let n = v.getUint16(end + 10, true), at = v.getUint32(end + 16, true); n--;) {
    if (v.getUint32(at, true) !== 0x02014b50) unreadable();
    const name = v.getUint16(at + 28, true), head = v.getUint32(at + 42, true);
    out.set(new TextDecoder().decode(b.subarray(at + 46, at + 46 + name)), {method: v.getUint16(at + 10, true), start: head + 30 + v.getUint16(head + 26, true) + v.getUint16(head + 28, true), size: v.getUint32(at + 20, true)});
    at += 46 + name + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}
// A small file can unpack to a very large one, so the size is counted while it unpacks.
async function open(b, e, budget) {
  if (!e) return '';
  const raw = b.subarray(e.start, e.start + e.size);
  if (e.method !== 0 && e.method !== 8) unreadable();
  if (e.method === 8 && typeof DecompressionStream === 'undefined') fail('Αυτός ο browser δεν διαβάζει αρχεία Excel. Αποθήκευσέ το ως CSV.', 'This browser cannot read Excel files. Save it as CSV.');
  const stream = new Blob([raw]).stream(), reader = (e.method ? stream.pipeThrough(new DecompressionStream('deflate-raw')) : stream).getReader(), decoder = new TextDecoder(); let text = '';
  for (;;) {
    const {done, value} = await reader.read(); if (done) return text + decoder.decode();
    if ((budget.left -= value.length) < 0) { reader.cancel().catch(() => {}); fail('Το αρχείο Excel είναι πολύ μεγάλο. Χώρισέ το σε μικρότερα.', 'The Excel file is too large. Split it into smaller ones.'); }
    text += decoder.decode(value, {stream: true});
  }
}
// The XML of a spreadsheet is flat and written by a program: names of tags, with or without a prefix, are enough.
const NAMES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
const plain = s => s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => { const n = hex ? parseInt(hex, 16) : Number(dec); return name ? NAMES[name] ?? all : n < 0x110000 ? String.fromCodePoint(n) : ''; });
const tags = (xml, name) => xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}\\s*>)`, 'g'));
const attr = (s, name) => { const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(s); return m && plain(m[1]); };
const words = xml => [...tags(xml.replace(/<(?:\w+:)?rPh[\s>][\s\S]*?<\/(?:\w+:)?rPh>/g, ''), 't')].map(m => plain(m[2] ?? '')).join('').replace(/_x000D_/g, '').replace(/\r\n?/g, '\n');
const inside = (xml, name) => [...tags(xml, name)][0]?.[2] ?? '';

// Which cell styles show a date.
function dateStyles(xml) {
  const custom = new Set([...tags(xml, 'numFmt')].filter(m => /[dmy]/i.test((attr(m[1], 'formatCode') ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))).map(m => attr(m[1], 'numFmtId')));
  return [...tags(inside(xml, 'cellXfs'), 'xf')].map(m => { const id = attr(m[1], 'numFmtId') ?? '0'; return custom.has(id) || (id >= 14 && id <= 17) || id === '22'; });
}
const dateOf = (n, from1904) => { const t = new Date((from1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)) + Math.floor(n) * 864e5); return Number.isNaN(+t) || t.getUTCFullYear() > 9999 || (!from1904 && n < 61) ? String(n) : t.toISOString().slice(0, 10); };
const columnOf = ref => { let n = 0; for (const c of /^[A-Z]+/.exec(ref ?? '')?.[0] ?? '') n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };

// {headers, rows} like the CSV reader. numeric: which cells are real numbers, so 33.333 there is not a thousand. at: the row numbers of the file.
export async function readXLSX(b) {
  if (starts(b, ...OLD)) fail('Το αρχείο είναι παλιό Excel (.xls) ή έχει κωδικό. Αποθήκευσέ το ως .xlsx ή CSV, χωρίς κωδικό.', 'The file is an old Excel file (.xls) or has a password. Save it as .xlsx or CSV, without a password.');
  try { return await read(b); } catch (e) { if (e.en) throw e; return unreadable(); }
}
async function read(b) {
  const files = entries(b), budget = {left: MAX_OUT}, get = name => open(b, files.get(name), budget);
  const main = await get('xl/workbook.xml'), sheets = [...tags(main, 'sheet')], first = sheets.find(m => !/hidden/i.test(attr(m[1], 'state') ?? '')) ?? sheets[0]; if (!first) unreadable();
  const link = [...tags(await get('xl/_rels/workbook.xml.rels'), 'Relationship')].find(m => attr(m[1], 'Id') === attr(first[1], '\\w+:id')), target = link && attr(link[1], 'Target'), path = target?.startsWith('/') ? target.slice(1) : 'xl/' + target;
  if (!files.has(path)) unreadable();
  const from1904 = /^(1|true)$/.test(attr([...tags(main, 'workbookPr')][0]?.[1] ?? '', 'date1904') ?? ''), dates = dateStyles(await get('xl/styles.xml')), shared = [...tags(await get('xl/sharedStrings.xml'), 'si')].map(m => words(m[2] ?? ''));
  const value = (a, body) => {
    const type = attr(a, 't') ?? 'n', v = [...tags(body, 'v')][0], raw = plain(v?.[2] ?? '');
    if (type === 'inlineStr') return [words(body)]; if (!v) return [/<(?:\w+:)?f[\s/>]/.test(body) ? '#N/A' : '']; // a formula that was never calculated is not an empty cell
    if (type === 's') return [shared[raw] ?? '']; if (type === 'b') return [raw === '1' ? 'TRUE' : 'FALSE']; if (type !== 'n') return [raw.slice(0, type === 'd' ? 10 : undefined)];
    const n = Number(raw); if (raw === '' || !Number.isFinite(n)) return [raw];
    return dates[attr(a, 's') ?? 0] ? [dateOf(n, from1904)] : [String(Number(n.toPrecision(15))), true]; // 15 digits, as Excel shows
  };
  const table = []; let no = 0;
  for (const [, a, body] of tags(inside(await get(path), 'sheetData'), 'row')) {
    no = Number(attr(a, 'r') ?? no + 1); const cells = [], real = []; let column = -1;
    for (const [, c, inner] of tags(body ?? '', 'c')) {
      column = attr(c, 'r') ? columnOf(attr(c, 'r')) : column + 1; const [text, number] = value(c, inner ?? ''); if (!text.trim()) continue;
      if (column < 0 || column >= MAX_COLUMNS) fail('Το φύλλο έχει πάνω από 100 στήλες.', 'The sheet has more than 100 columns.');
      cells[column] = text; if (number) real[column] = true;
    }
    if (cells.length) table.push({no, cells, real}); if (table.length > MAX_ROWS + 50) break;
  }
  // The header is the first row with two texts or more: a title above it is skipped.
  const top = table.findIndex(r => r.cells.filter(Boolean).length > 1), rows = table.slice(top + 1);
  if (top < 0 || !rows.length) fail('Το φύλλο πρέπει να έχει μία γραμμή με επικεφαλίδες, δύο στήλες και μία γραμμή δεδομένων.', 'The sheet needs a header row, at least two columns and one data row.');
  if (rows.length > MAX_ROWS) fail('Πάρα πολλές γραμμές (έως 10.000).', 'Too many rows (10,000 maximum).');
  const width = Math.max(...[table[top], ...rows].map(r => r.cells.length)), full = r => Array.from({length: width}, (_, i) => r.cells[i] ?? '');
  return {headers: full(table[top]).map(h => h.trim()), rows: rows.map(full), numeric: rows.map(r => r.real), at: rows.map(r => r.no), sheet: attr(first[1], 'name') ?? '', sheets: sheets.length};
}
