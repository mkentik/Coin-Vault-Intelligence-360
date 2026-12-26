// The router of personal links, with stand-ins for the database and the accounts server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../supabase/functions/access/router.mjs';
const token = 'a'.repeat(64), good = {action: 'accept', token, adult: true, terms: 'terms-1', password: 'long-enough-password'};
function world({claim = {id: 'l1', email: 'm@example.test'}, user = {id: 'u1'}, hash = {id: 'u1', hash: 'h'}, finish = true} = {}) {
  const calls = [];
  return {calls, deps: {rpc: async (fn, args) => { calls.push(fn); return {ok: fn !== 'access_finish' || finish, data: fn === 'access_claim' ? claim : null}; },
    createUser: async () => { calls.push('create'); return user; }, recoveryHash: async () => hash}};
}
const send = (w, body, method = 'POST') => handle(new Request('http://x/', {method, ...(method === 'POST' ? {body: typeof body === 'string' ? body : JSON.stringify(body)} : {})}), w.deps);

test('an accepted invitation creates the account, then the link is deleted', async () => {
  const w = world(), r = await send(w, good);
  assert.deepEqual([r.status, r.body, w.calls], [200, {email: 'm@example.test'}, ['access_claim', 'create', 'access_finish']]);
});
test('age, terms and password are checked before anything is touched', async () => {
  for (const [bad, message] of [[{adult: 'yes'}, 'terms_required'], [{terms: ''}, 'terms_required'], [{terms: 'x y'}, 'terms_required'], [{password: 'short'}, 'weak_password'], [{password: 'α'.repeat(40)}, 'long_password'], [{token: 'x'}, 'link_invalid'], [{action: 'other'}, 'invalid_request']]) {
    const w = world(), r = await send(w, {...good, ...bad}); assert.deepEqual([r.body.message, w.calls], [message, []]);
  }
});
test('broken or oversized requests are refused', async () => {
  for (const body of ['{', 'null', JSON.stringify({...good, pad: 'x'.repeat(5000)})]) assert.equal((await send(world(), body)).status, 400);
  assert.equal((await send(world(), null, 'GET')).status, 405);
});
test('when the account cannot be created the link works again', async () => {
  for (const [user, status] of [[{code: 'weak_password'}, 400], [{code: undefined}, 503]]) {
    const w = world({user}), r = await send(w, good); assert.equal(r.status, status); assert.equal(w.calls.at(-1), 'access_release');
  }
});
test('an account that exists already ends the link and is not changed', async () => {
  const w = world({user: {code: 'email_exists'}}), r = await send(w, good);
  assert.deepEqual([r.body.message, w.calls.at(-1)], ['already_member', 'access_finish']);
});
test('a password link gives nothing unless it was used up', async () => {
  assert.deepEqual((await send(world(), {action: 'reset', token})).body, {hash: 'h'});
  assert.equal((await send(world({finish: false}), {action: 'reset', token})).status, 503);
  assert.equal((await send(world({claim: null}), {action: 'reset', token})).body.message, 'link_invalid');
});
