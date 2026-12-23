// A plain ZIP file without compression: photographs are already compressed. files: [{name, bytes: Uint8Array}]
const TABLE = Uint32Array.from({length: 256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export const crc32 = b => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(files) {
  const parts = [], index = []; let at = 0;
  const head = (sig, n) => { const v = new DataView(new ArrayBuffer(n)); v.setUint32(0, sig, true); return v; };
  for (const {name, bytes} of files) {
    const id = new TextEncoder().encode(name), crc = crc32(bytes), l = head(0x04034b50, 30), c = head(0x02014b50, 46);
    for (const [v, o] of [[l, 4], [c, 6]]) { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 8, 33, true); v.setUint32(o + 10, crc, true); v.setUint32(o + 14, bytes.length, true); v.setUint32(o + 18, bytes.length, true); v.setUint16(o + 22, id.length, true); }
    c.setUint16(4, 20, true); c.setUint32(42, at, true);
    parts.push(new Uint8Array(l.buffer), id, bytes); index.push(new Uint8Array(c.buffer), id); at += 30 + id.length + bytes.length;
  }
  const n = index.reduce((s, x) => s + x.length, 0), e = head(0x06054b50, 22);
  e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, n, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...index, new Uint8Array(e.buffer)], {type: 'application/zip'});
}
