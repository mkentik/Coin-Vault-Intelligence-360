// Community Free Edition against a LOCAL Supabase stack: one free entitlement for everybody, old records kept.
import test, {beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createUser, signIn, withMfa, rpc, rest, service, API, PUBLISHABLE, DB_URL} from '../helpers/stack.mjs';
import {sampleJpeg} from '../helpers/pictures.mjs';

const sql = q => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atc', q], {encoding: 'utf8'}).trim();
const must = r => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const reset = () => sql(`delete from media.settings; insert into media.settings (uploads_open, sync_open) values (true, true); delete from media.totals; delete from media.assets;
  update ai.settings set kill_switch = false, global_daily_cap_micro = 1000000, user_daily_cap_micro = 500000`);
beforeEach(reset);
after(() => sql('update ai.settings set kill_switch = true'));

const accounts = () => Number(sql('select count(*) from public.profiles'));
async function member(plan) {
  const u = await createUser('free');
  if (plan) sql(`insert into public.subscriptions (user_id, plan_id, status) values ('${u.id}', '${plan}', 'test')`);
  must(await rpc(u, 'set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: 't'}));
  must(await rpc(u, 'sync_vault', {p_changes: [{id: 'item-1', base: 0, deleted: false, name: 'x', category: 'Νομίσματα', cost_cents: 1, value_cents: 1, notes: '', details: {}}]}));
  return u;
}
async function admin() { const u = await createUser('admin'); sql(`insert into public.user_roles (user_id, role) values ('${u.id}', 'admin')`); return withMfa(u); }
let n = 5000;
async function send(u, pad = 0) {
  const form = new FormData(), seed = n++; form.set('meta', JSON.stringify({id: randomUUID(), module: 'vault', ref: 'item-1', role: 'front'}));
  form.set('thumb', new Blob([sampleJpeg({seed})])); form.set('hd', new Blob([sampleJpeg({seed, pad})]));
  const r = await fetch(API + '/functions/v1/media', {method: 'POST', headers: {apikey: PUBLISHABLE, Authorization: 'Bearer ' + u.token}, body: form});
  return {ok: r.ok, data: await r.json()};
}
const refused = (r, code) => { assert.equal(r.ok, false); assert.equal(r.data.message, code); };
// Occupies space without uploading.
const occupy = (u, bytes) => sql(`with a as (insert into media.assets (id, user_id, module, ref, status, sha256) values (gen_random_uuid(), '${u.id}', 'vault', 'item-9', 'stored', 'x') returning id)
  insert into media.files (asset_id, kind, mime, bytes) select id, 'hd', 'image/webp', ${bytes} from a`);
const space = async u => must(await rpc(u, 'community_space'));
const reserve = async (u, o = {}) => must(await service('ai_reserve', {p_user: u.id, p_action: 'identify', p_key: randomUUID(), p_hash: randomUUID(), p_advanced: false, p_images: 0, ...o}));

test('every account has the same free space, also an old test plan, an ended trial and an old package', async () => {
  const old = await member('dealer'), none = await member(), trial = await member();
  sql(`insert into public.discovery_passes (user_id, started_at, expires_at) values ('${trial.id}', now() - interval '9 days', now() - interval '2 days');
       insert into media.package_orders (user_id, package_id, period, price_cents, ends_at) values ('${old.id}', 'plus25', 'year', 0, now() + interval '1 year')`);
  for (const u of [old, none, trial]) {
    const s = must(await rpc(u, 'media_storage')); assert.deepEqual([s.plan, s.included, s.extra], ['community', 25e6, 0]);
    must(await send(u));
  }
});

test('old plans, passes, credits and packages stay in the database and in the export', async () => {
  const u = await member('collector');
  sql(`insert into public.discovery_passes (user_id, expires_at) values ('${u.id}', now()); insert into public.credit_ledger (user_id, delta, reason, idempotency_key) values ('${u.id}', 7, 'admin', 'old');
       insert into media.package_orders (user_id, package_id, period, price_cents, ends_at) values ('${u.id}', 'plus2', 'month', 99, now())`);
  must(await rpc(u, 'ai_access')); await reserve(u);
  const x = must(await rpc(u, 'export_my_data'));
  assert.deepEqual([x.subscription.plan_id, x.credit_ledger.map(l => l.delta), !!x.discovery_pass, x.storage_packages.length], ['collector', [7], true, 1]);
  assert.equal(sql('select count(*) from public.plans'), '4');
});

test('nothing can be bought, started, assigned or repriced', async () => {
  const u = await member('starter'), a = await admin();
  for (const [who, fn, args] of [[u, 'start_discovery_pass', {}], [u, 'media_order', {p_package: 'plus2', p_period: 'month', p_agree: true}],
    [a, 'admin_set_test_plan', {p_user: u.id, p_plan: 'dealer'}], [a, 'admin_grant_credits', {p_user: u.id, p_amount: 1, p_key: 'k'}],
    [a, 'admin_ai_plan', {p_id: 'starter', p_monthly_cents: 1, p_annual_cents: 1, p_monthly_credits: 1}], [a, 'admin_media_package', {p_user: u.id, p_package: 'plus2'}]]) {
    const r = await rpc(who, fn, args); assert.equal(r.ok, false, fn); assert.equal(r.data.code, '42501', fn + JSON.stringify(r.data));
  }
  assert.throws(() => sql('update media.settings set packages_open = true'));
  assert.throws(() => sql("update public.plans set purchasable = true where id = 'starter'"));
});

test('a member above the free space keeps, reads and deletes every photograph, and only new uploads stop', async () => {
  const u = await member('dealer'), id = must(await send(u)).id;
  occupy(u, 80e6);
  assert.equal((await space(u)).available, 0);
  refused(await send(u), 'storage_full');
  const r = await fetch(`${API}/functions/v1/media?id=${id}&kind=hd`, {headers: {apikey: PUBLISHABLE, Authorization: 'Bearer ' + u.token}});
  assert.ok(r.ok); await r.arrayBuffer();
  assert.equal(must(await rpc(u, 'media_storage')).photos, 2);
  assert.equal(must(await rpc(u, 'export_my_data')).photos.length, 2);
  must(await rpc(u, 'media_remove', {p_ids: [id]}));
});

test('the shared space: a reserved part for every account, the rest first come first served', async () => {
  const a = await member(), b = await member();
  // Room for every reserved part and 2 MB more.
  sql(`update media.settings set community_reserved_bytes = 1000000, community_pool_bytes = ${accounts() * 1e6 + 2e6}, global_cap_bytes = 900000000`);
  assert.deepEqual(await space(a), {limit: 25e6, reserved: 1e6, available: 3e6});
  occupy(a, 2.9e6);
  assert.equal((await space(a)).available, 1e5);
  assert.equal((await space(b)).available, 1.1e6, 'the reserved part of b is untouched');
  refused(await send(a, 200000), 'platform_limit');
  must(await send(b, 200000));
  // More accounts than the space was planned for: the reserved part still works, the shared part is gone.
  sql('update media.settings set community_pool_bytes = 1');
  assert.equal((await space(a)).available, 0); refused(await send(a), 'platform_limit');
  assert.ok((await space(b)).available > 700000); must(await send(b));
});

test('parallel uploads cannot pass the shared space together', async () => {
  const us = []; for (let i = 0; i < 4; i++) us.push(await member());
  sql(`update media.settings set community_reserved_bytes = 0, community_pool_bytes = 250000`);
  const rs = await Promise.all(us.map(u => send(u, 100000)));
  assert.equal(rs.filter(r => r.ok).length, 2); assert.ok(rs.filter(r => !r.ok).every(r => r.data.message === 'platform_limit'));
  assert.ok(Number(sql('select sum(bytes) from media.files')) <= 250000);
});

test('the shown available space never exceeds the platform cap', async () => {
  const u = await member();
  sql('update media.settings set community_reserved_bytes = 0, community_pool_bytes = 900000000, global_cap_bytes = 0');
  assert.equal((await space(u)).available, 0); refused(await send(u), 'platform_limit');
});

test('AI tools: no credits, one free entitlement with a daily limit, and every stop still works', async () => {
  const u = await member('dealer'), before = sql('select count(*) from public.credit_ledger');
  const r = await reserve(u); assert.deepEqual([r.ok, r.credits, r.provider], [true, 0, 'sim']);
  assert.equal((await reserve(u)).reason, 'request_in_flight');
  const s = must(await service('ai_settle', {p_id: r.id, p_outcome: 'ok', p_input_tokens: 500, p_output_tokens: 100, p_images: 0, p_billed_retries: 0, p_latency_ms: 1, p_result: null, p_error: null}));
  assert.equal(s.credits, 0); assert.equal(sql('select count(*) from public.credit_ledger'), before);
  assert.equal(sql(`select entitlement || is_trial from ai.reservations r join ai.spend_ledger l on l.reservation_id = r.id where r.user_id = '${u.id}' limit 1`), 'communityfalse');
  assert.equal((await reserve(u, {p_advanced: true})).reason, 'advanced_not_permitted');
  sql(`insert into ai.spend_ledger (user_id, entry, amount_micro, day, provider_id) values ('${u.id}', 'reserve', 30000, ai.today(), 'sim')`);
  assert.equal((await reserve(u)).reason, 'user_daily_limit');
  sql('update ai.settings set kill_switch = true'); assert.equal((await reserve(await member())).reason, 'kill_switch');
  assert.throws(() => sql('update ai.budgets set cap_micro_eur = 1')); assert.throws(() => sql("update media.providers set enabled = true where id = 'r2'"));
  const a = must(await rpc(u, 'ai_access')); assert.deepEqual([a.plan, a.pass], ['community', null]);
});

test('new accounts stop at the pilot limit and when no reserved part is free', async () => {
  const hook = ip => sql(`select coalesce(public.before_user_created('{"metadata":{"ip_address":"${ip}"}}'::jsonb)->'error'->>'message', 'ok')`);
  sql(`update media.settings set community_accounts = least(1000, ${accounts()})`); assert.equal(hook('10.0.0.1'), 'community_full');
  sql(`update media.settings set community_accounts = 1000`);
  sql(`update media.settings set community_reserved_bytes = 100000, community_pool_bytes = ${accounts() * 1e5 + 1e5}`); assert.equal(hook('10.0.0.2'), 'ok');
  sql(`update media.settings set community_pool_bytes = ${accounts() * 1e5 + 1e5 - 1}`); assert.equal(hook('10.0.0.3'), 'community_full');
  assert.equal(sql(`select column_default from information_schema.columns where table_schema = 'media' and column_name = 'community_accounts'`), '100');
  sql('delete from ai.signup_attempts where true');
});

test('the capacity report is for the administrator only and holds numbers only', async () => {
  const u = await member(), a = await admin(); occupy(u, 7e6);
  assert.equal((await rpc(u, 'admin_community')).ok, false); assert.equal((await rpc(null, 'community_space')).ok, false); assert.equal((await rpc(null, 'admin_community')).ok, false);
  sql(`update media.settings set community_reserved_bytes = 1000000, community_accounts = 1000, community_pool_bytes = ${accounts() * 1e6 + 6e6 + 3.5e6}`);
  const d = must(await rpc(a, 'admin_community'));
  assert.deepEqual([d.accounts, d.committed, d.places], [accounts(), accounts() * 1e6 + 6e6, 3]);
  assert.ok(d.database_bytes > 1e6 && d.over_limit === 0); assert.ok(Object.values(d).every(v => typeof v === 'number'));
});

test('roles, second factor and row security do not depend on the free entitlement', async () => {
  const u = await member('dealer'), other = await member();
  assert.equal((await rpc(u, 'admin_list_users')).ok, false);
  assert.deepEqual(must(await rest(u, 'vault_items?select=user_id')).map(x => x.user_id), [u.id]);
  assert.deepEqual(must(await rest(other, 'subscriptions?select=*')), []);
  await withMfa(u); // a member with a second factor must use it
  const first = await signIn(u.email);
  assert.match(JSON.stringify((await rpc(first, 'community_space')).data), /mfa_required/);
});
