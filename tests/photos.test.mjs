import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {crc32, zip} from '../public/assets/zip.mjs';
globalThis.localStorage ??= {getItem: () => null, setItem() {}, removeItem() {}};
const {fit, pause, presetFor, PRESETS} = await import('../public/assets/photos.mjs');

test('photographs keep their shape and are never enlarged', () => {
  assert.deepEqual(fit(4000, 3000, 1600), {width: 1600, height: 1200}); assert.deepEqual(fit(300, 200, 1600), {width: 300, height: 200}); assert.deepEqual(fit(9000, 3, 320), {width: 320, height: 1});
});
test('each part of the site has its own target within the approved sizes', () => {
  assert.deepEqual([presetFor('vault', 'front'), presetFor('vault', 'certificate'), presetFor('market', 'front'), presetFor('profile', 'profile'), presetFor('blog', 'detail')], ['vault', 'certificate', 'market', 'profile', 'blog']);
  assert.deepEqual([PRESETS.thumb.edge[1], PRESETS.profile.edge[1], PRESETS.market.edge[2], PRESETS.vault.edge[2], PRESETS.blog.edge[1], PRESETS.certificate.edge[2]], [320, 256, 1600, 2048, 1200, 2400]);
  assert.deepEqual([PRESETS.thumb.max[2], PRESETS.profile.max[2], PRESETS.market.max[2], PRESETS.vault.max[2], PRESETS.blog.max[2]], [30000, 25000, 300000, 400000, 200000]);
});
test('waiting times double, vary between devices and stay under two hours', () => {
  assert.equal(pause(1, 0.5), 10000); assert.equal(pause(3, 0.5), 40000); assert.ok(pause(1, 0) < pause(1, 1)); assert.ok(pause(50, 1) <= 7200000);
});
test('the ZIP file is valid', async () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const z = new DataView(await zip([{name: 'α.txt', bytes: new Uint8Array([1, 2, 3])}]).arrayBuffer());
  assert.equal(z.getUint32(0, true), 0x04034b50); assert.equal(z.getUint16(z.byteLength - 12, true), 1);
});
test('the shown plan space equals the space that the server enforces', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261227000010_media_storage.sql', import.meta.url), 'utf8'), home = await readFile(new URL('../scripts/home.py', import.meta.url), 'utf8');
  for (const [key, name, words, bytes] of [['starter', 'Starter', '100 MB', 100000000], ['collector', 'Collector', '500 MB', 500000000], ['intelligence', 'Intelligence', '2 GB', 2000000000], ['dealer', 'Dealer', '5 GB', 5000000000]]) {
    assert.match(sql, new RegExp(`'${key}', ${bytes}\\b`)); assert.ok(home.includes(`'${name}':'${words}'`));
  }
});
