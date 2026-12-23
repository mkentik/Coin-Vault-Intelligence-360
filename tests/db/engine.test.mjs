// Profit Protection Engine against a LOCAL Supabase stack. All providers are simulated.
import test, {before, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createUser, withMfa, rpc, rest, service, DB_URL} from '../helpers/stack.mjs';
import {handle} from '../../supabase/functions/ai/router.mjs';
import {simulated} from '../../supabase/functions/ai/adapters.mjs';

const sql = q => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atc', q], {encoding: 'utf8'}).trim();
let defaults;
before(() => { defaults = sql('select row_to_json(s) from ai.settings s'); });
beforeEach(() => {
  // A clean budget for every test; the ledger is append-only, so only a superuser reset can empty it.
  sql(`set session_replication_role = replica; delete from ai.spend_ledger; delete from ai.reservations; delete from ai.cache; delete from ai.trial_claims; delete from public.discovery_passes;
       update ai.settings s set (kill_switch, global_daily_cap_micro, global_monthly_cap_micro, user_daily_cap_micro, user_monthly_cap_micro, trial_total_cap_micro, trial_pool_monthly_micro, trial_starts_per_day)
       = (false, 1000000, 20000000, 500000, 5000000, 30000, 1500000, 100) where id = 1;
       update ai.providers set enabled = false where external;`);
});

const must = r => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
async function admin() { const u = await createUser('admin'); sql(`insert into public.user_roles(user_id, role) values ('${u.id}', 'admin')`); return withMfa(u); }
async function trialUser() { const u = await createUser('t'); must(await rpc(u, 'start_discovery_pass')); return u; }
async function planUser(plan = 'collector') { const u = await createUser('p'); sql(`insert into public.subscriptions(user_id, plan_id, status) values ('${u.id}', '${plan}', 'test')`); return u; }
const reserve = async (u, o = {}) => must(await service('ai_reserve', {p_user: u.id, p_action: 'identify', p_key: randomUUID(), p_hash: randomUUID(), p_advanced: false, p_images: 0, ...o}));
const settle = async (id, o = {}) => must(await service('ai_settle', {p_id: id, p_outcome: 'ok', p_input_tokens: 500, p_output_tokens: 100, p_images: 0, p_billed_retries: 0, p_latency_ms: 10, p_result: {text: 'x'}, p_error: null, ...o}));
const balance = async u => must(await rpc(u, 'my_credits'));
const committed = () => Number(sql('select coalesce(sum(amount_micro), 0) from ai.spend_ledger'));

const deps = (adapter = simulated) => ({
  userRpc: (token, fn, args) => rpc({token}, fn, args), serviceRpc: service, adapters: {sim: adapter},
});
const ask = (u, body, d = deps()) => handle({method: 'POST', authorization: u && `Bearer ${u.token}`, body}, d);
const request = (action = 'identify', input = {text: 'silver coin'}, extra = {}) => ({action, key: randomUUID(), input, ...extra});

test('the migration starts with the kill switch on, so nothing can be spent', async () => {
  assert.equal(JSON.parse(defaults).kill_switch, true);
  const u = await trialUser();
  sql('update ai.settings set kill_switch = true');
  assert.deepEqual(await reserve(u), {ok: false, reason: 'kill_switch'});
  const r = await ask(u, request());
  assert.equal(r.body.demo, true);
  assert.equal(await balance(u), 3);
  assert.equal(committed(), 0);
});

test('users and visitors cannot call the money functions or read the engine tables', async () => {
  const u = await trialUser();
  for (const who of [u, null]) {
    for (const [fn, args] of [['ai_reserve', {p_user: u.id, p_action: 'identify', p_key: 'k', p_hash: 'h', p_advanced: false, p_images: 0}],
      ['ai_settle', {p_id: randomUUID(), p_outcome: 'ok', p_input_tokens: 0, p_output_tokens: 0, p_images: 0, p_billed_retries: 0, p_latency_ms: 0, p_result: {}, p_error: null}],
      ['ai_lookup', {p_user: u.id, p_action: 'identify', p_hash: 'h'}]])
      assert.ok(!(await rpc(who, fn, args)).ok, fn);
  }
  for (const table of ['reservations', 'spend_ledger', 'settings'])
    assert.ok(!(await rest(u, table, {headers: {'Accept-Profile': 'ai'}})).ok, table);
  for (const [fn, args] of [['admin_ai_dashboard', {}], ['admin_ai_configure', {p_settings: {kill_switch: false}}]])
    assert.ok(!(await rpc(u, fn, args)).ok, fn);
});

