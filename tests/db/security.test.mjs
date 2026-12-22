import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createUser, signIn, withMfa, rpc, rest, auth, DB_URL, PASSWORD} from '../helpers/stack.mjs';

const sql = q => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atc', q], {encoding: 'utf8'}).trim();
const item = (id, extra = {}) => ({id, base: 0, deleted: false, name: 'Coin ' + id, category: 'Νομίσματα', cost_cents: 100, value_cents: 200, notes: '', ...extra});
const sync = (u, changes = []) => rpc(u, 'sync_vault', {p_changes: changes});
const consent = (u, granted = true, purpose = 'cloud_storage') => rpc(u, 'set_consent', {p_purpose: purpose, p_granted: granted, p_policy_version: 't1'});
async function ready(prefix) { const u = await createUser(prefix); assert.ok((await consent(u)).ok); return u; }
async function admin() { const u = await createUser('admin'); sql(`insert into public.user_roles(user_id, role) values ('${u.id}', 'admin')`); return withMfa(u); }

test('public registration is disabled', async () => {
  const r = await auth('signup', {method: 'POST', body: {email: 'stranger@example.test', password: PASSWORD}});
  assert.ok(!r.ok, JSON.stringify(r.data));
});

test('a new account gets a profile', async () => {
  const u = await createUser();
  const r = await rest(u, 'profiles?select=id,locale');
  assert.deepEqual(r.data, [{id: u.id, locale: 'el'}]);
});

test('sync requires consent to cloud storage, and withdrawal stops it', async () => {
  const u = await createUser();
  assert.ok(!(await sync(u, [item('a')])).ok);
  assert.ok((await consent(u)).ok);
  assert.ok((await sync(u, [item('a')])).ok);
  await consent(u, false);
  assert.ok(!(await sync(u)).ok);
});

test('one account can never see or change another account', async () => {
  const [a, b] = [await ready('a'), await ready('b')];
  await sync(a, [item('same-id', {name: 'Secret of A'})]);
  assert.deepEqual((await sync(b)).data.items, []);
  assert.deepEqual((await rest(b, 'vault_items?select=*')).data, []);
  assert.deepEqual((await rest(b, `vault_items?user_id=eq.${a.id}&select=*`)).data, []);
  for (const table of ['profiles', 'consents', 'credit_ledger', 'subscriptions', 'user_roles', 'discovery_passes']) {
    const rows = (await rest(b, `${table}?select=*`)).data;
    assert.ok(rows.every(r => (r.user_id ?? r.id) === b.id), table);
  }
  // Same item id in B is a different item.
  await sync(b, [item('same-id', {name: 'Of B'})]);
  assert.equal((await sync(a)).data.items[0].name, 'Secret of A');
  assert.equal((await rpc(b, 'export_my_data')).data.vault_items.length, 1);
});

test('no direct writes to protected tables', async () => {
  const u = await ready('w');
  await sync(u, [item('a')]);
  const attempts = [
    ['vault_items', 'POST', {user_id: u.id, id: 'z', name: 'z', category: 'Άλλα'}],
    [`vault_items?user_id=eq.${u.id}`, 'PATCH', {name: 'x'}],
    [`vault_items?user_id=eq.${u.id}`, 'DELETE'],
    ['user_roles', 'POST', {user_id: u.id, role: 'admin'}],
    ['credit_ledger', 'POST', {user_id: u.id, delta: 1000, reason: 'x', idempotency_key: 'x'}],
    ['subscriptions', 'POST', {user_id: u.id, plan_id: 'dealer', status: 'test'}],
    [`profiles?id=eq.${u.id}`, 'PATCH', {suspended: false}],
    ['consents', 'POST', {user_id: u.id, purpose: 'marketing_email', granted: true, policy_version: 'x'}],
    [`plans?id=eq.starter`, 'PATCH', {monthly_cents: 1}],
  ];
  for (const [path, method, body] of attempts) {
    const r = await rest(u, path, {method, body, headers: {Prefer: 'return=representation'}});
    assert.ok(!r.ok, `${method} ${path} -> ${r.status}`);
  }
  assert.ok((await rest(u, `profiles?id=eq.${u.id}`, {method: 'PATCH', body: {display_name: 'Me'}})).ok);
});

