import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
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
test('no paid plan, credit or trial is left in the public pages and scripts', async () => {
  const dir = new URL('../public/', import.meta.url);
  for (const name of await readdir(dir, {recursive: true})) if (/\.(html|js|mjs)$/.test(name)) {
    const text = await readFile(new URL(name, dir), 'utf8');
    assert.doesNotMatch(text, /€\s?(2[.,]99|4[.,]99|8[.,]99|19[.,]99)|Profit First|Starter|\d+ credits|media_order|start_discovery_pass|admin_set_test_plan|admin_grant_credits/, name);
  }
});