test('a reservation holds the worst case and settlement records the actual cost', async () => {
  const u = await trialUser();
  const r = await reserve(u);
  assert.equal(r.ok, true);
  // 4000 input x 0.10 + 800 output x 0.50 = 800 micro, x 2 attempts, +10% currency, +24% tax.
  assert.equal(r.reserved_micro, 2183);
  assert.equal(committed(), 2183);
  assert.equal(await balance(u), 2);
  await settle(r.id); // 500 x 0.10 + 100 x 0.50 = 100 micro, +10%, +24%
  assert.equal(committed(), 137);
  await settle(r.id, {p_input_tokens: 4000}); // a second settlement changes nothing
  assert.equal(committed(), 137);
});

test('the same key never charges twice, and a key cannot be reused for another input', async () => {
  const u = await trialUser();
  const key = randomUUID(), hash = 'h1';
  const first = await reserve(u, {p_key: key, p_hash: hash});
  await settle(first.id);
  const again = await reserve(u, {p_key: key, p_hash: hash});
  assert.deepEqual([again.replay, again.id, again.status], [true, first.id, 'settled']);
  assert.deepEqual(await reserve(u, {p_key: key, p_hash: 'other'}), {ok: false, reason: 'idempotency_conflict'});
  assert.equal(await balance(u), 2);
});

test('ten parallel requests from one user give one reservation', async () => {
  const u = await planUser();
  const all = await Promise.all(Array.from({length: 10}, () => reserve(u)));
  assert.equal(all.filter(r => r.ok).length, 1);
  assert.ok(all.filter(r => !r.ok).every(r => r.reason === 'request_in_flight'));
});

test('parallel requests from many users cannot pass the global daily limit', async () => {
  const users = await Promise.all(Array.from({length: 8}, () => planUser()));
  sql('update ai.settings set global_daily_cap_micro = 7000'); // room for three reservations of 2183
  const all = await Promise.all(users.map(u => reserve(u)));
  assert.equal(all.filter(r => r.ok).length, 3);
  assert.ok(all.filter(r => !r.ok).every(r => r.reason === 'global_daily_limit'));
  assert.ok(committed() <= 7000);
});

test('monthly, user and plan limits stop a request', async () => {
  const u = await planUser();
  sql('update ai.settings set global_monthly_cap_micro = 100');
  assert.equal((await reserve(u)).reason, 'global_monthly_limit');
  sql('update ai.settings set global_monthly_cap_micro = 20000000, user_daily_cap_micro = 100');
  assert.equal((await reserve(u)).reason, 'user_daily_limit');
  sql('update ai.settings set user_daily_cap_micro = 500000, user_monthly_cap_micro = 100');
  assert.equal((await reserve(u)).reason, 'user_monthly_limit');
  assert.equal(committed(), 0);
});

test('insufficient credits, expired trial and no entitlement are refused', async () => {
  const u = await trialUser();
  for (let i = 0; i < 3; i++) await settle((await reserve(u)).id);
  assert.equal((await reserve(u)).reason, 'insufficient_credits');
  const old = await trialUser();
  sql(`update public.discovery_passes set started_at = now() - interval '8 days', expires_at = now() - interval '1 day' where user_id = '${old.id}';
       set session_replication_role = replica; update public.credit_ledger set expires_at = now() - interval '1 day' where user_id = '${old.id}'`);
  assert.equal((await reserve(old)).reason, 'trial_expired');
  assert.equal((await reserve(await createUser())).reason, 'no_entitlement');
});

test('a trial can never cost more than its total limit', async () => {
  const u = await trialUser();
  sql('update ai.settings set trial_total_cap_micro = 2300');
  await settle((await reserve(u)).id); // actual 137
  assert.equal((await reserve(u)).reason, 'trial_limit'); // 137 + 2183 > 2300
});

test('one Discovery Pass per email, also after the account is deleted', async () => {
  const u = await trialUser();
  must(await rpc(u, 'delete_my_account', {p_confirm: 'DELETE'}));
  const made = await createUser('again');
  sql(`update auth.users set email = '${u.email.toUpperCase()}' where id = '${made.id}'`);
  const r = await rpc(made, 'start_discovery_pass');
  assert.match(JSON.stringify(r.data), /pass_already_used/);
});

test('trial starts stop at the daily limit and when the trial budget is used up', async () => {
  await trialUser();
  sql('update ai.settings set trial_starts_per_day = 1');
  assert.match(JSON.stringify((await rpc(await createUser(), 'start_discovery_pass')).data), /trial_rate_limited/);
  sql('update ai.settings set trial_starts_per_day = 100, trial_pool_monthly_micro = 30000');
  assert.match(JSON.stringify((await rpc(await createUser(), 'start_discovery_pass')).data), /trial_budget_unavailable/);
});

