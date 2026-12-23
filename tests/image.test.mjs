import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {clean, kindOf, sizeOf} from '../public/assets/image.mjs';
import {sampleJpeg, GPS} from './helpers/pictures.mjs';
const text = s => new TextEncoder().encode(s), has = (b, s) => Buffer.from(b).includes(s);
const join = (...p) => new Uint8Array(Buffer.concat(p.map(x => Buffer.from(x))));

test('the server function uses the same image code as the browser', () => {
  assert.equal(readFileSync('supabase/functions/media/image.mjs', 'utf8'), readFileSync('public/assets/image.mjs', 'utf8'));
});
test('location, camera data, comments and trailing bytes are removed from a JPEG; the picture stays', () => {
  const dirty = join(sampleJpeg({gps: true}), text('<script>alert(1)</script>'));
  assert.ok(has(dirty, GPS));
  const r = clean(dirty);
  assert.deepEqual([r.mime, r.width, r.height], ['image/jpeg', 16, 8]);
  for (const s of [GPS, 'Exif', 'script', 'a comment']) assert.ok(!has(r.bytes, s), s);
  assert.deepEqual([...r.bytes.slice(-2)], [0xff, 0xd9]);
  assert.deepEqual(clean(r.bytes).bytes, r.bytes);
});
test('a WebP loses its metadata blocks and keeps its size', () => {
  const plain = new Uint8Array(readFileSync('public/assets/home/coin.webp')), base = clean(plain);
  const extra = join(text('EXIF'), [6, 0, 0, 0], text('GPS123')), dirty = join(plain, extra);
  new DataView(dirty.buffer).setUint32(4, dirty.length - 8, true);
  const r = clean(dirty);
  assert.ok(!has(r.bytes, 'GPS123')); assert.deepEqual(r.bytes, base.bytes); assert.equal(r.width, base.width);
});
test('SVG, HTML, programs, PNG uploads, cut and malformed files are refused', () => {
  const jpg = sampleJpeg();
  for (const b of [text('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), text('<!doctype html><script></script>'), text('MZ' + '\0'.repeat(80)), text('GIF89a' + '\0'.repeat(20)),
    jpg.slice(0, jpg.length - 10), jpg.slice(0, 30), new Uint8Array(0), join([0xff, 0xd8, 0xff], text('x'.repeat(50))), join(text('RIFF'), [255, 255, 255, 127], text('WEBPVP8 '), new Uint8Array(20))])
    assert.throws(() => clean(b), {code: 'invalid_image'});
  const png = join([0x89], text('PNG\r\n\x1a\n'), [0, 0, 0, 13], text('IHDR'), [0, 1, 0, 0, 0, 0, 0, 5, 8, 2, 0, 0, 0]);
  assert.throws(() => clean(png)); assert.deepEqual(sizeOf(png), {width: 65536, height: 5});
});
test('random damage never hangs or returns a broken size', () => {
  const src = [sampleJpeg({gps: true}), new Uint8Array(readFileSync('public/assets/home/coin.webp')).slice(0, 3000)];
  let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 4000; i++) {
    const b = src[i % 2].slice(); for (let k = 0; k < 3; k++) b[rnd(b.length)] = rnd(256);
    try { const r = clean(b); assert.ok(r.width > 0 && r.height > 0); } catch (e) { assert.equal(e.code, 'invalid_image'); }
  }
});
test('HEIC is recognised and its size is left to the browser', () => {
  const heic = join([0, 0, 0, 24], text('ftypheic'), new Uint8Array(20));
  assert.equal(kindOf(heic), 'image/heic'); assert.equal(sizeOf(heic), null); assert.throws(() => clean(heic));
});
