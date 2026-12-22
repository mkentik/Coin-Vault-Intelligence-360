// Keeps the local vault and the cloud copy in step while /app/ is open.
import {configured, session, sync, message, meta} from './cloud.mjs';
const out = document.getElementById('cloud-status');
let timer;
async function run() {
  if (!configured || !out) return;
  if (!session()) { out.textContent = 'Δεν έχεις συνδεθεί. Η συλλογή μένει μόνο σε αυτή τη συσκευή.'; return; }
  const r = await sync();
  const n = meta().conflicts.length;
  out.textContent = r.state === 'ok' && n ? n + ' συγκρούσεις περιμένουν επιλογή στη σελίδα Λογαριασμός.' : message(r.state);
}
const soon = () => { clearTimeout(timer); timer = setTimeout(run, 800); };
window.addEventListener('vault:changed', soon);
window.addEventListener('online', soon);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon(); });
run();
