// Load test of the hybrid storage against a LOCAL Supabase stack only. It creates test accounts and never runs on a remote project.
// node tests/load/hybrid.mjs 250 -> 250 members, each with a session and an item, send photographs through the Edge Function, read their list and open a thumbnail.
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createUser, rpc, API, PUBLISHABLE, DB_URL} from '../helpers/stack.mjs';
import {sampleJpeg} from '../helpers/pictures.mjs';
if (![API, DB_URL].every(u => /127\.0\.0\.1|localhost/.test(u))) throw new Error('local stack only');
const members = Number(process.argv[2] ?? 100), parallel = Number(process.argv[3] ?? 40), sql = q => execFileSync('psql', [DB_URL, '-Atc', q], {encoding: 'utf8'}).trim();
async function pool(list, n, work) { const next = list.entries(), out = []; await Promise.all(Array.from({length: n}, async () => { for (const [i, x] of next) out[i] = await work(x, i); })); return out; }
const at = (list, p) => Math.round(list.sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))] ?? 0);
sql('update media.settings set uploads_open = true, sync_open = true');
const t0 = performance.now(), users = await pool([...Array(members).keys()], 20, async () => {
  const u = await createUser('load'); await rpc(u, 'set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: 't'});
  await rpc(u, 'sync_vault', {p_changes: [{id: 'item-1', base: 0, deleted: false, name: 'x', category: 'Νομίσματα', cost_cents: 1, value_cents: 1, notes: '', details: {}}]}); return u;
});
const times = {upload: [], changes: [], open: []}, errors = {}, note = k => { errors[k] = (errors[k] ?? 0) + 1; }, H = u => ({apikey: PUBLISHABLE, Authorization: 'Bearer ' + u.token});
const call = async (k, url, o) => { const t = performance.now(); let r, data; try { r = await fetch(url, o); data = await (/json/.test(r.headers.get('content-type')) ? r.json() : r.arrayBuffer()); } catch (e) { note(`${k} ${e.cause?.code ?? e.message}`); return null; } times[k].push(performance.now() - t); if (!r.ok) { note(`${k} ${r.status} ${data.message ?? ''}`); return null; } return data; };
const t1 = performance.now(), before = Number(sql('select count(*) from media.files'));
await pool(users, parallel, async (u, i) => {
  const id = randomUUID(), form = new FormData(); form.set('meta', JSON.stringify({id, module: 'vault', ref: 'item-1', role: 'front'})); form.set('thumb', new Blob([sampleJpeg({seed: Date.now() + i, pad: 24000})]));
  if (i % 4 === 0) form.set('hd', new Blob([sampleJpeg({seed: Date.now() + 5e6 + i, pad: 250000})])); // one member in four sends the normal photograph too
  if (!await call('upload', API + '/functions/v1/media', {method: 'POST', headers: H(u), body: form})) return;
  const c = await call('changes', API + '/rest/v1/rpc/media_changes', {method: 'POST', headers: {...H(u), 'Content-Type': 'application/json'}, body: '{"p_since":0}'}); if (c && (c.assets.length !== 1 || c.assets[0].id !== id)) note('foreign or missing photograph');
  await call('open', `${API}/functions/v1/media?id=${id}&kind=thumb`, {headers: H(u)});
});
const wall = (performance.now() - t1) / 1000, yes = q => sql(q) === 't';
console.log(JSON.stringify({members, parallel, prepare_s: Math.round((t1 - t0) / 1000), work_s: +wall.toFixed(1), members_per_s: +(members / wall).toFixed(1), files: Number(sql('select count(*) from media.files')) - before,
  ms: Object.fromEntries(Object.entries(times).map(([k, v]) => [k, {p50: at(v, .5), p95: at(v, .95), max: at(v, 1)}])), errors,
  counters_equal_files: yes('select (select sum(thumb_bytes + full_bytes) from media.space) = (select sum(bytes) from media.files)'),
  counters_equal_provider: yes("select media.own_bytes() = (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects where bucket_id = 'media')")}, null, 1).replace(/\n\s*/g, ' '));
