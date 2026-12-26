// Personal links against the real local database, accounts server and Edge Function.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {API, PUBLISHABLE, DB_URL, PASSWORD, rpc, rest, auth, service, createUser, signIn, withMfa} from '../helpers/stack.mjs';
const sql = q => execFileSync('psql', [DB_URL, '-XAtqc', q], {encoding: 'utf8'}).trim();
const must = r => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const ask = async body => { const r = await fetch(API + '/functions/v1/access', {method: 'POST', headers: {apikey: PUBLISHABLE, 'Content-Type': 'application/json'}, body: JSON.stringify(body)}); return {status: r.status, data: await r.json()}; };
const mail = () => `inv-${randomUUID()}@example.test`;
const accept = (token, extra = {}) => ask({action: 'accept', token, adult: true, terms: 'terms-t', password: PASSWORD, ...extra});
const room = sql("select target_accounts || ',' || community_accounts from media.settings").split(',');
let admin;
test.before(async () => {
  sql('update media.settings set target_accounts = 1000, community_accounts = 1000');
  admin = await createUser('admin'); sql(`insert into public.user_roles values ('${admin.id}', 'admin')`); admin = await withMfa(admin);
});
test.after(() => sql(`update media.settings set target_accounts = ${room[0]}, community_accounts = ${room[1]}; delete from access.links`));

test('invitation: made by the administrator, accepted once, terms recorded, registration still closed', async () => {
  const email = mail(), {token} = must(await rpc(admin, 'admin_invite', {p_email: ` ${email.toUpperCase()} `}));
  assert.equal((await auth('settings')).data.disable_signup, true);
  for (let i = 0; i < 3; i++) assert.deepEqual((await ask({action: 'look', token})).data, {kind: 'invite', email});
  assert.equal(sql(`select count(*) from auth.users where email = '${email}'`), '0', 'no account before acceptance');
  assert.equal(sql(`select count(*) from access.links l where l::text like '%${token}%'`), '0', 'the link itself is not stored');
  assert.deepEqual(await accept(token), {status: 200, data: {email}});
  const u = await signIn(email);
  assert.deepEqual(must(await rest(u, 'consents?select=purpose,granted,policy_version')), [{purpose: 'terms', granted: true, policy_version: 'terms-t'}]);
  assert.equal((await accept(token)).data.message, 'link_invalid');
  assert.equal(sql(`select count(*) from access.links where email = '${email}'`), '0', 'the email of the invitation is gone');
  assert.equal(sql(`select count(*) from audit.log where action = 'invite_used' and target_id = '${u.id}'`), '1');
  assert.equal((await rpc(admin, 'admin_invite', {p_email: email})).data.message, 'already_member');
});

test('ten people press the same link at once: one account', async () => {
  const {token} = must(await rpc(admin, 'admin_invite', {p_email: mail()}));
  const all = await Promise.all(Array.from({length: 10}, () => accept(token)));
  assert.equal(all.filter(r => r.status === 200).length, 1);
});

test('a new link replaces the old, a cancelled or expired link is dead, bad emails are refused', async () => {
  const email = mail(), a = must(await rpc(admin, 'admin_invite', {p_email: email})), b = must(await rpc(admin, 'admin_invite', {p_email: email}));
  assert.equal((await ask({action: 'look', token: a.token})).status, 404);
  const row = must(await rpc(admin, 'admin_invitations')).find(x => x.email === email);
  assert.deepEqual(Object.keys(row).sort(), ['email', 'expires_at', 'id']);
  must(await rpc(admin, 'admin_cancel_invite', {p_id: row.id}));
  assert.equal((await accept(b.token)).status, 404);
  const c = must(await rpc(admin, 'admin_invite', {p_email: email}));
  sql(`update access.links set expires_at = now() - interval '1 second' where email = '${email}'`);
  assert.equal((await ask({action: 'look', token: c.token})).status, 404); assert.equal((await accept(c.token)).status, 404);
  assert.ok(!must(await rpc(admin, 'admin_invitations')).some(x => x.email === email), 'expired ones are deleted');
  for (const bad of ['', 'x', 'a b@example.test', 'a@b', null, '<a>@example.test']) assert.equal((await rpc(admin, 'admin_invite', {p_email: bad})).data.message, 'invalid_email', String(bad));
});

test('invitations that wait count as places', async () => {
  must(await rpc(admin, 'admin_invitations'));
  const used = +sql(`select (select count(*) from public.profiles) + (select count(*) from access.links where kind = 'invite')`);
  if (used + 1 > 1000) return assert.fail('too many local accounts for this test');
  sql(`update media.settings set community_accounts = ${used + 1}`);
  try { must(await rpc(admin, 'admin_invite', {p_email: mail()})); assert.equal((await rpc(admin, 'admin_invite', {p_email: mail()})).data.message, 'community_full'); }
  finally { sql('update media.settings set community_accounts = 1000'); }
});

test('new password link: works once, ends old sessions, and never for an administrator', async () => {
  const u = await createUser(), {token} = must(await rpc(admin, 'admin_reset_link', {p_user: u.id}));
  assert.deepEqual((await ask({action: 'look', token})).data, {kind: 'reset', email: u.email});
  assert.equal((await accept(token)).status, 404, 'not usable as an invitation');
  const {hash} = (await ask({action: 'reset', token})).data;
  assert.equal((await ask({action: 'reset', token})).status, 404);
  const t = must(await auth('verify', {method: 'POST', body: {type: 'recovery', token_hash: hash}})).access_token;
  must(await auth('user', {method: 'PUT', token: t, body: {password: 'another-long-pass-7'}}));
  must(await auth('logout?scope=global', {method: 'POST', token: t}));
  assert.ok((await signIn(u.email, 'another-long-pass-7')).token);
  await assert.rejects(signIn(u.email));
  assert.equal((await rpc(admin, 'admin_reset_link', {p_user: admin.id})).data.message, 'not_for_admin');
  assert.equal((await rpc(admin, 'admin_reset_link', {p_user: randomUUID()})).data.message, 'unknown_user');
});

test('a link does not get past the second factor of the member', async () => {
  const u = await withMfa(await createUser()), {token} = must(await rpc(admin, 'admin_reset_link', {p_user: u.id}));
  const {hash} = (await ask({action: 'reset', token})).data;
  const t = must(await auth('verify', {method: 'POST', body: {type: 'recovery', token_hash: hash}})).access_token;
  assert.equal((await auth('user', {method: 'PUT', token: t, body: {password: 'another-long-pass-7'}})).ok, false);
});

test('members, visitors and an administrator without second factor get nothing', async () => {
  const u = await createUser(), weak = await createUser('weak'); sql(`insert into public.user_roles values ('${weak.id}', 'admin')`);
  for (const who of [u, weak, null]) for (const [fn, args] of [['admin_invite', {p_email: mail()}], ['admin_reset_link', {p_user: u.id}], ['admin_invitations', {}], ['admin_cancel_invite', {p_id: randomUUID()}]]) assert.equal((await rpc(who, fn, args)).ok, false, fn);
  for (const who of [admin, null]) for (const [fn, args] of [['access_look', {p_token: 'x'}], ['access_claim', {p_token: 'x', p_kind: 'invite'}], ['access_release', {p_id: randomUUID()}], ['access_finish', {p_id: randomUUID(), p_user: null}]]) assert.equal((await rpc(who, fn, args)).ok, false, fn);
  assert.equal((await rest(admin, 'links')).ok, false);
  assert.ok((await service('access_look', {p_token: 'x'})).ok);
});