test('anonymous visitors can read and call nothing', async () => {
  for (const table of ['profiles', 'vault_items', 'consents', 'credit_ledger', 'plans', 'user_roles'])
    assert.ok(!(await rest(null, `${table}?select=*`)).ok, table);
  for (const [fn, args] of [['sync_vault', {p_changes: []}], ['export_my_data', {}], ['delete_my_account', {p_confirm: 'DELETE'}],
    ['admin_list_users', {}], ['my_credits', {}], ['start_discovery_pass', {}], ['delete_my_cloud_vault', {}]])
    assert.ok(!(await rpc(null, fn, args)).ok, fn);
});

test('every table has RLS on, and future modules are not reachable', async () => {
  assert.equal(sql(`select coalesce(string_agg(n.nspname||'.'||c.relname, ','), '') from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind='r' and n.nspname in ('public','market','valuation','ai','audit') and not c.relrowsecurity`), '');
  assert.equal(sql(`select count(*) from information_schema.role_table_grants where grantee in ('anon','authenticated','PUBLIC') and table_schema in ('market','valuation','ai','audit')`), '0');
  assert.equal(sql(`select count(*)>=8 from information_schema.tables where table_schema in ('market','valuation','ai')`), 't');
  const u = await createUser();
  for (const schema of ['market', 'valuation', 'ai'])
    assert.ok(!(await rest(u, 'listings?select=*', {headers: {'Accept-Profile': schema}})).ok, schema);
});

test('external AI budget is zero and cannot be raised by accident', () => {
  assert.equal(sql('select cap_micro_eur, kill_switch from ai.budgets where scope_key = \'global\''), '0|t');
  assert.throws(() => sql(`update ai.budgets set cap_micro_eur = 1 where scope_key = 'global'`));
});

test('sync: create, update, delete and versions', async () => {
  const u = await ready('s');
  let r = (await sync(u, [item('a'), item('b')])).data;
  assert.deepEqual(r.items.map(i => [i.id, i.version]).sort(), [['a', 1], ['b', 1]]);
  r = (await sync(u, [item('a', {base: 1, name: 'New'}), item('b', {base: 1, deleted: true})])).data;
  const by = Object.fromEntries(r.items.map(i => [i.id, i]));
  assert.equal(by.a.version, 2); assert.equal(by.a.name, 'New');
  assert.equal(by.b.deleted, true); assert.equal(by.b.name, '', 'deleted content is erased');
  assert.deepEqual(r.conflicts, []);
});

test('sync: a stale write is reported as a conflict and changes nothing', async () => {
  const u = await ready('c');
  await sync(u, [item('a')]);
  await sync(u, [item('a', {base: 1, name: 'Device 1'})]);
  const r = (await sync(u, [item('a', {base: 1, name: 'Device 2'}), item('new')])).data;
  assert.deepEqual(r.conflicts, ['a']);
  assert.equal(r.items.find(i => i.id === 'a').name, 'Device 1');
  assert.ok(r.items.some(i => i.id === 'new'), 'other changes still apply');
  const del = (await sync(u, [item('a', {base: 1, deleted: true})])).data;
  assert.deepEqual(del.conflicts, ['a'], 'stale delete does not remove a newer edit');
});

test('sync: resending after a lost response is not a conflict', async () => {
  const u = await ready('r');
  await sync(u, [item('a')]);
  const r = (await sync(u, [item('a')])).data;
  assert.deepEqual(r.conflicts, []); assert.equal(r.items[0].version, 1);
});

test('sync: invalid input and the 1000 item limit are rejected as a whole', async () => {
  const u = await ready('l');
  for (const bad of [item('x', {name: ''}), item('x', {name: 'n'.repeat(121)}), item('x', {category: 'bad'}),
    item('x', {cost_cents: -1}), item('x', {cost_cents: 10_000_000_001}), item('x', {notes: 'n'.repeat(1001)}), item('')])
    assert.ok(!(await sync(u, [item('ok'), bad])).ok, JSON.stringify(bad).slice(0, 80));
  assert.deepEqual((await sync(u)).data.items, []);
  assert.ok((await sync(u, Array.from({length: 1000}, (_, i) => item('i' + i)))).ok);
  assert.ok(!(await sync(u, [item('one-more')])).ok);
});

test('discovery pass: once, 3 credits, 7 days, no payment', async () => {
  const u = await createUser();
  assert.equal((await rpc(u, 'my_credits')).data, 0);
  assert.ok((await rpc(u, 'start_discovery_pass')).ok);
  assert.equal((await rpc(u, 'my_credits')).data, 3);
  assert.ok(!(await rpc(u, 'start_discovery_pass')).ok);
  const [p] = (await rest(u, 'discovery_passes?select=started_at,expires_at')).data;
  assert.equal(Date.parse(p.expires_at) - Date.parse(p.started_at), 7 * 864e5);
  assert.throws(() => sql(`update public.credit_ledger set delta = 100 where user_id = '${u.id}'`), /append-only/);
  sql(`alter table public.credit_ledger disable trigger ledger_immutable;
    update public.credit_ledger set expires_at = now() - interval '1 second' where user_id = '${u.id}';
    alter table public.credit_ledger enable trigger ledger_immutable;`);
  assert.equal((await rpc(u, 'my_credits')).data, 0);
});

