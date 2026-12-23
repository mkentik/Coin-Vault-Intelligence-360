// Bytes of a sync reply, before and after. Local stack only:  eval "$(scripts/test-env.sh)"; node tests/helpers/measure-sync.mjs
import {createUser, rpc} from './stack.mjs';
const size = async p => Buffer.byteLength(JSON.stringify((await p).data));
for (const n of [100, 1000]) {
  const u = await createUser('size');
  await rpc(u, 'set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: 't'});
  const rows = Array.from({length: n}, () => ({id: crypto.randomUUID(), base: 0, deleted: false, name: 'Χρυσή λίρα 1911', category: 'Νομίσματα', cost_cents: 45000, value_cents: 52000, notes: 'Αγορά από κατάστημα', details: {}}));
  await rpc(u, 'sync_vault', {p_changes: rows});
  const known = Object.fromEntries(rows.map(r => [r.id, 1]));
  const start = performance.now(), quiet = await size(rpc(u, 'sync_vault_changes', {p_changes: [], p_known: known})), ms = Math.round(performance.now() - start);
  console.log(`${n} items: everything ${await size(rpc(u, 'sync_vault', {p_changes: []}))} B, no change ${quiet} B (${ms} ms, sent ${Buffer.byteLength(JSON.stringify(known))} B), one change ${await size(rpc(u, 'sync_vault_changes', {p_changes: [{...rows[0], base: 1, name: 'new'}], p_known: known}))} B`);
}
