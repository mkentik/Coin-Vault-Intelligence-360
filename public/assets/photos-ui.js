// The photograph panel that the collection, the marketplace and the account share.
import {el, span, button, field, announce} from './ui.mjs';
import {L, put, translate} from './i18n.mjs';
import {message} from './cloud.mjs';
import * as photos from './photos.mjs';

export const ROLES = {front: ['Μπροστινή όψη', 'Front'], reverse: ['Πίσω όψη', 'Reverse'], edge: ['Στεφάνη ή πλάι', 'Edge'], certificate: ['Πιστοποιητικό', 'Certificate'], detail: ['Λεπτομέρεια', 'Detail'], profile: ['Προφίλ', 'Profile']};
const QUALITY = [['standard', 'Κανονική', 'Standard'], ['high', 'Υψηλή', 'High'], ['economy', 'Οικονομική', 'Economy']];
const LOCALES = ['el-GR', 'en-IE'];
export const size = b => LOCALES.map(l => b >= 1e9 ? (b / 1e9).toLocaleString(l, {maximumFractionDigits: 2}) + ' GB' : b >= 1e6 ? (b / 1e6).toLocaleString(l, {maximumFractionDigits: 1}) + ' MB' : Math.ceil(b / 1000).toLocaleString(l) + ' KB');
export const pair = (fn, value) => { const [a, b] = size(value); return [fn(a)[0], fn(b)[1]]; };
const total = files => Object.values(files).reduce((n, b) => n + (b.size ?? b), 0);

