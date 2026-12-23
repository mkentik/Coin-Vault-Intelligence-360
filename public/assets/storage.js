// Storage and synchronisation: what is used, what waits, export. The server decides every limit.
import {configured, session, needsMfa, meta, rpc, message, localItems} from './cloud.mjs';
import {category} from './categories.mjs';
import {el, span, button, card, announce} from './ui.mjs';
import {L, put, translate} from './i18n.mjs';
import * as photos from './photos.mjs';
import {ROLES, size, pair, save} from './photos-ui.js';
import {zip} from './zip.mjs';

const root = document.getElementById('storage'), status = document.getElementById('storage-status');
const say = t => announce(status, t, put), line = (a, b) => span([a, b], 'p');
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { say(message(e.code ?? e.message)); } };
const MODULES = {vault: ['Συλλογή', 'Collection'], market: ['Marketplace', 'Marketplace'], profile: ['Προφίλ', 'Profile']};
const when = d => d ? ['el-GR', 'en-GB'].map(l => new Date(d).toLocaleString(l, {dateStyle: 'short', timeStyle: 'short'})) : ['ποτέ', 'never'];
const both = (a, b) => [a[0] + b[0], a[1] + b[1]];
const fact = (name, value) => el('div', {className: 'stat'}, span(name), span(value, 'strong'));
let items = [];
const nameOf = (module, ref) => module === 'vault' ? items.find(i => i.id === ref)?.name ?? ['Αντικείμενο σε άλλη συσκευή', 'Item on another device'] : MODULES[module] ?? module;
const nice = v => Array.isArray(v) ? v : [v, v];