test('a failed, unbilled call returns the money and the credit', async () => {
  const u = await trialUser();
  const r = await reserve(u);
  await settle(r.id, {p_outcome: 'failed_unbilled', p_error: 'rejected'});
  assert.equal(committed(), 0);
  assert.equal(await balance(u), 3);
});

test('an unknown outcome and an abandoned reservation keep the worst-case cost', async () => {
  const u = await planUser();
  const a = await reserve(u);
  await settle(a.id, {p_outcome: 'unknown', p_error: 'timeout'});
  assert.equal(committed(), 2183);
  assert.equal(await balance(u), 35);
  const b = await reserve(u);
  sql(`update ai.reservations set expires_at = now() - interval '1 second' where id = '${b.id}'`);
  const c = await reserve(u);
  assert.equal(c.ok, true);
  assert.equal(sql(`select status from ai.reservations where id = '${b.id}'`), 'unknown');
  assert.equal(committed(), 3 * 2183);
});

test('a cost above the reservation is recorded and trips the kill switch', async () => {
  const u = await planUser();
  const r = await reserve(u);
  await settle(r.id, {p_output_tokens: 100000});
  assert.ok(committed() > 2183);
  assert.equal(sql('select kill_switch from ai.settings'), 't');
});

test('an external provider stays closed even when somebody enables it', async () => {
  const u = await planUser();
  sql("update ai.providers set enabled = true where id = 'anthropic'; update ai.models set enabled = true, validated = true where provider_id = 'anthropic'; update ai.models set enabled = false where provider_id <> 'anthropic'");
  try { assert.equal((await reserve(u)).reason, 'external_budget_zero'); }
  finally { sql("update ai.models set enabled = (provider_id <> 'anthropic'), validated = (provider_id <> 'anthropic')"); }
  assert.throws(() => sql("update ai.budgets set cap_micro_eur = 1000000, kill_switch = false"));
});

test('the spend ledger and the credit ledger cannot be edited or erased', async () => {
  const u = await planUser();
  await settle((await reserve(u)).id);
  for (const q of ['update ai.spend_ledger set amount_micro = 0', 'delete from ai.spend_ledger', 'truncate ai.spend_ledger',
    'update public.credit_ledger set delta = 100']) assert.throws(() => sql(q), q);
});

test('deleting an account keeps the company cost without the person', async () => {
  const u = await planUser();
  await settle((await reserve(u)).id);
  must(await rpc(u, 'delete_my_account', {p_confirm: 'DELETE'}));
  assert.equal(committed(), 137);
  assert.equal(sql(`select count(*) from ai.spend_ledger where user_id is not null`), '0');
  assert.equal(sql(`select count(*) from ai.reservations`), '0');
});

test('plan credits are granted once a month and end with the month', async () => {
  const u = await planUser('starter');
  await settle((await reserve(u)).id);
  await settle((await reserve(u)).id);
  assert.equal(await balance(u), 13);
  assert.equal(sql(`select count(*) from public.credit_ledger where user_id = '${u.id}' and reason = 'plan_month'`), '1');
  assert.equal(sql(`select count(*) from public.credit_ledger where user_id = '${u.id}' and expires_at is null`), '0');
});

test('the advanced model needs a plan that allows it and costs more credits', async () => {
  assert.equal((await reserve(await planUser('collector'), {p_advanced: true})).reason, 'advanced_not_permitted');
  const u = await planUser('intelligence');
  const r = await reserve(u, {p_advanced: true});
  assert.deepEqual([r.model, r.credits], ['sim-advanced', 3]);
});

