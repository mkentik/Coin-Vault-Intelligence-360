// Reads and cleans image files without decoding them. The same file runs in the browser and in the server function.
const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const u16 = (b, i) => b[i] << 8 | b[i + 1];
const u32 = (b, i) => (b[i] * 0x1000000) + (b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]);
const u32le = (b, i) => b[i] + (b[i + 1] << 8) + (b[i + 2] << 16) + b[i + 3] * 0x1000000;
const u24le = (b, i) => b[i] | b[i + 1] << 8 | b[i + 2] << 16;
export class ImageError extends Error { constructor() { super('invalid_image'); this.code = 'invalid_image'; } }
const bad = () => { throw new ImageError(); };

// The type comes from the first bytes, never from the name or the declared type.
export function kindOf(b) {
  if (b.length < 16) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  if (ascii(b, 0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (ascii(b, 4, 4) === 'ftyp' && /^(hei[cxms]|hev[cx]|mif1|msf1)$/.test(ascii(b, 8, 4))) return 'image/heic';
  return null;
}

// Keeps only what draws the picture and the colour profile. Location, camera data, comments and anything after the end are dropped.
function jpeg(b) {
  const parts = [b.subarray(0, 2)]; let i = 2, size = null;
  for (;;) {
    while (b[i] === 0xff && b[i + 1] === 0xff) i++;
    if (i + 1 >= b.length || b[i] !== 0xff) bad();
    const m = b[i + 1];
    if (m === 0xd9) { parts.push(b.subarray(i, i + 2)); break; }
    if (i + 4 > b.length) bad();
    const n = u16(b, i + 2), end = i + 2 + n;
    if (n < 2 || end > b.length) bad();
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      if (n < 8 || size) bad();
      size = {width: u16(b, i + 7), height: u16(b, i + 5)};
    }
    const keep = m >= 0xe0 && m <= 0xef
      ? (m === 0xe0 && ascii(b, i + 4, 5) === 'JFIF\0') || (m === 0xe2 && ascii(b, i + 4, 12) === 'ICC_PROFILE\0') || (m === 0xee && ascii(b, i + 4, 5) === 'Adobe')
      : [0xdb, 0xc4, 0xdd, 0xda].includes(m) || (m >= 0xc0 && m <= 0xcf);
    if (keep) parts.push(b.subarray(i, end));
    i = end;
    if (m === 0xda) {
      if (!size) bad();
      const from = i;
      while (i + 1 < b.length && !(b[i] === 0xff && b[i + 1] !== 0 && !(b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7))) i++;
      if (i + 1 >= b.length) bad(); // cut short
      parts.push(b.subarray(from, i));
    }
  }
  if (!size) bad();
  return {parts, size};
}

function webp(b) {
  const total = u32le(b, 4) + 8;
  if (total > b.length || total < 20) bad();
  const parts = []; let i = 12, size = null, canvas = null, drawn = false;
  while (i + 8 <= total) {
    const id = ascii(b, i, 4), n = u32le(b, i + 4), end = i + 8 + n + (n & 1), d = i + 8;
    if (end > total) bad();
    if (id === 'ANIM' || id === 'ANMF') bad();
    if (id === 'VP8X') {
      if (n < 10 || parts.length) bad();
      const head = b.slice(i, end); head[8] &= 0x30; // only the colour profile and transparency flags stay
      canvas = {width: u24le(b, d + 4) + 1, height: u24le(b, d + 7) + 1}; parts.push(head);
    } else if (id === 'VP8 ') {
      if (drawn || n < 10 || b[d + 3] !== 0x9d || b[d + 4] !== 1 || b[d + 5] !== 0x2a) bad();
      size = {width: (b[d + 6] | b[d + 7] << 8) & 0x3fff, height: (b[d + 8] | b[d + 9] << 8) & 0x3fff}; drawn = true; parts.push(b.subarray(i, end));
    } else if (id === 'VP8L') {
      if (drawn || n < 5 || b[d] !== 0x2f) bad();
      const v = u32le(b, d + 1); size = {width: (v & 0x3fff) + 1, height: (Math.floor(v / 16384) & 0x3fff) + 1}; drawn = true; parts.push(b.subarray(i, end));
    } else if (id === 'ICCP' || id === 'ALPH') parts.push(b.subarray(i, end));
    i = end;
  }
  if (!drawn || (canvas && (canvas.width !== size.width || canvas.height !== size.height))) bad();
  const head = new Uint8Array(12); head.set(b.subarray(0, 12));
  const n = parts.reduce((s, p) => s + p.length, 4); for (let k = 0; k < 4; k++) head[4 + k] = n >>> (8 * k) & 255;
  return {parts: [head, ...parts], size};
}

const joined = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

// A rebuilt JPEG or WebP: {bytes, mime, width, height}. Anything else throws.
export function clean(b) {
  const mime = kindOf(b), r = mime === 'image/jpeg' ? jpeg(b) : mime === 'image/webp' ? webp(b) : bad();
  if (!r.size.width || !r.size.height) bad();
  return {bytes: joined(r.parts), mime, ...r.size};
}

// Width and height before the browser decodes the picture, so a small file cannot fill the memory. null: not known (HEIC).
export function sizeOf(b) {
  const mime = kindOf(b);
  if (mime === 'image/png') return ascii(b, 12, 4) === 'IHDR' && b.length > 24 ? {width: u32(b, 16), height: u32(b, 20)} : bad();
  if (mime === 'image/heic') return null;
  if (!mime) bad();
  const {width, height} = clean(b); return {width, height};
}