// Pictures load when they come near the screen. Their addresses are released when they leave the page.
const urls = new Map();
const show = (img, b) => { if (urls.has(img)) URL.revokeObjectURL(urls.get(img)); const u = URL.createObjectURL(b); urls.set(img, u); img.src = u; };
const seen = new IntersectionObserver(list => { for (const e of list) if (e.isIntersecting) { seen.unobserve(e.target); e.target.load?.(); } }, {rootMargin: '300px'});
new MutationObserver(() => { for (const [img, u] of urls) if (!img.isConnected) { URL.revokeObjectURL(u); urls.delete(img); } }).observe(document.body, {childList: true, subtree: true});
export function picture(get, words, width, height) {
  const img = el('img', {alt: L(...words), width: width || 1, height: height || 1, className: 'photo'}); [img.dataset.elAlt, img.dataset.enAlt] = words;
  img.load = async () => { try { const b = await get(); if (b) show(img, b); else img.classList.add('missing'); } catch { img.classList.add('missing'); } };
  seen.observe(img); return img;
}
export function viewer(get, words, extra = []) {
  const img = el('img', {alt: L(...words), className: 'full'}), status = el('p', {role: 'status'});
  const box = el('dialog', {className: 'viewer', onclose: () => box.remove()}, img, status, el('div', {className: 'actions'}, ...extra, button(['Κλείσιμο', 'Close'], () => box.close(), 'primary')));
  document.body.append(box); translate(box); box.showModal(); put(status, ['Φόρτωση…', 'Loading…']);
  get().then(r => { show(img, r.blob); put(status, r.small ? message(r.problem?.code ?? 'full_elsewhere') : ''); }).catch(e => put(status, message(e.code ?? e.message)));
}
export const save = (b, name) => { const u = URL.createObjectURL(b); el('a', {href: u, download: name}).click(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
const ending = b => b.type === 'image/webp' ? '.webp' : b.type === 'image/jpeg' ? '.jpg' : '';

const STATE = {pending: ['Περιμένει ανέβασμα', 'Waiting to upload'], failed: ['Δεν ανέβηκε', 'Not uploaded'], local: ['Μόνο σε αυτή τη συσκευή', 'Only on this device']};
function tile(a, {say, cloud}) {
  const words = ROLES[a.role], best = () => photos.best(a);
  const state = STATE[a.state], failed = a.error && a.state !== 'local' ? message(a.error) : null;
  const act = fn => async () => { try { await fn(); } catch (e) { say(message(e.code ?? e.message)); } };
  return el('li', {}, el('button', {type: 'button', className: 'tile', onclick: () => viewer(best, words, [
      button(['Λήψη', 'Download'], act(async () => { const r = await photos.best(a, true); save(r.blob, `photo-${a.id.slice(0, 8)}${ending(r.blob)}`); if (r.small) say(message(r.problem?.code ?? 'full_elsewhere')); })),
      a.original ? button(['Λήψη αρχικού αρχείου', 'Download the original file'], act(async () => { const b = await photos.blob(a, 'original'); if (b) save(b, b.name ?? 'original'); else say(['Το αρχικό αρχείο βρίσκεται σε άλλη συσκευή.', 'The original file is on another device.']); })) : null].filter(Boolean))},
      picture(() => photos.blob(a, 'thumb'), words, a.width, a.height)),
    span(words), !state && cloud && !photos.inCloud(a).hd && a.files.hd ? span(['Στο cloud: μικρογραφία. Κανονική φωτογραφία: σε αυτή τη συσκευή.', 'In the cloud: thumbnail. Normal photo: on this device.'], 'small') : null, state && cloud ? span(state, 'small') : null, failed && cloud ? put(el('small', {className: 'danger'}), failed) : null,
    a.state === 'local' || a.state === 'failed' ? cloud && button(['Ανέβασμα', 'Upload'], act(async () => { await photos.send([a.id]); })) : null,
    button(['Διαγραφή', 'Delete'], act(async () => { if (confirm(L('Να διαγραφεί αυτή η φωτογραφία από τη συσκευή και το cloud;', 'Delete this photo from the device and the cloud?'))) await photos.remove([a.id]); })));
}

const choice = (words, options) => { const s = el('select', {}, ...options.map(([v, a, b]) => put(el('option', {value: v}), [a, b]))); return [el('label', {}, span(words), s), s]; };
const tick = (words, checked = false) => { const i = el('input', {type: 'checkbox', checked}); return [el('label', {}, i, span(words)), i]; };

function adder({module, ref, roles, say, cloud, sources, notice, before}) {
  const [fileL, file] = field(['Νέα φωτογραφία (κάμερα ή αρχείο)', 'New photo (camera or file)'], {type: 'file', accept: 'image/jpeg,image/png,image/webp,image/heic,image/heif'});
  const [roleL, role] = choice(['Τι δείχνει', 'What it shows'], roles.map(r => [r, ...ROLES[r]])), [qualityL, quality] = choice(['Ποιότητα', 'Quality'], QUALITY);
  const [highL, high] = tick(['Ανέβασμα και αντιγράφου υψηλής λεπτομέρειας, αν υπάρχει χώρος στο cloud', 'Also upload a high-detail copy, if the cloud has room']);
  const [keepL, keep] = tick(['Κράτησε και το αρχικό αρχείο σε αυτή τη συσκευή', 'Also keep the original file on this device']);
  const [localL, local] = tick(['Μόνο σε αυτή τη συσκευή, χωρίς ανέβασμα', 'Only on this device, without uploading']);
  const preview = el('div', {className: 'preview'}), store = button(['Αποθήκευση φωτογραφίας', 'Save photo'], () => finish(), 'primary'); store.hidden = true;
  const [fromL, from] = choice(['Ή διάλεξε από τη συλλογή μου', 'Or choose from my collection'], [['', '—', '—'], ...(sources ?? []).map((s, i) => [String(i), ...s.words])]);
  let picked = null, ready = null, turn = 0;
  async function work() {
    const mine = ++turn; ready = null; store.hidden = true; preview.replaceChildren(); if (!picked) return;
    say(['Επεξεργασία της φωτογραφίας…', 'Processing the photo…']);
    try {
      const r = await photos.prepare(picked, {module, role: role.value, quality: quality.value, high: high.checked}); if (mine !== turn) return;
      ready = r; const small = r.from.width === r.width && Math.max(r.width, r.height) < 800;
      preview.append(picture(async () => r.files.hd, ['Προεπισκόπηση', 'Preview'], r.width, r.height),
        span(pair(x => [`Από ${size(r.from.bytes)[0]} σε ${x}`, `From ${size(r.from.bytes)[1]} to ${x}`], total(r.files)), 'p'), span([`${r.width} × ${r.height} σημεία. Η τοποθεσία και τα στοιχεία της κάμερας αφαιρέθηκαν.`, `${r.width} × ${r.height} points. The location and camera details were removed.`], 'p'),
        ...[small ? span(['Η φωτογραφία έχει μικρή ανάλυση. Δεν τη μεγεθύνουμε.', 'The photo has a low resolution. We do not enlarge it.'], 'p') : null, high.checked && !r.files.high ? span(['Δεν υπάρχει περισσότερη λεπτομέρεια για δεύτερο αντίγραφο.', 'There is no further detail for a second copy.'], 'p') : null].filter(Boolean));
      store.hidden = false; say(''); translate(preview);
    } catch (e) { if (mine === turn) say(message(e.code ?? e.message)); }
  }
  async function finish() {
    if (!ready || (before && !before())) return; const done = ready; ready = null; store.disabled = true;
    try { await photos.add(done, {module, ref, role: role.value, original: keep.checked && picked instanceof File ? picked : null, local: local.checked}); say(['Η φωτογραφία αποθηκεύτηκε στη συσκευή.', 'The photo was saved on the device.']); }
    catch (e) { say(message(e.code ?? e.message)); }
    store.disabled = false; picked = null; file.value = ''; from.value = ''; await work();
  }
  file.addEventListener('change', () => { picked = file.files[0] ?? null; from.value = ''; work(); });
  from.addEventListener('change', async () => { file.value = ''; picked = null; try { const s = sources[from.value]; if (s) { const r = await photos.best(s.photo); if (r.small) return say(message(r.problem?.code ?? 'full_elsewhere')); picked = r.blob; } } catch (e) { return say(message(e.code ?? e.message)); } work(); });
  for (const i of [role, quality, high]) i.addEventListener('change', work);
  return el('div', {className: 'adder'}, notice ? put(el('p', {className: 'note'}), notice) : null, fileL, sources?.length ? fromL : null, roles.length > 1 ? roleL : null, qualityL,
    module === 'vault' ? highL : null, module === 'vault' ? keepL : null, module === 'vault' && cloud ? localL : null, preview, store);
}

// o: {module, ref, roles, cloud: is the cloud in use, sources, notice, before, max}
export function photoPanel(o) {
  const status = el('p', {role: 'status', className: 'photo-status'}), grid = el('ul', {className: 'photos'}), say = t => announce(status, t, put);
  const box = el('div', {className: 'photo-panel'}, status, grid, el('details', {open: !!o.open}, span(['Προσθήκη φωτογραφίας', 'Add a photo'], 'summary'), adder({...o, say})));
  const draw = async () => {
    try { const l = await photos.list(o.module, o.ref); grid.replaceChildren(...l.map(a => tile(a, {say, cloud: o.cloud}))); translate(grid); } catch (e) { say(message(e.code ?? e.message)); }
  };
  const listen = () => { if (!box.isConnected) return window.removeEventListener('photos:changed', listen); draw(); };
  setTimeout(() => window.addEventListener('photos:changed', listen)); draw(); return box;
}

// For pages without the automatic synchronisation of the collection: a new or deleted photograph is sent at once.
export function sendNew(say, done) {
  let busy = false;
  window.addEventListener('photos:changed', async () => {
    try {
      if (busy || !(await photos.unsent())) return;
      busy = true; const r = await photos.syncPhotos({manual: true}); if (r.state !== 'ok') say(message(r.state)); else if (r.sent) await done?.();
    } catch (e) { say(message(e.code ?? e.message)); } finally { busy = false; }
  });
}

// The first photographs of a listing that this member may see. Nothing of others is kept on the device.
export const gallery = (list, words) => list.length ? el('ul', {className: 'photos'}, ...list.map(a => el('li', {}, el('button', {type: 'button', className: 'tile', onclick: () => viewer(() => photos.remoteBest(a.id), [`${words}, ${ROLES[a.role][0]}`, `${words}, ${ROLES[a.role][1]}`])},
  picture(() => photos.remote(a.id, 'thumb'), [`${words}, ${ROLES[a.role][0]}`, `${words}, ${ROLES[a.role][1]}`], a.width, a.height)), span(ROLES[a.role])))) : null;
