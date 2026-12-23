// Photographs and storage allowances against a LOCAL Supabase stack with the real server function and real storage.
import test, {beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createUser, withMfa, rpc, rest, service, API, PUBLISHABLE, DB_URL} from '../helpers/stack.mjs';
import {sampleJpeg, GPS} from '../helpers/pictures.mjs';

const sql = q => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atc', q], {encoding: 'utf8'}).trim();
const must = r => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const fails = (r, code) => { assert.equal(r.ok, false, JSON.stringify(r.data)); assert.equal(r.data.message, code); };
const FN = API + '/functions/v1/media';
beforeEach(() => sql(`delete from media.settings; insert into media.settings (uploads_open, sync_open, packages_open) values (true, true, true); delete from media.totals; delete from media.assets; update market.settings set is_open = true`));

let n = 1;
const head = u => ({apikey: PUBLISHABLE, ...(u ? {Authorization: 'Bearer ' + u.token} : {})});
async function send(u, {id = randomUUID(), module = 'vault', ref = 'item-1', role = 'front', pad = 0, seed = n++, high, files, meta} = {}) {
  const form = new FormData(); form.set('meta', JSON.stringify(meta ?? {id, module, ref, role}));
  const all = files ?? {thumb: sampleJpeg({seed}), hd: sampleJpeg({seed, pad, gps: true}), ...(high ? {high: sampleJpeg({seed, pad: high})} : {})};
  for (const [k, b] of Object.entries(all)) form.set(k, new Blob([b]));
  const r = await fetch(FN, {method: 'POST', headers: head(u), body: form});
  return {ok: r.ok, status: r.status, data: await r.json()};
}
async function get(u, id, kind = 'hd') {
  const r = await fetch(`${FN}?id=${id}&kind=${kind}`, {headers: head(u)});
  return {ok: r.ok, status: r.status, headers: r.headers, data: r.ok ? new Uint8Array(await r.arrayBuffer()) : await r.json()};
}
async function member(plan = 'starter', items = ['item-1', 'item-2']) {
  const u = await createUser('photo');
  if (plan === 'discovery') sql(`insert into public.discovery_passes (user_id, expires_at) values ('${u.id}', now() + interval '7 days')`);
  else if (plan) sql(`insert into public.subscriptions (user_id, plan_id, status) values ('${u.id}', '${plan}', 'test')`);
  must(await rpc(u, 'set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: 't'}));
  must(await rpc(u, 'sync_vault', {p_changes: items.map(id => ({id, base: 0, deleted: false, name: id, category: 'Νομίσματα', cost_cents: 1, value_cents: 1, notes: '', details: {}}))}));
  return u;
}
let boss;
async function admin() {
  if (boss) return boss;
  const u = await createUser('admin'); sql(`insert into public.user_roles(user_id, role) values ('${u.id}', 'admin')`);
  return boss = await withMfa(u);
}
const storage = async u => must(await rpc(u, 'media_storage'));
const objects = () => Number(sql(`select count(*) from storage.objects where bucket_id = 'media'`));
// Fills an account up to `left` free bytes, without uploading.
const fill = (u, left, plan) => sql(`with a as (insert into media.assets (id, user_id, module, ref, status, sha256) values (gen_random_uuid(), '${u.id}', 'vault', 'item-2', 'stored', 'fill') returning id)
  insert into media.files (asset_id, kind, mime, bytes) select id, 'hd', 'image/webp', (select bytes from media.entitlements where key = '${plan}') - ${left} from a`);

test('the migration leaves every switch closed, and nothing can be stored then', async () => {
  assert.equal(sql(`select string_agg(column_default, ',') from information_schema.columns where table_schema = 'media' and table_name = 'settings' and data_type = 'boolean'`), 'false,false,false');
  const u = await member(), id = must(await send(u)).id;
  sql('update media.settings set uploads_open = false, sync_open = false');
  fails(await send(u), 'uploads_closed'); fails(await get(u, id), 'media_sync_closed'); fails(await rpc(u, 'media_changes', {p_since: 0}), 'media_sync_closed');
  must(await rpc(u, 'media_remove', {p_ids: [id]})); // deleting always works
});

test('a photograph is stored privately, without location data, and its real size is counted', async () => {
  const u = await member(), id = must(await send(u, {pad: 5000, high: 9000})).id;
  const files = sql(`select string_agg(kind || ':' || bytes, ',' order by kind) from media.files where asset_id = '${id}'`);
  assert.equal(files, sql(`select string_agg(f.kind || ':' || (o.metadata->>'size'), ',' order by f.kind) from media.files f join storage.objects o on o.name = f.id::text where f.asset_id = '${id}'`));
  const r = await get(u, id);
  assert.ok(r.ok); assert.ok(!Buffer.from(r.data).includes(GPS)); assert.ok(!Buffer.from(r.data).includes('Exif'));
  assert.match(r.headers.get('cache-control'), /no-store/); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('content-type'), 'image/jpeg');
  const s = await storage(u);
  assert.equal(s.used, files.split(',').reduce((t, x) => t + Number(x.split(':')[1]), 0));
  assert.deepEqual([s.plan, s.included, s.photos], ['starter', 100000000, 1]); assert.equal(s.categories[0].category, 'Νομίσματα');
});

test('another member, a visitor and the administrator cannot open or see a private photograph', async () => {
  const [a, b, c] = [await member(), await member(), await admin()], id = must(await send(a)).id;
  for (const u of [b, c]) for (const kind of ['thumb', 'hd', 'high']) fails(await get(u, id, kind), 'unknown_photo');
  assert.equal((await get(null, id)).status, 401);
  assert.deepEqual(must(await rpc(b, 'media_changes', {p_since: 0})).assets, []);
  must(await rpc(b, 'media_remove', {p_ids: [id]})); assert.equal(must(await rpc(b, 'media_drop_high', {p_ids: [id]})), 0);
  fails(await rpc(b, 'media_set_role', {p_id: id, p_version: 1, p_role: 'edge'}), 'unknown_photo');
  fails(await send(b, {id}), 'photo_deleted'); // the id of someone else says nothing more than a deleted one
  assert.ok((await get(a, id)).ok);
  const seen = JSON.stringify(must(await rpc(c, 'admin_media')));
  assert.ok(!seen.includes(id) && !seen.includes('item-1'), 'the administrator sees numbers only');
});

test('the storage API cannot be used directly, with any file name or method', async () => {
  const u = await member(), id = must(await send(u)).id, name = sql(`select id from media.files where asset_id = '${id}' and kind = 'hd'`);
  const direct = (path, o = {}) => fetch(API + '/storage/v1/' + path, {...o, headers: {...head(u), ...o.headers}});
  for (const [p, o] of [[`object/media/${name}`], [`object/authenticated/media/${name}`], [`object/public/media/${name}`], ['object/media/x.webp', {method: 'POST', headers: {'Content-Type': 'image/webp'}, body: 'x'}],
    [`object/media/${name}`, {method: 'PUT', headers: {'Content-Type': 'image/webp'}, body: 'x'}], [`object/sign/media/${name}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{"expiresIn":60}'}],
    ['object/upload/sign/media/y.webp', {method: 'POST'}], ['bucket', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{"name":"mine","public":true}'}]])
    assert.equal((await direct(p, o)).ok, false, p);
  await direct(`object/media/${name}`, {method: 'DELETE'});
  const list = await (await direct('object/list/media', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{"prefix":"","limit":10}'})).json();
  assert.ok(!Array.isArray(list) || list.length === 0); assert.ok((await get(u, id)).ok);
  for (const [fn, args] of [['media_reserve', {p_user: u.id, p: {}}], ['media_finalize', {p_user: u.id, p_id: id, p_object: name}], ['media_fail', {p_user: u.id, p_object: name}], ['media_trash', {}], ['media_erased', {p_objects: [name]}]])
    assert.match((await rpc(u, fn, args)).data.message, /^permission denied for function/, fn);
  assert.equal((await rest(u, 'assets', {headers: {'Accept-Profile': 'media'}})).ok, false);
});

test('SVG, programs, false types, oversized and cut files are refused and count as failures', async () => {
  const u = await member(), good = sampleJpeg({seed: 900}), before = objects(), t = s => new TextEncoder().encode(s);
  for (const bad of [t('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), t('MZ' + '\0'.repeat(100)), good.slice(0, 60), sampleJpeg({width: 60000, height: 60000})]) fails(await send(u, {files: {thumb: good, hd: bad}}), 'invalid_photo');
  fails(await send(u, {files: {thumb: sampleJpeg({pad: 70000}), hd: good}}), 'photo_too_large'); fails(await send(u, {files: {thumb: good, hd: sampleJpeg({pad: 950000})}}), 'photo_too_large');
  fails(await send(u, {files: {thumb: good, hd: good, high: sampleJpeg({pad: 7300000})}}), 'photo_too_large');
  fails(await send(u, {files: {hd: good}}), 'invalid_photo'); fails(await send(u, {meta: {id: '../../x', module: 'vault', ref: '', role: 'front'}}), 'invalid_photo');
  fails(await send(u, {ref: 'not-my-item'}), 'invalid_photo'); fails(await send(u, {module: 'blog'}), 'invalid_photo');
  assert.equal(objects(), before); assert.equal((await storage(u)).used, 0); assert.ok(Number(sql(`select failed from media.usage where user_id = '${u.id}'`)) >= 8);
});

test('each plan has its own allowance; without a plan or after the trial nothing new is stored', async () => {
  for (const [plan, bytes] of [['discovery', 25e6], ['starter', 100e6], ['collector', 500e6], ['intelligence', 2e9], ['dealer', 5e9]]) {
    const u = await member(plan), s = await storage(u); assert.deepEqual([s.plan, s.included, s.extra], [plan, bytes, 0]);
  }
  fails(await send(await member(null)), 'no_storage');
  const u = await member('discovery'), id = must(await send(u)).id;
  sql(`update public.discovery_passes set started_at = now() - interval '9 days', expires_at = now() - interval '2 days' where user_id = '${u.id}'`);
  fails(await send(u), 'no_storage'); assert.ok((await get(u, id)).ok, 'the old photograph stays');
});

test('parallel uploads at the edge of the allowance: only what fits is stored', async () => {
  const u = await member('discovery'), one = Number(sql(`select 0`)) + sampleJpeg().length;
  const probe = must(await send(u, {pad: 20000})).id, size = Number(sql(`select sum(bytes) from media.files where asset_id = '${probe}'`));
  must(await rpc(u, 'media_remove', {p_ids: [probe]}));
  fill(u, size * 2 + one, 'discovery');
  const rs = await Promise.all(Array.from({length: 6}, () => send(u, {pad: 20000})));
  assert.equal(rs.filter(r => r.ok).length, 2); assert.ok(rs.filter(r => !r.ok).every(r => r.data.message === 'storage_full'));
  assert.ok((await storage(u)).used <= 25e6);
});

test('the platform cap, the daily and monthly limits, the trial pool and the spending ceiling each stop an upload', async () => {
  const u = await member('discovery');
  for (const [set, reason] of [['global_cap_bytes = 100', 'platform_limit'], ['global_day_upload_bytes = 100', 'platform_limit'], ['global_month_upload_bytes = 100', 'platform_limit'], ['trial_pool_bytes = 100', 'platform_limit'],
    ['user_day_upload_bytes = 100', 'upload_limit'], ['user_month_upload_bytes = 100', 'upload_limit'], ['user_day_files = 0', 'upload_limit']]) {
    sql(`delete from media.settings; insert into media.settings (uploads_open, sync_open) values (true, true); update media.settings set ${set}`); fails(await send(u), reason);
  }
  sql(`delete from media.settings; insert into media.settings (uploads_open, sync_open) values (true, true); update media.providers set free_bytes = 0 where id = 'supabase'`);
  try { fails(await send(u), 'platform_limit'); } finally { sql(`update media.providers set free_bytes = 1000000000 where id = 'supabase'`); }
  must(await send(u));
  assert.throws(() => sql(`update media.providers set enabled = true where id = 'r2'`)); assert.throws(() => sql('update media.settings set global_cap_bytes = 2000000000'));
});

test('download limits per member and for the platform', async () => {
  const u = await member(), id = must(await send(u, {pad: 3000})).id;
  sql('update media.settings set user_day_download_bytes = 5000'); assert.ok((await get(u, id)).ok); fails(await get(u, id), 'download_limit');
  sql('update media.settings set user_day_download_bytes = 200000000, global_month_download_bytes = 10'); fails(await get(u, id), 'platform_limit');
});

test('a repeated request and the same photograph are stored once', async () => {
  const u = await member(), id = randomUUID(), file = {files: {thumb: sampleJpeg({seed: 5}), hd: sampleJpeg({seed: 6, pad: 50})}};
  const rs = await Promise.all([send(u, {id, ...file}), send(u, {id, ...file}), send(u, {id, ...file})]);
  assert.ok(rs.some(r => r.ok)); assert.equal(must(await send(u, {id, ...file})).id, id);
  assert.equal(must(await send(u, file)).id, id); // a new id, the same item and picture
  const other = must(await send(u, {...file, ref: 'item-2'})).id; assert.notEqual(other, id);
  const s = await storage(u); assert.equal(s.photos, 2); assert.equal(s.duplicates[0].length, 2);
  const b = await member(); must(await send(b, file)); assert.deepEqual((await storage(b)).duplicates, []); // nothing about other members
});

test('a reservation that never finished is released, and false sizes are not accepted', async () => {
  const u = await member(), p = (id, bytes = 500) => ({id, module: 'vault', ref: 'item-1', role: 'front', files: [{kind: 'thumb', mime: 'image/webp', bytes: 10, sha256: 'a', width: 1, height: 1}, {kind: 'hd', mime: 'image/webp', bytes, sha256: id, width: 1, height: 1}]});
  const id = randomUUID(), held = must(await service('media_reserve', {p_user: u.id, p: p(id)})); assert.equal(held.state, 'reserved');
  assert.equal((await storage(u)).reserved, 510);
  assert.equal(must(await service('media_finalize', {p_user: u.id, p_id: id, p_object: held.files.hd})).reason, 'upload_failed'); // no object arrived
  assert.equal((await storage(u)).used, 0);
  const late = randomUUID(); must(await service('media_reserve', {p_user: u.id, p: p(late)}));
  sql(`update media.assets set reserved_until = now() - interval '1 minute' where id = '${late}'`); must(await service('media_trash')); assert.equal((await storage(u)).used, 0);
});

test('deleting an item, the cloud collection or the account erases the photographs at the provider', async () => {
  const sweep = u => fetch(FN + '?op=sweep', {method: 'POST', headers: head(u)}), u = await member(); await sweep(u); const start = objects();
  const id = must(await send(u, {high: 2000})).id; must(await send(u, {ref: 'item-2'}));
  must(await rpc(u, 'sync_vault', {p_changes: [{id: 'item-1', base: 1, deleted: true, name: '', category: '', cost_cents: 0, value_cents: 0, notes: '', details: {}}]}));
  fails(await get(u, id), 'unknown_photo'); assert.ok(must(await rpc(u, 'media_changes', {p_since: 0})).assets.find(a => a.id === id).deleted);
  await sweep(u); assert.equal(objects(), start + 2);
  must(await rpc(u, 'delete_my_cloud_vault')); await sweep(u); assert.equal(objects(), start);
  const b = await member(); must(await send(b)); must(await rpc(b, 'delete_my_account', {p_confirm: 'DELETE'})); await sweep(u);
  assert.equal(objects(), start); assert.equal(sql('select count(*) from media.trash'), '0');
});

test('objects that nobody knows are found and erased', async () => {
  const u = await member(); must(await send(u)); const lost = sql(`select f.id from media.files f join media.assets a on a.id = f.asset_id where a.user_id = '${u.id}' limit 1`), before = objects();
  sql(`alter table media.files disable trigger to_trash; delete from media.files where id = '${lost}'; alter table media.files enable trigger to_trash; update storage.objects set created_at = now() - interval '1 hour' where name = '${lost}'`);
  await fetch(FN + '?op=sweep', {method: 'POST', headers: head(u)}); assert.equal(objects(), before - 1);
});

test('only changes are listed, and two devices cannot overwrite each other', async () => {
  const u = await member(), id = must(await send(u, {high: 500})).id, one = must(await rpc(u, 'media_changes', {p_since: 0}));
  assert.equal(one.assets.length, 1); assert.deepEqual(must(await rpc(u, 'media_changes', {p_since: one.seq})).assets, []);
  must(await rpc(u, 'media_set_role', {p_id: id, p_version: 1, p_role: 'reverse'})); fails(await rpc(u, 'media_set_role', {p_id: id, p_version: 1, p_role: 'edge'}), 'photo_changed');
  assert.ok(must(await rpc(u, 'media_drop_high', {p_ids: [id]})) > 500);
  const two = must(await rpc(u, 'media_changes', {p_since: one.seq})).assets; assert.equal(two.length, 1); assert.equal(two[0].role, 'reverse'); assert.equal(two[0].files.high, undefined);
  sql(`update media.settings set user_day_syncs = 1`); fails(await rpc(u, 'media_changes', {p_since: 0}), 'rate_limited');
});

test('packages: simulated, only with agreement and a plan; expiry and downgrade keep every photograph', async () => {
  const u = await member('starter'), id = must(await send(u)).id, buy = (o = {}) => rpc(u, 'media_order', {p_package: 'plus2', p_period: 'month', p_agree: true, ...o});
  fails(await buy({p_agree: false}), 'agreement_required'); fails(await buy({p_package: 'free'}), 'invalid_package');
  const order = must(await buy()); assert.equal((await storage(u)).extra, 2e9);
  must(await buy({p_package: 'plus5', p_period: 'year', p_replaces: order})); assert.equal((await storage(u)).extra, 5e9);
  const s = await storage(u); assert.equal(s.orders.filter(o => o.active).length, 1); assert.equal(s.orders.find(o => o.active).price_cents, 1999);
  must(await rpc(u, 'media_cancel_order', {p_id: s.orders.find(o => o.active).id})); assert.equal((await storage(u)).extra, 5e9); // until the end of the period
  fill(u, 0, 'starter'); must(await send(u)); // fits only because of the package
  must(await rpc(await admin(), 'admin_media_package', {p_user: u.id, p_package: null}));
  assert.equal((await storage(u)).extra, 0); fails(await send(u), 'storage_full'); assert.ok((await get(u, id)).ok); must(await rpc(u, 'media_remove', {p_ids: [id]}));
  sql(`delete from public.subscriptions where user_id = '${u.id}'`); fails(await buy(), 'plan_required'); assert.equal((await storage(u)).photos, 2);
  sql('update media.settings set packages_open = false'); fails(await buy(), 'packages_closed'); assert.throws(() => sql('update media.package_orders set simulated = false'));
});

test('marketplace: a photograph is seen only while its listing is approved, and new photographs are reviewed again', async () => {
  const [a, b] = [await member(), await member()], c = await admin();
  sql(`insert into market.sellers (user_id, public_name, trader_status) values ('${a.id}', 'S${a.id.slice(0, 8)}', 'private'), ('${b.id}', 'B${b.id.slice(0, 8)}', 'private')`);
  const l = must(await rpc(a, 'market_save_listing', {p: {title: 'Δραχμή 1973', description: '', category: 'Νομίσματα', made_year: 1973, condition: '', asking_cents: 500, certificate: '', declared: true}}));
  fails(await send(b, {module: 'market', ref: l}), 'invalid_photo');
  const id = must(await send(a, {module: 'market', ref: l, high: 400})).id, version = () => Number(sql(`select version from market.listings where id = '${l}'`));
  fails(await get(b, id), 'unknown_photo'); assert.deepEqual(must(await rpc(b, 'media_listings', {p_listings: [l]})), []);
  assert.ok((await get(c, id)).ok, 'the administrator reviews it');
  fails(await rpc(c, 'admin_market_decide', {p_listing: l, p_version: version() - 1, p_action: 'approve', p_note: '', p_checked: false}), 'listing_changed');
  must(await rpc(c, 'admin_market_decide', {p_listing: l, p_version: version(), p_action: 'approve', p_note: '', p_checked: false}));
  assert.ok((await get(b, id)).ok); fails(await get(b, id, 'high'), 'unknown_photo'); assert.equal(must(await rpc(b, 'media_listings', {p_listings: [l]})).length, 1);
  must(await send(a, {module: 'market', ref: l})); assert.equal(sql(`select status from market.listings where id = '${l}'`), 'review'); fails(await get(b, id), 'unknown_photo');
  must(await rpc(c, 'admin_market_decide', {p_listing: l, p_version: version(), p_action: 'approve', p_note: '', p_checked: false})); assert.ok((await get(b, id)).ok);
  sql('update market.settings set is_open = false'); fails(await get(b, id), 'unknown_photo'); sql('update market.settings set is_open = true');
  must(await rpc(a, 'market_withdraw', {p_listing: l})); fails(await get(b, id), 'unknown_photo'); fails(await get(c, id), 'unknown_photo'); assert.ok((await get(a, id)).ok);
});

test('the administrator changes limits within safe bounds; members cannot, and every change is recorded', async () => {
  const c = await admin(), u = await member();
  for (const [fn, args] of [['admin_media'], ['admin_media_settings', {p: {uploads_open: true}}], ['admin_media_package', {p_user: u.id, p_package: 'plus25'}]]) fails(await rpc(u, fn, args), 'admin_requires_role_and_mfa');
  for (const p of [{}, {id: 2}, {unknown: 1}, {global_cap_bytes: 950000000}, {uploads_open: null}, {spend_cap_micro: -1}]) fails(await rpc(c, 'admin_media_settings', {p}), 'invalid_setting');
  must(await rpc(c, 'admin_media_settings', {p: {uploads_open: false, global_cap_bytes: 500000000}}));
  const d = must(await rpc(c, 'admin_media')); assert.deepEqual([d.settings.uploads_open, d.settings.global_cap_bytes, d.settings.sync_open], [false, 500000000, true]);
  assert.ok(Number(sql(`select count(*) from audit.log where action = 'media_settings' and actor_id = '${c.id}'`)) >= 1);
});

test('the copy of my data lists the photographs; a suspended member can read and delete but not add', async () => {
  const u = await member(), id = must(await send(u)).id, copy = must(await rpc(u, 'export_my_data'));
  assert.equal(copy.photos[0].id, id); assert.ok(copy.market && copy.vault_items.length === 2);
  sql(`update public.profiles set suspended = true where id = '${u.id}'`); fails(await send(u), 'account_suspended'); assert.ok((await get(u, id)).ok);
  sql(`update public.profiles set suspended = false where id = '${u.id}'`); must(await rpc(u, 'set_consent', {p_purpose: 'cloud_storage', p_granted: false, p_policy_version: 't'})); fails(await send(u), 'consent_required');
});
test('a new profile photograph replaces the old one', async () => {
  const u = await member(), one = must(await send(u, {module: 'profile', ref: '', role: 'profile'})).id, two = must(await send(u, {module: 'profile', ref: '', role: 'profile'})).id;
  fails(await get(u, one), 'unknown_photo'); assert.ok((await get(u, two)).ok); assert.equal((await storage(u)).photos, 1);
});
