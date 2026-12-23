// Hybrid storage against a LOCAL Supabase stack: thumbnails for everybody, larger copies only while there is room, and three thresholds.
import test, {beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createUser, withMfa, rpc, service, API, PUBLISHABLE, DB_URL} from '../helpers/stack.mjs';
import {sampleJpeg} from '../helpers/pictures.mjs';

const sql = q => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atc', q], {encoding: 'utf8'}).trim(), num = q => Number(sql(q));
const must = r => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const refused = (r, code) => { assert.equal(r.ok, false, JSON.stringify(r.data)); assert.equal(r.data.message, code); };
const SMALL = 'target_accounts = 1, community_accounts = 1, community_reserved_bytes = 0';
beforeEach(() => sql(`delete from media.settings; insert into media.settings (uploads_open, sync_open, other_projects_bytes) values (true, true, 0); delete from media.totals; delete from media.assets; delete from media.trash; delete from media.alerts;
  set storage.allow_delete_query = 'true'; delete from storage.objects; /* a clean local provider */
  update media.provider_state set drift = 0, checked_at = now(), level = 'open'`));
const set = s => sql('update media.settings set ' + s);
// Makes the platform look as full as `bytes`, through the figure for other projects.
const full = bytes => sql(`update media.settings set other_projects_bytes = 0; update media.settings set other_projects_bytes = ${bytes} - media.occupied()`);
const occupied = () => num('select media.occupied()');