export function warning(percent) {
  if (percent >= 100) return ['Ο χώρος γέμισε. Δεν ανεβαίνουν νέες φωτογραφίες. Βλέπεις, κατεβάζεις και διαγράφεις κανονικά όσες έχεις.', 'Your space is full. New photos are not uploaded. You can still see, download and delete the ones you have.'];
  if (percent >= 95) return ['Έχεις χρησιμοποιήσει πάνω από το 95% του χώρου. Διάγραψε κάτι πριν ανεβάσεις νέες φωτογραφίες.', 'You have used more than 95% of your space. Delete something before you upload new photos.'];
  if (percent >= 85) return ['Έχεις χρησιμοποιήσει πάνω από το 85% του χώρου.', 'You have used more than 85% of your space.'];
  if (percent >= 70) return ['Έχεις χρησιμοποιήσει πάνω από το 70% του χώρου.', 'You have used more than 70% of your space.'];
  return null;
}
function usage(s, c) {
  const limit = c.limit, percent = limit ? Math.floor(s.used / limit * 100) : s.used ? 100 : 0, alarm = warning(percent);
  const bar = el('meter', {min: 0, max: 100, value: Math.min(100, percent), high: 85, low: 70, optimum: 0}); bar.setAttribute('aria-label', L('Ποσοστό χώρου που χρησιμοποιείς', 'Share of your space in use'));
  return card(['Ο χώρος μου', 'My space'], alarm ? put(el('p', {className: 'note danger'}), alarm) : null, bar,
    el('div', {className: 'stats'}, fact(['Ανώτατο όριο', 'Maximum'], size(limit)), fact(['Χρησιμοποιείς', 'In use'], both(size(s.used), [` (${percent}%)`, ` (${percent}%)`])), fact(['Διαθέσιμα τώρα', 'Available now'], size(c.available)), fact(['Φωτογραφίες', 'Photos'], String(s.photos))),
    s.used < limit && c.available === 0 ? put(el('p', {className: 'note danger'}), ['Ο κοινός χώρος είναι γεμάτος αυτή τη στιγμή. Οι νέες φωτογραφίες μένουν στη συσκευή.', 'The shared space is full right now. New photos stay on the device.']) : null,
    span([`Ο χώρος είναι δωρεάν και κοινός για όλα τα μέλη. Για κάθε λογαριασμό κρατάμε ${size(c.reserved)[0]}. Πάνω από αυτά, ως ${size(limit)[0]}, ανεβάζεις όσο υπάρχει ελεύθερος χώρος στην πλατφόρμα.`, `The space is free and shared by all members. We reserve ${size(c.reserved)[1]} for every account. Above that, up to ${size(limit)[1]}, you can upload while the platform has free space.`], 'p'),
    line('Ο χώρος δεν μηδενίζεται κάθε μήνα και είναι κοινός για όλες τις συσκευές σου. 1 MB = 1.000.000 byte.', 'The space does not reset every month and all your devices share it. 1 MB = 1,000,000 bytes.'),
    line('Αν έχεις περισσότερες φωτογραφίες από το όριο, δεν τις διαγράφουμε. Τις βλέπεις και τις κατεβάζεις. Σταματούν μόνο τα νέα ανεβάσματα. Τα δωρεάν όρια αλλάζουν αν αλλάξουν τα όρια του παρόχου.', 'If you have more photos than the limit, we do not delete them. You can see and download them. Only new uploads stop. The free limits change if the limits of the provider change.'));
}
const table = (heads, rows) => el('div', {className: 'scroll'}, el('table', {}, el('tr', {}, ...heads.map(h => span(h, 'th'))), ...rows.map(r => el('tr', {}, ...r.map(c => c instanceof Node ? el('td', {}, c) : span(c, 'td'))))));
function breakdown(s) {
  return card(['Πού πάει ο χώρος', 'Where the space goes'], s.modules.length ? table([['Μέρος', 'Part'], ['Φωτογραφίες', 'Photos'], ['Χώρος', 'Space']], s.modules.map(m => [MODULES[m.module] ?? m.module, String(m.photos), size(m.bytes)])) : line('Δεν υπάρχουν φωτογραφίες στο cloud.', 'There are no photos in the cloud.'),
    s.categories.length ? table([['Κατηγορία συλλογής', 'Collection category'], ['Φωτογραφίες', 'Photos'], ['Χώρος', 'Space']], s.categories.map(c => { const k = category(c.category); return [k ? [k.el, k.en] : c.category, String(c.photos), size(c.bytes)]; })) : null,
    s.permits.files ? span(pair(x => [`Έγγραφα άδειας προς έλεγχο: ${s.permits.files} (${x}). Δεν μετρούν στον χώρο σου.`, `Permit documents under review: ${s.permits.files} (${x}). They do not use your space.`], s.permits.bytes), 'p') : null);
}
function lists(s) {
  const drop = (ids, words) => button(words, run(async () => { if (!confirm(L('Να διαγραφεί οριστικά η φωτογραφία από το cloud και τις συσκευές σου;', 'Permanently delete the photo from the cloud and your devices?'))) return; await rpc('media_remove', {p_ids: ids}); photos.sweep().catch(() => {}); await photos.syncPhotos({manual: true}); await draw(); }));
  const lighter = ids => run(async () => { if (!confirm(L('Να διαγραφούν τα αντίγραφα υψηλής λεπτομέρειας; Οι κανονικές φωτογραφίες μένουν.', 'Delete the high-detail copies? The normal photos stay.'))) return;
    const freed = await rpc('media_drop_high', {p_ids: ids}); photos.sweep().catch(() => {}); await photos.syncPhotos({manual: true}); say(pair(x => [`Ελευθερώθηκαν ${x}.`, `${x} were freed.`], freed)); await draw(); });
  const heavy = s.largest.filter(a => a.high).map(a => a.id);
  return card(['Βελτιστοποίηση', 'Optimisation'],
    s.largest.length ? table([['Μεγαλύτερες φωτογραφίες', 'Largest photos'], ['Χώρος', 'Space'], ['', '']], s.largest.map(a => [both(nice(nameOf(a.module, a.ref)), [' · ' + ROLES[a.role][0], ' · ' + ROLES[a.role][1]]), size(a.bytes), drop([a.id], ['Διαγραφή', 'Delete'])])) : line('Δεν υπάρχει κάτι να βελτιστοποιηθεί.', 'There is nothing to optimise.'),
    heavy.length ? button(pair(x => [`Διαγραφή αντιγράφων υψηλής λεπτομέρειας (συνολικά ${x})`, `Delete high-detail copies (${x} in total)`], s.high_bytes), run(async () => { const every = (await photos.list()).filter(a => a.state === 'stored' && a.files.high).map(a => a.id); await lighter(every.length ? every.slice(0, 500) : heavy)(); })) : null,
    s.duplicates.length ? el('div', {}, line('Ίδιες φωτογραφίες σε διαφορετικά αντικείμενά σου. Διέγραψε όποια δεν θέλεις.', 'The same photos on different items of yours. Delete the ones you do not want.'),
      ...s.duplicates.map(g => el('ul', {}, ...g.map(a => el('li', {}, span(both(nice(nameOf(a.module, a.ref)), size(a.bytes).map(x => ` (${x}) `))), drop([a.id], ['Διαγραφή', 'Delete'])))))) : null);
}
async function syncing(cloud) {
  const waiting = await photos.waiting(), o = photos.options(), modes = [['auto', 'Αυτόματα', 'Automatic'], ...(photos.knowsWifi() ? [['wifi', 'Μόνο με Wi-Fi', 'Only on Wi-Fi']] : []), ['manual', 'Μόνο όταν το ζητάω', 'Only when I ask']];
  const mode = el('select', {onchange: () => { photos.setOptions({mode: mode.value}); say(['Η επιλογή αποθηκεύτηκε σε αυτή τη συσκευή.', 'The choice was saved on this device.']); }}, ...modes.map(([v, a, b]) => put(el('option', {value: v}), [a, b]))); mode.value = modes.some(m => m[0] === o.mode) ? o.mode : 'auto';
  const pending = waiting.filter(a => a.state === 'pending'), failed = waiting.filter(a => a.state === 'failed'), local = waiting.filter(a => a.state === 'local'), last = when(await photos.lastSync()), why = [...pending, ...failed].find(a => a.error)?.error;
  return card(['Συγχρονισμός φωτογραφιών', 'Photo synchronisation'],
    el('div', {className: 'stats'}, fact(['Περιμένουν ανέβασμα', 'Waiting to upload'], String(pending.length)), fact(['Απέτυχαν', 'Failed'], String(failed.length)), fact(['Μόνο στη συσκευή', 'Only on the device'], String(local.length)), fact(['Τελευταίος συγχρονισμός', 'Last synchronisation'], last)),
    why ? put(el('p', {className: 'note'}), message(why)) : null, el('label', {}, span(['Πότε συγχρονίζονται οι φωτογραφίες', 'When photos synchronise']), mode),
    photos.knowsWifi() ? null : line('Αυτός ο browser δεν λέει αν χρησιμοποιείς Wi-Fi ή δεδομένα κινητής. Για έλεγχο διάλεξε «Μόνο όταν το ζητάω».', 'This browser does not say whether you use Wi-Fi or mobile data. To stay in control choose “Only when I ask”.'),
    el('div', {className: 'actions'}, cloud ? button(['Συγχρονισμός τώρα', 'Sync now'], run(async () => { say(['Συγχρονισμός…', 'Synchronising…']); await photos.send(failed.map(a => a.id)); const r = await photos.syncPhotos({manual: true}); say(message(r.state)); await draw(); }), 'primary') : null,
      button(['Ελευθέρωση χώρου στη συσκευή', 'Free space on the device'], run(async () => { await photos.freeDevice(); say(['Αφαιρέθηκαν τοπικά αντίγραφα που υπάρχουν και στο cloud. Οι μικρογραφίες μένουν.', 'Local copies that the cloud also has were removed. The thumbnails stay.']); }))));
}
function exporting() {
  return card(['Λήψη φωτογραφιών', 'Download photos'], line('Παίρνεις ένα αρχείο ZIP με όλες τις φωτογραφίες στην καλύτερη ποιότητα που υπάρχει και έναν κατάλογο. Το αντίγραφο ασφαλείας της συλλογής (JSON) δεν περιέχει φωτογραφίες.', 'You get one ZIP file with all your photos in the best quality available and a list. The collection backup (JSON) does not contain photos.'),
    button(['Λήψη όλων σε ZIP', 'Download all as ZIP'], run(async () => {
      const all = (await photos.list()), files = [], index = []; let part = 1, bytes = 0, missing = 0;
      const flush = () => { if (!files.length) return; files.push({name: 'photos.json', bytes: new TextEncoder().encode(JSON.stringify(index, null, 2))}); save(zip(files), `collectvista-photos-${part++}.zip`); files.length = index.length = bytes = 0; };
      if (!all.length) return say(['Δεν υπάρχουν φωτογραφίες.', 'There are no photos.']);
      for (const [i, a] of all.entries()) {
        say([`Λήψη ${i + 1} από ${all.length}…`, `Downloading ${i + 1} of ${all.length}…`]);
        let b = null; try { b = await photos.blob(a, a.files.high ? 'high' : 'hd'); } catch (e) { if (['download_limit', 'platform_limit', 'offline', 'media_sync_closed'].includes(e.code)) { flush(); throw e; } }
        if (!b) { missing++; continue; }
        if (bytes + b.size > 150e6) flush(); // an iPad has little memory for one file
        const file = `${a.id}.${b.type === 'image/webp' ? 'webp' : 'jpg'}`; files.push({name: file, bytes: new Uint8Array(await b.arrayBuffer())}); bytes += b.size;
        index.push({file, module: a.module, item: a.ref, name: nice(nameOf(a.module, a.ref))[0], shows: a.role, at: a.at});
      }
      flush(); say(missing ? [`Έτοιμο. ${missing} φωτογραφίες δεν βρέθηκαν.`, `Done. ${missing} photos were not found.`] : ['Έτοιμο.', 'Done.']);
    })));
}
async function draw() {
  try { items = localItems(); } catch { items = []; }
  const s = session();
  if (!configured || !s || needsMfa(s) || meta().userId !== s.user.id) {
    root.replaceChildren(card(['Χωρίς σύνδεση με το cloud', 'Not linked to the cloud'], line('Οι φωτογραφίες μένουν μόνο σε αυτή τη συσκευή. Για cloud, συνδέσου και σύνδεσε τη συλλογή από τη σελίδα Λογαριασμός.', 'Photos stay only on this device. For the cloud, sign in and link the collection on the Account page.'), el('a', {href: '/account/', className: 'button'}, span(['Λογαριασμός', 'Account']))), await syncing(false), exporting());
    return translate(root);
  }
  let r = null, c; try { [r, c] = await Promise.all([rpc('media_storage'), rpc('community_space')]); } catch (e) { say(message(e.code ?? e.message)); }
  const parts = r ? [r.open.uploads ? null : put(el('p', {className: 'note danger'}), message('uploads_closed')), usage(r, c), await syncing(true), breakdown(r), lists(r), exporting()] : [await syncing(true), exporting()];
  root.replaceChildren(...parts.filter(Boolean)); translate(root);
}
window.addEventListener('cv:lang', () => translate(root));
run(async () => { await draw(); if ((await photos.syncPhotos()).sent) await draw(); })();
