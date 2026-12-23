// Keeps the local vault and the cloud copy in step while /app/ is open.
import {configured, session, sync, message, meta} from './cloud.mjs';
import {put} from './i18n.mjs';
import {FEATURES} from './config.mjs';
import {syncPhotos, waiting} from './photos.mjs';
const out = document.getElementById('cloud-status');
let timer, later;
async function run() {
  if (!configured || !out) return;
  if (!session()) { put(out, ['Δεν έχεις συνδεθεί. Η συλλογή μένει μόνο σε αυτή τη συσκευή.', 'You are not signed in. The collection stays only on this device.']); return; }
  const r = await sync();
  const n = meta().conflicts.length;
  put(out, r.state === 'ok' && n ? [n + ' συγκρούσεις περιμένουν επιλογή στη σελίδα Λογαριασμός.', n + ' conflicts are waiting for your choice on the Account page.'] : message(r.state));
  if (FEATURES.media && r.state === 'ok') await sendPhotos(); // the items first: a photograph needs its item in the cloud
}
async function sendPhotos() {
  const p = await syncPhotos(), left = (await waiting()).filter(a => a.state === 'pending');
  clearTimeout(later);
  if (!left.length || p.state === 'waiting') return;
  if (p.state !== 'ok') put(out, message(p.state));
  later = setTimeout(sendPhotos, Math.min(3600000, Math.max(1000, Math.min(...left.map(a => a.next)) - Date.now())));
}
const soon = () => { clearTimeout(timer); timer = setTimeout(run, 800); };
window.addEventListener('vault:changed', soon);
if (FEATURES.media) window.addEventListener('photos:changed', async () => { if (session() && (await waiting()).some(a => a.state === 'pending' && !a.tries)) soon(); });
window.addEventListener('online', soon);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon(); });
run();
