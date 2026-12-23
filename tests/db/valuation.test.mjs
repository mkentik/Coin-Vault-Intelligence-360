// Comparable prices typed by the user, and the estimate made from them, against a LOCAL Supabase stack.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createUser, withMfa, signIn, rpc, rest, DB_URL} from '../helpers/stack.mjs';

const sql = q => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atc', q], {encoding: 'utf8'}).trim();
const must = r => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const fails = (r, code) => { assert.equal(r.ok, false, JSON.stringify(r.data)); assert.equal(r.data.message, code); };
const daysAgo = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

const ITEM = 'coin-1';
const change = (o = {}) => ({id: ITEM, base: 0, deleted: false, name: 'Δραχμή 1901', category: 'Νομίσματα', cost_cents: 1000, value_cents: 2000, notes: '', ...o});
async function collector() {
  const u = await createUser('val');
  must(await rpc(u, 'set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: 'test'}));
  must(await rpc(u, 'sync_vault', {p_changes: [change()]}));
  return u;
}
let serial = 0;
const comp = (o = {}) => ({item_id: ITEM, kind: 'sold', source_type: 'auction', source_name: 'Οίκος ' + (++serial), rights_basis: 'public_page',
  amount: 10000, currency: 'EUR', price_basis: 'total', observed_on: daysAgo(30), grade_match: 'same', ...o});
const save = (u, o) => rpc(u, 'save_comparable', {p: comp(o)});
const add = async (u, o) => must(await save(u, o));
const view = async u => must(await rpc(u, 'item_valuation', {p_item: ITEM}));
const only = async o => { const u = await collector(); await add(u, o); return (await view(u)).comparables[0]; };

test('no prices means no estimate and no invented number', async () => {
  const v = await view(await collector());
  assert.equal(v.estimate.state, 'insufficient');
  assert.equal(v.estimate.median_cents, null);
  assert.equal(v.estimate.sold_count, 0);
  assert.equal(v.estimate.needed, 3);
  assert.equal(v.asking.count, 0);
});

test('two sales are not enough; the third gives the middle price and the range', async () => {
  const u = await collector();
  await add(u, {amount: 10000}); await add(u, {amount: 14000});
  assert.equal((await view(u)).estimate.state, 'insufficient');
  await add(u, {amount: 11000});
  const e = (await view(u)).estimate;
  assert.deepEqual([e.state, e.low_cents, e.median_cents, e.high_cents, e.sold_count], ['ok', 10000, 11000, 14000, 3]);
  assert.equal(e.confidence, 'low');
});

test('asking prices never change the estimate and are shown apart', async () => {
  const u = await collector();
  for (const amount of [10000, 11000, 12000]) await add(u, {amount});
  const before = (await view(u)).estimate;
  for (const amount of [90000, 95000, 99000]) await add(u, {amount, kind: 'asking'});
  const v = await view(u);
  assert.deepEqual(v.estimate, before);
  assert.deepEqual([v.asking.count, v.asking.low_cents, v.asking.median_cents, v.asking.high_cents], [3, 90000, 95000, 99000]);
  const w = await collector();
  for (let i = 0; i < 5; i++) await add(w, {kind: 'asking'});
  assert.equal((await view(w)).estimate.state, 'insufficient');
});

test('only the same condition counts; better, worse and unknown stay visible but outside', async () => {
  const u = await collector();
  for (const grade_match of ['better', 'worse', 'unknown']) await add(u, {grade_match});
  const v = await view(u);
  assert.deepEqual(v.comparables.map(c => c.status), ['other_grade', 'other_grade', 'other_grade']);
  assert.equal(v.estimate.sold_count, 0);
});

test('the buyer premium is added to a hammer price; without it the price is left out', async () => {
  assert.deepEqual([(await only({price_basis: 'hammer', premium_percent: 20})).eur_cents], [12000]);
  const c = await only({price_basis: 'hammer'});
  assert.deepEqual([c.status, c.eur_cents], ['fees_unknown', null]);
  assert.equal((await only({price_basis: 'hammer', premium_percent: 0})).eur_cents, 10000);
});

test('a foreign price needs a rate of about the same date', async () => {
  const usd = {currency: 'USD', amount: 11000};
  assert.equal((await only({...usd, fx_rate: 1.1, fx_date: daysAgo(30)})).eur_cents, 10000);
  assert.deepEqual([(await only(usd)).status], ['fx_missing']);
  assert.deepEqual([(await only({...usd, fx_rate: 1.1, fx_date: daysAgo(100)})).status], ['fx_far']);
  // The yen has no cents: 16000 minor units are 16000 yen.
  assert.equal((await only({currency: 'JPY', amount: 16000, fx_rate: 160, fx_date: daysAgo(30)})).eur_cents, 10000);
});

test('sales older than five years stay out and an old newest sale gives a warning', async () => {
  assert.equal((await only({observed_on: daysAgo(6 * 365)})).status, 'too_old');
  const u = await collector();
  for (let i = 0; i < 3; i++) await add(u, {observed_on: daysAgo(500 + i)});
  const e = (await view(u)).estimate;
  assert.equal(e.state, 'ok');
  assert.ok(e.warnings.includes('stale'));
  const fresh = await collector();
  for (let i = 0; i < 3; i++) await add(fresh);
  assert.ok(!(await view(fresh)).estimate.warnings.includes('stale'));
});

test('the same sale typed twice counts once', async () => {
  const u = await collector();
  const same = {source_name: 'Οίκος Χ', observed_on: daysAgo(10)};
  await add(u, same); await add(u, {...same, source_name: ' οίκος χ '});
  const v = await view(u);
  assert.equal(v.estimate.sold_count, 1);
  assert.deepEqual(v.comparables.map(c => c.status).sort(), ['duplicate', 'used']);
});

test('confidence follows the number of sales, sources, dates and spread', async () => {
  const u = await collector();
  for (const amount of [10000, 10100, 10200, 10300, 10400]) await add(u, {amount});
  assert.equal((await view(u)).estimate.confidence, 'medium');
  for (const amount of [10000, 10100, 10200]) await add(u, {amount});
  assert.equal((await view(u)).estimate.confidence, 'high');
  const one = await collector();
  for (let i = 0; i < 9; i++) await add(one, {source_name: 'Ένας οίκος', amount: 10000 + i});
  const e = (await view(one)).estimate;
  assert.equal(e.confidence, 'low');
  assert.ok(e.warnings.includes('one_source'));
  const wide = await collector();
  for (let i = 1; i < 10; i++) await add(wide, {amount: i * 10000});
  assert.equal((await view(wide)).estimate.confidence, 'low');
  assert.ok((await view(wide)).estimate.warnings.includes('wide_range'));
});

test('the server refuses invalid prices', async () => {
  const u = await collector();
  for (const bad of [{kind: 'estimate'}, {kind: null}, {amount: 0}, {amount: -5}, {amount: 1.5}, {amount: 'abc'}, {amount: null}, {amount: 1e13},
    {currency: 'XXX'}, {currency: null}, {source_name: '  '}, {source_name: 'x'.repeat(121)}, {source_name: null}, {source_type: 'x'}, {rights_basis: null},
    {source_url: 'javascript:alert(1)'}, {source_url: 'http://x.gr'}, {source_url: 'https://x.gr/a b'}, {source_url: 'https://user:pw@x.gr/'}, {observed_on: daysAgo(-5)}, {observed_on: '1700-01-01'}, {observed_on: 'χθες'},
    {observed_on: null}, {grade_match: 'x'}, {price_basis: 'x'}, {premium_percent: 101}, {premium_percent: -1}, {fx_rate: 1.1}, {fx_rate: 0, fx_date: daysAgo(1)},
    {price_basis: 'total', premium_percent: 20}, {currency: 'EUR', fx_rate: 2, fx_date: daysAgo(30)},
    {note: 'x'.repeat(501)}, {grade: 'x'.repeat(61)}]) fails(await save(u, bad), 'invalid_comparable');
  fails(await rpc(u, 'save_comparable', {p: [1]}), 'invalid_comparable');
  fails(await save(u, {item_id: 'nothing'}), 'unknown_item');
  assert.equal((await view(u)).comparables.length, 0);
});

test('a price can be changed and deleted by its owner only', async () => {
  const [a, b] = [await collector(), await collector()];
  const id = await add(a, {amount: 10000});
  assert.equal(await add(a, {id, amount: 20000}), id);
  assert.deepEqual((await view(a)).comparables.map(c => c.amount), [20000]);
  fails(await save(b, {id, amount: 1}), 'unknown_comparable');
  fails(await rpc(b, 'delete_comparable', {p_id: id}), 'unknown_comparable');
  assert.equal((await view(b)).comparables.length, 0);
  assert.equal((await view(a)).comparables[0].amount, 20000);
  must(await rpc(a, 'delete_comparable', {p_id: id}));
  assert.equal((await view(a)).comparables.length, 0);
});

test('another account, a visitor and direct reads get nothing', async () => {
  const [a, b] = [await collector(), await createUser('other')];
  await add(a, {source_name: 'ΜΥΣΤΙΚΗ ΠΗΓΗ'});
  fails(await rpc(b, 'item_valuation', {p_item: ITEM}), 'unknown_item');
  assert.ok(!JSON.stringify(must(await rpc(b, 'export_my_data'))).includes('ΜΥΣΤΙΚΗ'));
  for (const fn of [['item_valuation', {p_item: ITEM}], ['save_valuation', {p_item: ITEM}], ['save_comparable', {p: comp()}], ['admin_sources', {}]])
    assert.equal((await rpc(null, ...fn)).ok, false, fn[0]);
  for (const t of ['user_comparables', 'revisions', 'sources', 'comparables']) for (const who of [a, null]) {
    assert.equal((await rest(who, t)).ok, false, t);
    assert.equal((await rest(who, t, {headers: {'Accept-Profile': 'valuation'}})).ok, false, t);
  }
});

test('consent, suspension and the second factor are enforced', async () => {
  const u = await collector();
  const id = await add(u);
  must(await rpc(u, 'set_consent', {p_purpose: 'cloud_storage', p_granted: false, p_policy_version: 'test'}));
  fails(await save(u), 'consent_required');
  fails(await rpc(u, 'save_valuation', {p_item: ITEM}), 'consent_required');
  must(await rpc(u, 'delete_comparable', {p_id: id})); // deleting own data needs no consent
  must(await rpc(u, 'set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: 'test'}));
  sql(`update public.profiles set suspended = true where id = '${u.id}'`);
  fails(await save(u), 'account_suspended');
  sql(`update public.profiles set suspended = false where id = '${u.id}'`);
  await withMfa(u);
  const weak = await signIn(u.email);
  fails(await save(weak), 'mfa_required');
  fails(await rpc(weak, 'item_valuation', {p_item: ITEM}), 'mfa_required');
});

test('a saved valuation keeps its numbers and its evidence after the prices change', async () => {
  const u = await collector();
  fails(await rpc(u, 'save_valuation', {p_item: ITEM}), 'insufficient_evidence');
  const ids = []; for (const amount of [10000, 11000, 12000]) ids.push(await add(u, {amount}));
  await add(u, {amount: 99900, kind: 'asking'});
  must(await rpc(u, 'save_valuation', {p_item: ITEM}));
  must(await rpc(u, 'save_valuation', {p_item: ITEM})); // nothing changed: no second copy
  must(await rpc(u, 'delete_comparable', {p_id: ids[0]}));
  await add(u, {amount: 30000});
  must(await rpc(u, 'save_valuation', {p_item: ITEM}));
  const r = (await view(u)).revisions;
  assert.deepEqual(r.map(x => x.estimate.median_cents), [12000, 11000]);
  assert.deepEqual(r[1].evidence.map(x => x.eur_cents).sort(), [10000, 11000, 12000]);
  assert.ok(r[0].estimate.method);
  // The collection item itself is not changed by the server.
  assert.equal(sql(`select value_cents from public.vault_items where user_id = '${u.id}'`), '2000');
});

test('export holds prices and valuations; deleting the item, the cloud copy or the account erases them', async () => {
  const left = u => sql(`select (select count(*) from valuation.user_comparables where user_id = '${u.id}') || '/' || (select count(*) from valuation.revisions where user_id = '${u.id}')`);
  const filled = async () => { const u = await collector(); for (let i = 0; i < 3; i++) await add(u); must(await rpc(u, 'save_valuation', {p_item: ITEM})); assert.equal(left(u), '3/1'); return u; };
  const a = await filled();
  const out = must(await rpc(a, 'export_my_data'));
  assert.deepEqual([out.comparables.length, out.valuations.length, out.vault_items.length], [3, 1, 1]);
  assert.ok(!JSON.stringify(out.comparables).includes(a.id));
  must(await rpc(a, 'sync_vault', {p_changes: [change({base: 1, deleted: true})]}));
  assert.equal(left(a), '0/0');
  const b = await filled(); must(await rpc(b, 'delete_my_cloud_vault')); assert.equal(left(b), '0/0');
  const c = await filled(); must(await rpc(c, 'delete_my_account', {p_confirm: 'DELETE'})); assert.equal(left(c), '0/0');
});

test('editing the item keeps its prices', async () => {
  const u = await collector();
  await add(u);
  must(await rpc(u, 'sync_vault', {p_changes: [change({base: 1, name: 'Νέο όνομα'})]}));
  assert.equal((await view(u)).comparables.length, 1);
});

test('limits hold, also with simultaneous requests', async () => {
  const u = await collector();
  sql(`insert into valuation.user_comparables (user_id, item_id, kind, source_type, source_name, rights_basis, amount, currency, price_basis, observed_on, grade_match)
       select '${u.id}', '${ITEM}', 'sold', 'other', 'x' || g, 'own_record', 100, 'EUR', 'total', current_date, 'same' from generate_series(1, 58) g`);
  const r = await Promise.all(Array.from({length: 6}, () => save(u)));
  assert.equal(r.filter(x => x.ok).length, 2);
  assert.ok(r.filter(x => !x.ok).every(x => x.data.message === 'comparable_limit'));
});

test('the source registry is for the administrator and gates shared prices', async () => {
  const plain = await createUser('plain');
  fails(await rpc(plain, 'admin_sources'), 'admin_requires_role_and_mfa');
  const boss = await createUser('boss');
  sql(`insert into public.user_roles(user_id, role) values ('${boss.id}', 'admin')`);
  fails(await rpc(boss, 'admin_save_source', {p: {}}), 'admin_requires_role_and_mfa');
  const adm = await withMfa(boss);
  const src = {name: 'Δοκιμαστική πηγή', url: 'https://example.org/', licence: 'Άγνωστη', rights_holder: '', attribution: '', allowed_use: 'none', retention_days: null, usage_allowed: false};
  const id = must(await rpc(adm, 'admin_save_source', {p: src}));
  const shared = `insert into valuation.comparables (source_id, kind, amount_cents, currency, observed_on, source_url) values ('${id}', 'sold', 1, 'EUR', current_date, 'https://example.org/1')`;
  assert.throws(() => sql(shared), /source_not_licensed/);
  fails(await rpc(adm, 'admin_save_source', {p: {...src, id, usage_allowed: true}}), 'invalid_source'); // no permitted use, no rights holder
  must(await rpc(adm, 'admin_save_source', {p: {...src, id, usage_allowed: true, licence: 'Γραπτή άδεια 1/2026', rights_holder: 'Εκδότης', allowed_use: 'display', retention_days: 365}}));
  sql(shared);
  const row = must(await rpc(adm, 'admin_sources')).find(s => s.id === id);
  assert.deepEqual([row.usage_allowed, row.allowed_use, row.retention_days, !!row.reviewed_at], [true, 'display', 365, true]);
  assert.equal(sql(`select count(*) from audit.log where action = 'save_source' and actor_id = '${boss.id}'`), '2');
  fails(await rpc(adm, 'admin_save_source', {p: {...src, url: 'javascript:1'}}), 'invalid_source');
  sql(`delete from valuation.comparables where source_id = '${id}'; delete from valuation.sources where id = '${id}'`);
});
