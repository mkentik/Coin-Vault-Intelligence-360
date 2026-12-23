// Helpers for tests that run against a LOCAL Supabase stack (`supabase start`).
// Keys come from the environment; refuses any non-local address.
import {createHmac, randomUUID} from 'node:crypto';

export const API = process.env.SUPABASE_TEST_URL ?? 'http://127.0.0.1:54321';
export const PUBLISHABLE = process.env.SUPABASE_TEST_PUBLISHABLE_KEY;
const SECRET = process.env.SUPABASE_TEST_SECRET_KEY;
export const DB_URL = process.env.SUPABASE_TEST_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!/^http:\/\/127\.0\.0\.1:/.test(API)) throw new Error('These tests run only against a local stack.');
if (!PUBLISHABLE || !SECRET) throw new Error('Set the local keys: eval "$(scripts/test-env.sh)"');

export const PASSWORD = 'correct-horse-battery-9';

async function call(path, {method = 'GET', key = PUBLISHABLE, token, body, headers = {}} = {}) {
  const r = await fetch(API + path, {method, headers: {apikey: key, ...(token ? {Authorization: `Bearer ${token}`} : {}),
    ...(body ? {'Content-Type': 'application/json'} : {}), ...headers}, body: body && JSON.stringify(body)});
  const text = await r.text();
  let data = text; try { data = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  return {status: r.status, ok: r.ok, data};
}

export const rpc = (user, fn, args = {}) => call(`/rest/v1/rpc/${fn}`, {method: 'POST', token: user?.token, body: args});
export const rest = (user, path, opts = {}) => call(`/rest/v1/${path}`, {token: user?.token, ...opts});
export const auth = (path, opts) => call(`/auth/v1/${path}`, opts);

export async function signIn(email, password = PASSWORD) {
  const r = await auth('token?grant_type=password', {method: 'POST', body: {email, password}});
  if (!r.ok) throw new Error('sign in failed ' + JSON.stringify(r.data));
  return {id: r.data.user.id, email, token: r.data.access_token};
}

// Users are created the way the owner creates them in the dashboard: by an admin API call.
export async function createUser(prefix = 'user') {
  const email = `${prefix}-${randomUUID()}@example.test`;
  const r = await auth('admin/users', {method: 'POST', key: SECRET, token: SECRET, body: {email, password: PASSWORD, email_confirm: true}});
  if (!r.ok) throw new Error('create user failed ' + JSON.stringify(r.data));
  return signIn(email);
}

export function totp(secretBase32, at = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secretBase32.replace(/=+$/, '')].map(c => alphabet.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

// Enrols a TOTP factor and returns the same user with an aal2 token.
export async function withMfa(user) {
  const f = await auth('factors', {method: 'POST', token: user.token, body: {factor_type: 'totp', friendly_name: randomUUID()}});
  if (!f.ok) throw new Error('enroll failed ' + JSON.stringify(f.data));
  const c = await auth(`factors/${f.data.id}/challenge`, {method: 'POST', token: user.token});
  const v = await auth(`factors/${f.data.id}/verify`, {method: 'POST', token: user.token, body: {challenge_id: c.data.id, code: totp(f.data.totp.secret)}});
  if (!v.ok) throw new Error('verify failed ' + JSON.stringify(v.data));
  return {...user, token: v.data.access_token, secret: f.data.totp.secret};
}

// The server-side key, as the AI router uses it. Only the apikey header: it is not a user token.
export const service = (fn, args = {}) => call(`/rest/v1/rpc/${fn}`, {method: 'POST', key: SECRET, body: args});