test('plans carry the approved prices', async () => {
  const u = await createUser();
  const r = (await rest(u, 'plans?select=id,monthly_cents,annual_cents,monthly_credits&order=monthly_cents')).data;
  assert.deepEqual(r.map(p => Object.values(p)), [['starter', 299, 2999, 15], ['collector', 499, 4999, 35], ['intelligence', 899, 8999, 80], ['dealer', 1999, 19999, 180]]);
});

test('admin functions need the admin role AND a second factor', async () => {
  const normal = await withMfa(await createUser());
  assert.ok(!(await rpc(normal, 'admin_list_users')).ok, 'normal user');
  const u = await createUser('noMfa'); sql(`insert into public.user_roles(user_id, role) values ('${u.id}', 'admin')`);
  assert.ok(!(await rpc(u, 'admin_list_users')).ok, 'admin without MFA');
  assert.ok((await rpc(await admin(), 'admin_list_users')).ok);
});

test('admin sees counts, never collection contents; actions are audited', async () => {
  const boss = await admin();
  const u = await ready('m');
  await sync(u, [item('a', {name: 'PrivateName'})]);
  const list = (await rpc(boss, 'admin_list_users')).data;
  assert.equal(list.find(x => x.id === u.id).item_count, 1);
  assert.ok(!JSON.stringify(list).includes('PrivateName'));
  assert.deepEqual((await rest(boss, 'vault_items?select=*')).data, []);

  assert.ok((await rpc(boss, 'admin_grant_credits', {p_user: u.id, p_amount: 5, p_key: 'k-' + u.id})).ok);
  assert.ok((await rpc(boss, 'admin_grant_credits', {p_user: u.id, p_amount: 5, p_key: 'k-' + u.id})).ok, 'repeat');
  assert.equal((await rpc(u, 'my_credits')).data, 5, 'granted once');
  assert.ok((await rpc(boss, 'admin_set_test_plan', {p_user: u.id, p_plan: 'collector'})).ok);
  assert.equal((await rest(u, 'subscriptions?select=plan_id,status')).data[0].status, 'test');

  assert.ok((await rpc(boss, 'admin_set_suspended', {p_user: u.id, p_suspended: true})).ok);
  assert.ok(!(await sync(u, [item('b')])).ok, 'suspended cannot write');
  assert.equal((await rpc(u, 'export_my_data')).data.vault_items.length, 1, 'suspended can still export');
  assert.ok(!(await rpc(boss, 'admin_set_suspended', {p_user: boss.id, p_suspended: true})).ok, 'not yourself');

  const log = (await rpc(boss, 'admin_audit', {p_limit: 50})).data;
  assert.ok(['grant_credits', 'set_test_plan', 'set_suspended'].every(a => log.some(l => l.action === a && l.target_id === u.id)));
});

test('a user can delete the cloud copy only', async () => {
  const u = await ready('d');
  await sync(u, [item('a')]);
  assert.ok((await rpc(u, 'delete_my_cloud_vault')).ok);
  const after = await sync(u, [item('a')]);
  assert.equal(after.data.message, 'consent_required', 'another device cannot silently upload it again');
  await consent(u);
  assert.deepEqual((await sync(u)).data.items, []);
});

test('account deletion needs confirmation and removes all personal data', async () => {
  const [u, other] = [await ready('del'), await ready('keep')];
  await sync(u, [item('a')]); await sync(other, [item('a')]);
  await rpc(u, 'start_discovery_pass');
  assert.ok(!(await rpc(u, 'delete_my_account', {p_confirm: 'yes'})).ok);
  assert.ok((await rpc(u, 'delete_my_account', {p_confirm: 'DELETE'})).ok);
  await assert.rejects(signIn(u.email));
  for (const t of ['auth.users:id', 'public.profiles:id', 'public.vault_items:user_id', 'public.consents:user_id', 'public.credit_ledger:user_id', 'public.discovery_passes:user_id']) {
    const [table, col] = t.split(':');
    assert.equal(sql(`select count(*) from ${table} where ${col} = '${u.id}'`), '0', table);
  }
  assert.equal((await sync(other)).data.items.length, 1);
});

