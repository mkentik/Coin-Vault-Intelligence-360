// Keeps the local vault and the cloud copy in step while /app/ is open.
import {configured, session, sync, message, meta} from './cloud.mjs';
import {put} from './i18n.mjs';
const out = document.getElementById('cloud-status');
let timer;
async function run() {
  if (!configured || !out) return;
  if (!session()) { put(out, ['Δεν έχεις συνδεθεί. Η συλλογή μένει μόνο σε αυτή τη συσκευή.', 'You are not signed in. The collection stays only on this device.']); return; }
  const r = await sync();
  const n = meta().conflicts.length;
  put(out, r.state === 'ok' && n ? [n + ' συγκρούσεις περιμένουν επιλογή στη σελίδα Λογαριασμός.', n + ' conflicts are waiting for your choice on the Account page.'] : message(r.state));
}
const soon = () => { clearTimeout(timer); timer = setTimeout(run, 800); };
window.addEventListener('vault:changed', soon);
window.addEventListener('online', soon);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon(); });
run();
