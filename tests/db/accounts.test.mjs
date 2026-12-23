// Sync that returns only changes, and the record of accepted terms.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rpc, rest, auth, createUser, signIn, withMfa, PASSWORD} from '../helpers/stack.mjs';

const item = (id, extra = {}) => ({id, base: 0, deleted: false, name: 'n' + id, category: 'Νομίσματα', cost_cents: 100, value_cents: 200, notes: '', details: {}, ...extra});
const sync = (u, p_changes = [], p_known = {}) => rpc(u, 'sync_vault_changes', {p_changes, p_known});
const must = r => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const ids = d => d.items.map(i => i.id).sort();
async function member() {
  const u = await createUser();
  must(await rpc(u, 'set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: 't'}));
  return u;
}

test('a device that knows nothing receives everything except old deletions', async () => {
  const u = await member();
  must(await sync(u, [item('a'), item('b')]));
  must(await sync(u, [item('b', {base: 1, deleted: true})], {a: 1, b: 1}));
  const d = must(await sync(u));
  assert.deepEqual([ids(d), d.gone, d.conflicts], [['a'], [], []]);
});

test('a device that is up to date receives no items', async () => {
  const u = await member();
  must(await sync(u, [item('a'), item('b')]));
  assert.deepEqual(must(await sync(u, [], {a: 1, b: 1})), {conflicts: [], items: [], gone: []});
});

test('only edits, new items and deletions made elsewhere are returned', async () => {
  const u = await member();
  must(await sync(u, [item('a'), item('b'), item('c')]));
  must(await sync(u, [item('a', {base: 1, name: 'new'}), item('b', {base: 1, deleted: true}), item('d')], {a: 1, b: 1, c: 1}));
  const d = must(await sync(u, [], {a: 1, b: 1, c: 1}));
  assert.deepEqual(d.items.map(i => [i.id, i.version, i.deleted]), [['a', 2, false], ['b', 2, true], ['d', 1, false]]);
});

test('a conflict always returns the copy of the server', async () => {
  const u = await member();
  must(await sync(u, [item('a')]));
  must(await sync(u, [item('a', {base: 1, name: 'theirs'})], {a: 1}));
  // Even when the device claims to hold the latest version.
  const d = must(await sync(u, [item('a', {base: 1, name: 'mine'})], {a: 2}));
  assert.deepEqual([d.conflicts, d.items.map(i => i.name)], [['a'], ['theirs']]);
});

test('items that no longer exist in the cloud are named', async () => {
  const u = await member();
  must(await sync(u, [item('a')]));
  must(await rpc(u, 'delete_my_cloud_vault'));
  must(await rpc(u, 'set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: 't'}));
  assert.deepEqual(must(await sync(u, [], {a: 1})), {conflicts: [], items: [], gone: ['a']});
});

test('the known versions of another member reveal nothing', async () => {
  const a = await member(), b = await member();
  must(await sync(a, [item('secret')]));
  assert.deepEqual(must(await sync(b, [], {secret: 7})), {conflicts: [], items: [], gone: ['secret']});
});

test('invalid known versions are rejected', async () => {
  const u = await member();
  for (const bad of [null, [], 'x', 5, Object.fromEntries(Array.from({length: 5001}, (_, i) => ['k' + i, 1]))]) assert.equal((await sync(u, [], bad)).data.message, 'invalid_changes');
});

test('the new sync keeps the old rules: consent, second factor, sign-in', async () => {
  const u = await createUser();
  assert.equal((await sync(u)).data.message, 'consent_required');
  const m = await member(); await withMfa(m);
  assert.equal((await sync(await signIn(m.email))).data.message, 'mfa_required');
  assert.ok(!(await sync(null)).ok);
});

test('the old sync still answers with every item', async () => {
  const u = await member();
  must(await sync(u, [item('a'), item('b')]));
  assert.deepEqual(ids(must(await rpc(u, 'sync_vault', {p_changes: []}))), ['a', 'b']);
});

async function newAccount(user_metadata) {
  const email = `terms-${randomUUID()}@example.test`, key = process.env.SUPABASE_TEST_SECRET_KEY;
  must(await auth('admin/users', {method: 'POST', key, token: key, body: {email, password: PASSWORD, email_confirm: true, user_metadata}}));
  return signIn(email);
}
test('accepted terms are recorded when the account is created', async () => {
  const u = await newAccount({terms_version: 'terms-1'});
  const rows = must(await rest(u, 'consents?select=purpose,granted,policy_version'));
  assert.deepEqual(rows, [{purpose: 'terms', granted: true, policy_version: 'terms-1'}]);
  assert.equal(must(await rpc(u, 'export_my_data')).consents.length, 1);
});
test('an account without terms, or with a bad value, gets no record and still works', async () => {
  for (const meta of [{}, {terms_version: ''}, {terms_version: 'x'.repeat(41)}, {terms_version: {a: 1}}]) {
    const u = await newAccount(meta);
    assert.deepEqual(must(await rest(u, 'consents?select=purpose')), [], JSON.stringify(meta));
  }
});
