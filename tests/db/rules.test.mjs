// What the terms promise, against the real local database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {API, PUBLISHABLE, DB_URL, rpc, rest, createUser, withMfa} from '../helpers/stack.mjs';
const sql = q => execFileSync('psql', [DB_URL, '-XAtqc', q], {encoding: 'utf8'}).trim();
const must = r => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const info = async () => (await fetch(API + '/rest/v1/rpc/service_info', {method: 'POST', headers: {apikey: PUBLISHABLE, 'Content-Type': 'application/json'}, body: '{}'})).json();
const good = {name: 'Test Person', address: 'Test street 1, Test town', contact: 'help@example.test', data_contact: 'data@example.test'};
let admin, member;
test.before(async () => {
  sql('delete from access.service');
  admin = await createUser('admin'); sql(`insert into public.user_roles values ('${admin.id}', 'admin')`); admin = await withMfa(admin);
  member = await createUser('member');
});
test.after(() => sql('delete from access.service'));

test('who is responsible: only the administrator writes it, everyone reads it', async () => {
  assert.equal(await info(), null);
  assert.equal((await rpc(member, 'admin_service_info', {p: good})).data.message, 'admin_requires_role_and_mfa');
  for (const [bad, why] of [[{...good, contact: 'no'}, 'invalid_email'], [{...good, address: ''}, 'invalid_details'], [{...good, notice_el: 'μόνο ελληνικά'}, 'invalid_details'], [null, 'invalid_details'], [{...good, name: 'x'.repeat(121)}, 'invalid_details']])
    assert.equal((await rpc(admin, 'admin_service_info', {p: bad})).data.message, why);
  assert.equal(await info(), null);
  must(await rpc(admin, 'admin_service_info', {p: good}));
  must(await rpc(admin, 'admin_service_info', {p: {...good, notice_el: 'Κλείνει', notice_en: 'Closing'}}));
  const {updated_at, ...shown} = await info();
  assert.deepEqual(shown, {...good, notice_el: 'Κλείνει', notice_en: 'Closing'});
  assert.equal(sql("select count(*) from audit.log where action = 'service_info' and detail <> '{}'"), '0', 'the log does not repeat the details');
  assert.ok(!(await rest(member, 'service?select=*')).ok);
});

test('a suspension needs a reason, the member reads it, lifting it clears it', async () => {
  assert.equal((await rpc(admin, 'admin_set_suspended', {p_user: member.id, p_suspended: true})).data.message, 'reason_required');
  assert.equal((await rpc(admin, 'admin_set_suspended', {p_user: member.id, p_suspended: true, p_reason: '   x  '})).data.message, 'reason_required');
  must(await rpc(admin, 'admin_set_suspended', {p_user: member.id, p_suspended: true, p_reason: 'Δοκιμή αναστολής'}));
  assert.deepEqual(must(await rest(member, 'profiles?select=suspended,suspended_reason')), [{suspended: true, suspended_reason: 'Δοκιμή αναστολής'}]);
  assert.ok(!(await rest(member, `profiles?id=eq.${member.id}`, {method: 'PATCH', body: {suspended_reason: ''}})).ok, 'the member cannot change it');
  assert.equal(must(await rpc(member, 'export_my_data')).profile.suspended_reason, 'Δοκιμή αναστολής');
  assert.equal(sql(`select count(*) from audit.log where target_id = '${member.id}' and detail::text like '%Δοκιμή%'`), '0');
  must(await rpc(admin, 'admin_set_suspended', {p_user: member.id, p_suspended: false}));
  assert.deepEqual(must(await rest(member, 'profiles?select=suspended,suspended_reason')), [{suspended: false, suspended_reason: ''}]);
});

test('every night: the action log after 12 months and expired links are deleted, the rest stays', async () => {
  const [id, on, command] = sql("select jobid || '|' || active || '|' || command from cron.job where jobname = 'collectvista-clean'").split('|');
  assert.ok(id); assert.equal(on, 'true');
  sql(`insert into audit.log (at, action) values (now() - interval '12 months 1 day', 'test_old'), (now() - interval '11 months', 'test_new');
       insert into access.links (kind, email, token_hash, expires_at) values ('invite', 'old-link@example.test', 'a', now() - interval '1 minute'), ('invite', 'new-link@example.test', 'b', now() + interval '1 day')`);
  sql(command); // exactly what the schedule runs
  assert.equal(sql("select string_agg(action, ',') from audit.log where action like 'test\\_%'"), 'test_new');
  assert.equal(sql("select string_agg(email, ',') from access.links where email like '%-link@example.test'"), 'new-link@example.test');
  sql("delete from audit.log where action = 'test_new'; delete from access.links where email = 'new-link@example.test'");
  for (const role of ['anon', 'authenticated', 'service_role']) assert.equal(sql(`select has_function_privilege('${role}', 'access.clean()', 'execute')`), 'f');
});