let n = 9000;
async function member() {
  const u = await createUser('hybrid');
  must(await rpc(u, 'set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: 't'}));
  must(await rpc(u, 'sync_vault', {p_changes: [{id: 'item-1', base: 0, deleted: false, name: 'x', category: 'Νομίσματα', cost_cents: 1, value_cents: 1, notes: '', details: {}}]}));
  return u;
}
async function send(u, {id = randomUUID(), seed = n++, thumb = 0, hd, high} = {}) {
  const form = new FormData(); form.set('meta', JSON.stringify({id, module: 'vault', ref: 'item-1', role: 'front'}));
  for (const [k, pad] of Object.entries({thumb, hd, high})) if (pad !== undefined && pad !== null) form.set(k, new Blob([sampleJpeg({seed: seed + (k === 'thumb' ? 0 : 500000), pad})]));
  const r = await fetch(API + '/functions/v1/media', {method: 'POST', headers: {apikey: PUBLISHABLE, Authorization: 'Bearer ' + u.token}, body: form});
  return {ok: r.ok, data: await r.json()};
}
const get = async (u, id, kind) => { const r = await fetch(`${API}/functions/v1/media?id=${id}&kind=${kind}`, {headers: {apikey: PUBLISHABLE, Authorization: 'Bearer ' + u.token}}); return {ok: r.ok, data: r.ok ? (await r.arrayBuffer()).byteLength : await r.json()}; };
const files = id => sql(`select string_agg(kind, ',' order by kind) from media.files where asset_id = '${id}' and reserved_until is null`);
const occupy = (u, bytes, kind = 'hd') => sql(`with a as (insert into media.assets (id, user_id, module, ref, status, sha256) values (gen_random_uuid(), '${u.id}', 'vault', 'item-9', 'stored', gen_random_uuid()::text) returning id)
  insert into media.files (asset_id, kind, mime, bytes) select id, '${kind}', 'image/webp', ${bytes} from a`);
const p = (id, sizes) => ({id, module: 'vault', ref: 'item-1', role: 'front', files: Object.entries(sizes).map(([kind, bytes]) => ({kind, mime: 'image/webp', bytes, sha256: id + kind, width: 1, height: 1}))});
const reserve = async (u, sizes, id = randomUUID()) => must(await service('media_reserve', {p_user: u.id, p: p(id, sizes)}));

test('the defaults are the approved numbers, and the administrator can only lower them', () => {
  assert.equal(sql('select concat_ws(\',\', notice_bytes, restrict_bytes, global_cap_bytes, target_accounts, community_reserved_bytes, community_accounts) from media.settings'), '800000000,900000000,950000000,1000,600000,100');
  for (const s of ['notice_bytes = 800000001', 'restrict_bytes = 900000001', 'global_cap_bytes = 950000001', 'community_reserved_bytes = 900001', 'target_accounts = 1001', 'community_accounts = 1001', 'spend_cap_micro = -1']) assert.throws(() => set(s), undefined, s);
});

test('a thumbnail alone is enough; the larger copies are added later to the same photograph', async () => {
  const u = await member(), id = must(await send(u)).id; assert.equal(files(id), 'thumb');
  refused(await get(u, id, 'hd'), 'unknown_photo'); assert.ok((await get(u, id, 'thumb')).ok);
  const one = must(await rpc(u, 'media_changes', {p_since: 0})); assert.deepEqual(Object.keys(one.assets[0].files), ['thumb']);
  refused(await send(u, {id, thumb: null, high: 9000}), 'invalid_photo'); // never without the normal copy
  assert.equal(must(await send(u, {id, thumb: null, hd: 3000})).id, id); assert.equal(files(id), 'hd,thumb'); assert.ok((await get(u, id, 'hd')).ok);
  must(await send(u, {id, thumb: null, high: 9000})); assert.equal(files(id), 'hd,high,thumb');
  const two = must(await rpc(u, 'media_changes', {p_since: one.seq})); assert.equal(two.assets.length, 1, 'other devices learn it');
  const before = occupied(); must(await send(u, {id, hd: 3000, high: 9000})); assert.equal(occupied(), before, 'a repeated request adds nothing');
  assert.equal(num(`select count(*) from storage.objects o join media.files f on f.id::text = o.name where f.asset_id = '${id}'`), 3);
  const other = await member(); refused(await send(other, {id, thumb: null, hd: 10}), 'photo_deleted');
});

test('the same photograph is kept once, whichever copies each device sends; its larger copy is added', async () => {
  const u = await member(), id = must(await send(u, {seed: 777})).id;
  assert.equal(must(await send(u, {seed: 777, hd: 3000})).id, id); assert.equal(files(id), 'hd,thumb'); assert.equal(must(await send(u, {seed: 777})).id, id);
  assert.equal(num(`select count(*) from media.assets where user_id = '${u.id}'`), 1); assert.notEqual(must(await send(u, {seed: 778, hd: 3000})).id, id);
});

test('a thumbnail of more than 30 KB is refused', async () => {
  const u = await member(); refused(await send(u, {thumb: 30000}), 'photo_too_large');
  assert.equal((await reserve(u, {thumb: 30001})).reason, 'invalid_photo'); assert.equal((await reserve(u, {thumb: 30000})).state, 'reserved');
});

test('an added copy that never arrives is released, and its thumbnail stays', async () => {
  const u = await member(), id = must(await send(u)).id, before = occupied();
  const held = await reserve(u, {hd: 50000}, id); assert.equal(held.state, 'reserved'); assert.equal(occupied(), before + 50000); refused(await get(u, id, 'hd'), 'unknown_photo');
  assert.equal(must(await service('media_finalize', {p_user: u.id, p_id: id, p_object: held.files.hd})).reason, 'upload_failed'); assert.equal(files(id), 'thumb');
  const again = await reserve(u, {hd: 50000}, id); must(await service('media_fail', {p_user: u.id, p_object: again.files.hd})); assert.equal(files(id), 'thumb');
  await reserve(u, {hd: 50000}, id); sql(`update media.files set reserved_until = now() - interval '1 minute' where asset_id = '${id}' and kind = 'hd'`); must(await service('media_trash'));
  assert.equal(num(`select count(*) from media.files where asset_id = '${id}'`), 1); assert.ok((await get(u, id, 'thumb')).ok);
});

test('800 MB: notice. 900 MB: thumbnails only. 950 MB: nothing. Every change is written once', async () => {
  const u = await member(); set(SMALL);
  full(799e6); assert.ok((await reserve(u, {thumb: 100, hd: 100})).ok); assert.equal(sql('select count(*) from media.alerts'), '0');
  full(800e6); assert.ok((await reserve(u, {thumb: 100, hd: 100})).ok); assert.ok((await reserve(u, {thumb: 100, hd: 100})).ok);
  assert.equal(sql("select string_agg(level, ',' order by id) from media.alerts"), 'notice');
  full(900e6 - 200); assert.ok((await reserve(u, {thumb: 100, hd: 100})).ok, 'exactly 900 MB'); assert.equal((await reserve(u, {thumb: 100, hd: 1})).reason, 'full_closed');
  assert.deepEqual((({available_full, level}) => [available_full, level])(must(await rpc(u, 'community_space'))), [0, 'restricted']);
  must(await send(u)); full(950e6 - 100); assert.ok((await reserve(u, {thumb: 100})).ok, 'exactly 950 MB'); assert.equal(occupied(), 950e6);
  assert.equal((await reserve(u, {thumb: 1})).reason, 'platform_limit'); assert.equal(must(await rpc(u, 'community_space')).available, 0);
  assert.equal(sql("select string_agg(level, ',' order by id) from media.alerts"), 'notice,restricted,blocked');
  const id = sql(`select id from media.assets where user_id = '${u.id}' and status = 'stored' limit 1`); assert.ok((await get(u, id, 'thumb')).ok, 'reading still works'); must(await rpc(u, 'media_remove', {p_ids: [id]}));
});

test('every bucket, unfinished uploads, files waiting to be erased and other projects count', async () => {
  const u = await member(); must(await send(u, {hd: 1000})); assert.equal(occupied(), num('select media.own_bytes()')); sql('select media.check_provider(true)'); const start = occupied();
  sql(`insert into storage.buckets (id, name) values ('other', 'other') on conflict do nothing; insert into storage.objects (bucket_id, name, metadata) values ('other', 'a.bin', '{"size": 7000000}');
    insert into storage.s3_multipart_uploads (id, upload_signature, bucket_id, key, version, in_progress_size) values ('m1', 'x', 'other', 'b.bin', '1', 2000000)`);
  try {
    sql('select media.check_provider(true)'); assert.equal(occupied(), start + 9e6);
    set('other_projects_bytes = 5000000'); assert.equal(occupied(), start + 14e6);
    must(await rpc(u, 'media_remove', {p_ids: [sql(`select id from media.assets where user_id = '${u.id}'`)]})); assert.equal(occupied(), start + 14e6, 'still at the provider until it is erased');
    // From 800 MB up the provider is asked at every reservation, not every five minutes.
    set(SMALL + ', other_projects_bytes = 0'); sql('update media.provider_state set drift = 0, checked_at = now()'); set('notice_bytes = 0, global_cap_bytes = 9000000');
    assert.equal((await reserve(u, {thumb: 100})).reason, 'platform_limit');
  } finally { sql(`set storage.allow_delete_query = 'true'; delete from storage.s3_multipart_uploads where id = 'm1'; delete from storage.objects where bucket_id = 'other'; delete from storage.buckets where id = 'other'`); }
});

test('space for the thumbnails of 1,000 members is kept free from larger copies', async () => {
  const a = await member(), b = await member();
  assert.equal(must(await rpc(a, 'community_space')).available_full, 12.5e6);
  // 300 MB are shared. They are used up here while the platform holds only 300 MB in total.
  occupy(b, 300e6 - 1000); const s = must(await rpc(a, 'community_space')); assert.deepEqual([s.available_full, s.level], [1000, 'open']);
  assert.equal((await reserve(a, {thumb: 100, hd: 1001})).reason, 'full_closed'); assert.ok((await reserve(a, {thumb: 100, hd: 1000})).ok);
  occupy(b, 50e6); // the last 50 MB too
  assert.equal(must(await rpc(a, 'community_space')).available, 600000 - 100); assert.ok((await reserve(a, {thumb: 30000})).ok, 'the kept part still works');
  occupy(a, 600000 - 30100, 'thumb'); assert.equal((await reserve(a, {thumb: 100})).reason, 'platform_limit'); assert.equal((await reserve(b, {thumb: 100})).reason, 'storage_full');
});

test('parallel uploads of many members cannot pass a threshold together', async () => {
  const us = await Promise.all(Array.from({length: 8}, member)); set(SMALL);
  full(950e6 - 5 * 1000); const thumbs = await Promise.all([...us, ...us].map(u => reserve(u, {thumb: 1000}))); assert.equal(thumbs.filter(r => r.ok).length, 5); assert.equal(occupied(), 950e6);
  sql('delete from media.assets; delete from media.trash'); full(900e6 - 3 * 1100); const larger = await Promise.all([...us, ...us].map(u => reserve(u, {thumb: 100, hd: 1000}))); assert.equal(larger.filter(r => r.ok).length, 3); assert.equal(occupied(), 900e6);
});

test('the counters equal the real files after every kind of change', async () => {
  const same = () => assert.equal(sql(`select count(*) from (select user_id, thumb_bytes, full_bytes from media.space where thumb_bytes + full_bytes > 0 except select user_id, coalesce(sum(bytes) filter (where kind = 'thumb'), 0), coalesce(sum(bytes) filter (where kind <> 'thumb'), 0) from media.files group by user_id) x`)
    + sql(`select count(*) from media.files f where not exists (select 1 from media.space s where s.user_id = f.user_id)`), '00');
  const u = await member(), b = await member(), id = must(await send(u, {hd: 10, high: 5000})).id; must(await send(u)); must(await send(b, {hd: 700})); same();
  assert.ok(must(await rpc(u, 'media_drop_high', {p_ids: [id]})) > 5000); same(); assert.equal(files(id), 'hd,thumb');
  must(await rpc(u, 'media_remove', {p_ids: [id]})); same(); must(await rpc(b, 'delete_my_account', {p_confirm: 'DELETE'})); same(); assert.equal(num(`select count(*) from media.space where user_id = '${b.id}'`), 0);
});

test('devices can tell "the cloud copy was removed" from "this photograph was deleted"', async () => {
  const u = await member(), one = must(await send(u)).id, two = must(await send(u)).id;
  must(await rpc(u, 'media_remove', {p_ids: [one]})); must(await rpc(u, 'delete_my_cloud_vault'));
  const by = Object.fromEntries(must(await rpc(u, 'media_changes', {p_since: 0})).assets.map(a => [a.id, [a.deleted, a.wiped]])); assert.deepEqual([by[one], by[two]], [[true, false], [true, true]]);
});

test('the report shows real figures to the administrator only', async () => {
  const u = await member(), id = must(await send(u, {hd: 2000})).id, thumb = (await get(u, id, 'thumb')).data; await rpc(u, 'media_changes', {p_since: 0});
  const a = await createUser('admin'); sql(`insert into public.user_roles (user_id, role) values ('${a.id}', 'admin')`); const c = await withMfa(a), d = must(await rpc(c, 'admin_community'));
  assert.equal(d.month.down_bytes, thumb); assert.ok(d.month.sync_bytes > 100); assert.deepEqual([d.month.syncs, d.month.calls, d.active_30 >= 1], [1, 2, true]);
  assert.equal(d.parts.thumb + d.parts.hd, num('select sum(bytes) from media.files')); assert.equal(d.buckets.find(b => b.id === 'media').bytes, num("select sum((metadata->>'size')::bigint) from storage.objects where bucket_id = 'media'"));
  assert.deepEqual([d.free_bytes, d.cap, d.shared_limit], [1e9, 950e6, 300e6]); must(await rpc(c, 'admin_media_check'));
  for (const fn of ['admin_community', 'admin_media_check']) assert.equal((await rpc(u, fn)).ok, false);
});