test('account deletion with a second factor requires that factor', async () => {
  const u = await createUser();
  const strong = await withMfa(u);
  const weak = await signIn(u.email);
  assert.ok(!(await rpc(weak, 'delete_my_account', {p_confirm: 'DELETE'})).ok);
  assert.ok((await rpc(strong, 'delete_my_account', {p_confirm: 'DELETE'})).ok);
});

test('consent history cannot be flooded', async () => {
  const u = await createUser();
  await consent(u); await consent(u); await consent(u);
  assert.equal((await rest(u, 'consents?select=id')).data.length, 1, 'repeating a choice adds nothing');
  sql(`insert into public.consents(user_id, purpose, granted, policy_version)
       select '${u.id}', 'marketing_email', false, 'x' from generate_series(1, 200)`);
  assert.equal((await consent(u, false)).data.message, 'too_many_changes');
});

test('with a second factor, the password alone opens nothing', async () => {
  const full = await withMfa(await ready('mfa-data'));
  assert.ok((await sync(full, [item('a')])).ok);
  const passwordOnly = await signIn(full.email);
  for (const [fn, args] of [['sync_vault', {p_changes: [item('b')]}], ['export_my_data', {}], ['my_credits', {}],
    ['set_consent', {p_purpose: 'cloud_storage', p_granted: false, p_policy_version: 't1'}], ['delete_my_cloud_vault', {}]]) {
    const r = await rpc(passwordOnly, fn, args);
    assert.equal(r.data?.message, 'mfa_required', fn);
  }
  for (const table of ['profiles', 'consents', 'vault_items', 'subscriptions', 'credit_ledger', 'discovery_passes', 'user_roles'])
    assert.deepEqual((await rest(passwordOnly, `${table}?select=*`)).data, [], table);
  await rest(passwordOnly, `profiles?id=eq.${full.id}`, {method: 'PATCH', body: {display_name: 'intruder'}});
  assert.equal((await rest(full, 'profiles?select=display_name')).data[0].display_name, '');
  assert.equal((await sync(full)).data.items.length, 1);
});

test('sync: every category in the registry is accepted, with its details', async () => {
  const {categories, fields} = JSON.parse(readFileSync(new URL('../../config/categories.json', import.meta.url)));
  const u = await ready('reg');
  const rows = categories.map(c => item(c.id, {category: c.value, details: Object.fromEntries(c.fields.map(f => {
    const d = fields[f];
    return [d.key ?? f, d.type === 'number' ? 1 : d.type === 'select' ? d.options[0][0] : 'x'.repeat(120)];
  }))}));
  const r = await sync(u, rows);
  assert.ok(r.ok, JSON.stringify(r.data));
  assert.equal(r.data.items.length, categories.length);
  assert.deepEqual(r.data.items.find(i => i.id === 'bars').details, rows.find(i => i.id === 'bars').details);
  assert.deepEqual((await rpc(u, 'export_my_data')).data.vault_items.find(i => i.id === 'bars').details.metal, 'gold');
});

test('sync: a client without details keeps what is stored, and a changed category drops them', async () => {
  const u = await ready('old');
  await sync(u, [item('a', {details: {metal: 'silver'}})]);
  let r = (await sync(u, [item('a', {base: 1, name: 'Renamed by old app'})])).data;
  assert.deepEqual(r.conflicts, []);
  assert.deepEqual(r.items[0].details, {metal: 'silver'});
  r = (await sync(u, [item('a', {base: 2, category: 'Άλλα'})])).data;
  assert.deepEqual(r.items[0].details, {});
});

test('sync: deleting erases details, and unsafe details are rejected', async () => {
  const u = await ready('det');
  for (const details of [[], 'text', 5, {a: {b: 1}}, {a: [1]}, {a: true}, {a: null}, {a: 'x'.repeat(5000)}])
    assert.ok(!(await sync(u, [item('x', {details})])).ok, JSON.stringify(details).slice(0, 60));
  await sync(u, [item('a', {details: {serial: 'S1'}})]);
  const r = (await sync(u, [item('a', {base: 1, deleted: true})])).data;
  assert.deepEqual(r.items[0].details, {});
});

test('rows written before the details column get an empty object', () => {
  assert.equal(sql(`select column_default || '|' || is_nullable from information_schema.columns
    where table_schema = 'public' and table_name = 'vault_items' and column_name = 'details'`), "'{}'::jsonb|NO");
});