test('admin: configure prices, limits and the kill switch, reconcile and see the numbers', async () => {
  const a = await admin();
  const u = await planUser();
  const used = must(await rpc(a, 'admin_ai_dashboard')).credits.used_month;
  await settle((await reserve(u)).id);
  must(await rpc(a, 'admin_ai_plan', {p_id: 'starter', p_monthly_cents: 349, p_annual_cents: 3499, p_monthly_credits: 20}));
  assert.equal(sql("select monthly_cents, purchasable from public.plans where id = 'starter'"), '349|f');
  must(await rpc(a, 'admin_ai_plan', {p_id: 'starter', p_monthly_cents: 299, p_annual_cents: 2999, p_monthly_credits: 15}));
  must(await rpc(a, 'admin_ai_configure', {p_settings: {kill_switch: true}}));
  assert.equal((await reserve(u)).reason, 'kill_switch');
  assert.ok(!(await rpc(a, 'admin_ai_configure', {p_settings: {trial_total_cap_micro: 40000}})).ok);
  assert.ok(!(await rpc(a, 'admin_ai_configure', {p_settings: {id: 2}})).ok);
  must(await rpc(a, 'admin_ai_reconcile', {p_provider: 'sim', p_month: new Date().toISOString().slice(0, 8) + '01', p_invoice_micro: 200, p_note: 'test invoice'}));
  assert.equal(committed(), 200);
  const d = must(await rpc(a, 'admin_ai_dashboard'));
  assert.equal(d.spend.month_micro, 200);
  assert.equal(d.credits.used_month, used + 1);
  assert.equal(d.limits.external_budget_micro, 0);
  assert.ok(d.users.total >= 2 && d.plans.length === 4 && d.providers.length > 0);
  assert.match(sql('select string_agg(action, \',\') from audit.log'), /ai_configure/);
});

test('sign-up hook limits registrations from one address', () => {
  const call = ip => sql(`select public.before_user_created('{"metadata":{"ip_address":"${ip}"}}'::jsonb) ? 'error'`);
  sql('delete from ai.signup_attempts');
  assert.deepEqual([1, 2, 3, 4].map(() => call('203.0.113.7')), ['f', 'f', 'f', 't']);
  assert.equal(call('203.0.113.8'), 'f');
});

// ---------- router ----------
test('router: rejects missing sign-in and malformed input', async () => {
  const u = await trialUser();
  assert.equal((await ask(null, request())).status, 401);
  for (const body of [null, {}, request('nope'), {...request(), key: 'x'}, request('identify', {text: 'a'.repeat(2001)}), {...request(), user_id: 'x'}, request('identify', {images: 9})])
    assert.equal((await ask(u, body)).status, 400, JSON.stringify(body)?.slice(0, 80));
  assert.equal(committed(), 0);
});

test('router: a second-factor account needs the second factor', async () => {
  const u = await trialUser();
  await withMfa(u);
  assert.equal((await ask(u, request())).status, 403); // the old password-only token
});

test('router: calculations are free and need no model', async () => {
  const u = await createUser();
  const r = await ask(u, request('bullion_value', {weight_g: 100, purity: 999, spot: 1, premium: 0}));
  assert.deepEqual([r.body.source, r.body.result.value_eur, r.body.credits], ['calculation', 99.9, 0]);
  assert.equal((await ask(u, request('market_comparison', {prices: '10 20 90'}))).body.result.median_eur, 20);
  const a = await ask(u, request('collection_analytics', {items: [{category: 'Νομίσματα', cost_cents: 100, value_cents: 300}]}));
  assert.equal(a.body.result.value_cents, 300);
  assert.equal(committed(), 0);
});

test('router: simulated answer, then the same input comes from the cache for free', async () => {
  const u = await trialUser();
  const first = await ask(u, request());
  assert.deepEqual([first.status, first.body.source, first.body.simulated, first.body.credits], [200, 'model', true, 1]);
  const second = await ask(u, request());
  assert.deepEqual([second.body.source, second.body.credits], ['cache', 0]);
  assert.equal(await balance(u), 2);
});

test('router: one retry after a rejected call, then release', async () => {
  const u = await trialUser();
  let calls = 0;
  const broken = async () => { calls++; throw Object.assign(new Error('rejected'), {billed: false}); };
  const r = await ask(u, request(), deps(broken));
  assert.deepEqual([r.status, r.body.error, calls], [502, 'provider_error', 2]);
  assert.equal(await balance(u), 3);
  assert.equal(committed(), 0);
});

test('router: timeouts are aborted, counted as spent and not charged as credits', async () => {
  const u = await trialUser();
  sql("update ai.actions set timeout_ms = 50 where id = 'identify'");
  try {
    const hang = ({signal}) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
    const r = await ask(u, request(), deps(hang));
    assert.deepEqual([r.status, r.body.error], [504, 'provider_timeout']);
  } finally { sql("update ai.actions set timeout_ms = 15000 where id = 'identify'"); }
  assert.equal(await balance(u), 3);
  assert.equal(committed(), 2183);
});

test('router: a repeated request with the same key returns the stored answer', async () => {
  const u = await trialUser();
  const body = request();
  await ask(u, body);
  const again = await ask(u, body);
  assert.equal(again.status, 200);
  assert.equal(await balance(u), 2);
});
