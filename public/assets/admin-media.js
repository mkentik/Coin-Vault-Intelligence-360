// Storage control for the administrator: totals and limits only. No photograph and no item name reaches this page.
import {el, span, button, card, field} from './ui.mjs';
import {L} from './i18n.mjs';
import {rpc} from './cloud.mjs';
import {size} from './photos-ui.js';
import {sweep} from './photos.mjs';
const euro = micro => ['el-GR', 'en-IE'].map(l => new Intl.NumberFormat(l, {style: 'currency', currency: 'EUR', maximumFractionDigits: 3}).format(micro / 1e6));
const table = (heads, rows) => el('div', {className: 'scroll'}, el('table', {}, el('tr', {}, ...heads.map(h => span(h, 'th'))), ...rows.map(r => el('tr', {}, ...r.map(c => c instanceof Node ? el('td', {}, c) : span(c, 'td'))))));
const line = (a, b) => span([a, b], 'p');
// Cost of `bytes` for one month at a provider's list price, without any free part.
export const monthly = (bytes, p) => bytes / 1e9 * p.storage_micro_per_gb;
const LIMITS = [['notice_bytes', 'Ειδοποίηση (MB, έως 800)', 'Notice (MB, up to 800)'], ['restrict_bytes', 'Περιορισμός: μόνο μικρογραφίες (MB, έως 900)', 'Restriction: thumbnails only (MB, up to 900)'], ['global_cap_bytes', 'Απόλυτο μπλοκάρισμα (MB, έως 950)', 'Absolute block (MB, up to 950)'],
  ['other_projects_bytes', 'Αποθήκευση άλλων έργων Supabase του οργανισμού (MB)', 'Storage of other Supabase projects of the organisation (MB)'], ['community_reserved_bytes', 'Χώρος μικρογραφιών που κρατιέται ανά μέλος (MB)', 'Thumbnail space kept for each member (MB)'],
  ['community_accounts', 'Λογαριασμοί που επιτρέπονται τώρα (έως 1000)', 'Accounts allowed now (up to 1000)'],
  ['global_day_upload_bytes', 'Ανεβάσματα πλατφόρμας την ημέρα (MB)', 'Platform uploads a day (MB)'], ['global_month_upload_bytes', 'Ανεβάσματα πλατφόρμας τον μήνα (MB)', 'Platform uploads a month (MB)'], ['global_month_download_bytes', 'Λήψεις πλατφόρμας τον μήνα (MB, έως 2400)', 'Platform downloads a month (MB, up to 2400)'],
  ['user_day_upload_bytes', 'Ανεβάσματα μέλους την ημέρα (MB)', 'Member uploads a day (MB)'], ['user_month_upload_bytes', 'Ανεβάσματα μέλους τον μήνα (MB)', 'Member uploads a month (MB)'], ['user_day_download_bytes', 'Λήψεις μέλους την ημέρα (MB)', 'Member downloads a day (MB)'],
  ['user_day_files', 'Φωτογραφίες μέλους την ημέρα', 'Member photos a day'], ['user_day_syncs', 'Συγχρονισμοί μέλους την ημέρα', 'Member synchronisations a day']];

const LEVELS = {open: ['Κανονική λειτουργία', 'Normal operation'], notice: ['Ειδοποίηση: ο χώρος πέρασε τα 800 MB', 'Notice: the space passed 800 MB'], restricted: ['Περιορισμός: ανεβαίνουν μόνο μικρογραφίες', 'Restriction: only thumbnails are uploaded'], blocked: ['Μπλοκάρισμα: δεν ανεβαίνει τίποτα', 'Block: nothing is uploaded']};
const gauge = (name, value, max, words, note) => { const m = el('meter', {min: 0, max, value: Math.min(value, max), low: max * 0.8, high: max * 0.9, optimum: 0}); m.setAttribute('aria-label', L(...name)); return el('div', {className: 'gauge'}, span(name, 'strong'), m, span(words, 'p'), note ? span(note, 'p') : null); };
// Real figures. What this database cannot measure is said next to the figure.
function capacity(c, {fact, both, t}) {
  const p = c.parts, share = (a, b) => t(` (${(a / b * 100).toLocaleString('el-GR', {maximumFractionDigits: 1})}%)`), of = (a, b) => both(size(a), t(' / '), size(b), share(a, b)), out = c.month.down_bytes * 2 + c.month.sync_bytes, n = x => Number(x).toLocaleString('el-GR'), when = d => new Date(d).toLocaleString('el-GR', {dateStyle: 'short', timeStyle: 'short'});
  const box = el('section', {},
    span(['Χωρητικότητα και πραγματική χρήση', 'Capacity and real use'], 'h3'),
    span(LEVELS[c.level], 'p'),
    gauge(['Αποθήκευση, όλα μαζί', 'Storage, all together'], c.occupied, c.cap, of(c.occupied, c.cap), both(['Ειδοποίηση ', 'Notice '], size(c.notice), [' · μόνο μικρογραφίες ', ' · thumbnails only '], size(c.restrict), [' · μπλοκάρισμα ', ' · block '], size(c.cap), ['. Δωρεάν όριο οργανισμού ', '. Free limit of the organisation '], size(c.free_bytes), t('.'))),
    gauge(['Κοινός χώρος για κανονικές φωτογραφίες', 'Shared space for normal photos'], c.shared_used, c.shared_limit || 1, of(c.shared_used, c.shared_limit || 1)),
    gauge(['Κίνηση φωτογραφιών αυτόν τον μήνα', 'Photo traffic this month'], out, 5e9, of(out, 5e9), ['Κάθε λήψη μετρά δύο φορές, γιατί φεύγει από την αποθήκευση και μετά από την Edge Function. Δεν περιλαμβάνει σύνδεση, συγχρονισμό αντικειμένων και άλλα έργα. Το σύνολο υπάρχει στο Supabase, στη σελίδα Usage.', 'Each download counts twice, because it leaves the storage and then the Edge Function. Sign-in, item synchronisation and other projects are not included. The total is in Supabase, on the Usage page.']),
    gauge(['Βάση δεδομένων', 'Database'], c.database_bytes, 5e8, of(c.database_bytes, 5e8), ['Δωρεάν όριο 500 MB ανά έργο.', 'Free limit of 500 MB for each project.']),
    gauge(['Κλήσεις φωτογραφιών αυτόν τον μήνα', 'Photo calls this month'], c.month.calls, 5e5, t(`${n(c.month.calls)} / 500.000`)),
    span(['Συγχρονισμός και μέλη', 'Synchronisation and members'], 'h3'),
    el('div', {className: 'stats'}, fact(['Συγχρονισμοί τον μήνα', 'Synchronisations this month'], n(c.month.syncs)), fact(['Δεδομένα συγχρονισμού', 'Synchronisation data'], size(c.month.sync_bytes)), fact(['Αποτυχίες', 'Failures'], n(c.month.failed)), fact(['Ανεβαίνουν τώρα', 'Uploading now'], String(c.syncing_now)),
      fact(['Μέλη με συγχρονισμό σε 30 ημέρες', 'Members who synchronised in 30 days'], n(c.active_30)), fact(['Λογαριασμοί', 'Accounts'], `${n(c.accounts)} / ${n(c.account_limit)}`), fact(['Στόχος', 'Target'], n(c.target)), fact(['Λογαριασμοί πάνω από το όριο', 'Accounts above the limit'], String(c.over_limit))),
    line('Έλεγξε τις θέσεις πριν δημιουργήσεις λογαριασμό στο Supabase. Η σελίδα του Supabase δεν γνωρίζει αυτό το όριο.', 'Check the places before you create an account in Supabase. The Supabase page does not know this limit.'),
    el('details', {}, span(['Ανάλυση χώρου και βάσης', 'Details of storage and database'], 'summary'),
      table([['Τι πιάνει χώρο', 'What uses space'], ['Χώρος', 'Space']], [[['Μικρογραφίες', 'Thumbnails'], p.thumb], [['Κανονικές φωτογραφίες', 'Normal photos'], p.hd], [['Υψηλή λεπτομέρεια', 'High detail'], p.high], [['Προσωρινά: ανεβάσματα σε εξέλιξη', 'Temporary: uploads in progress'], p.reserved], [['Περιμένουν διαγραφή στον πάροχο', 'Waiting to be erased at the provider'], p.trash], [['Άλλα αρχεία και buckets', 'Other files and buckets'], p.other_files], [['Άλλα έργα (γραμμένο από εσένα)', 'Other projects (typed by you)'], p.other_projects]].map(([a, b]) => [a, size(b)])),
      table([['Bucket', 'Bucket'], ['Αρχεία', 'Files'], ['Χώρος στον πάροχο', 'Space at the provider']], c.buckets.map(b => [b.id, n(b.files), size(b.bytes)])),
      table([['Μεγαλύτεροι πίνακες', 'Largest tables'], ['Χώρος', 'Space']], c.tables.map(x => [x.name, size(x.bytes)])),
      c.checked_at ? span([`Τελευταία σύγκριση με τον πάροχο: ${when(c.checked_at)}.`, `Last comparison with the provider: ${when(c.checked_at)}.`], 'p') : null),
    c.alerts.length ? table([['Αλλαγές κατάστασης', 'Changes of level'], ['Πότε', 'When'], ['Χώρος', 'Space']], c.alerts.map(a => [LEVELS[a.level], when(a.at), size(a.bytes)])) : line('Δεν έχει καταγραφεί αλλαγή κατάστασης.', 'No change of level has been recorded.'));
  if (c.level !== 'open') box.prepend(el('p', {className: 'note danger', role: 'alert'}, span(LEVELS[c.level])));
  return box;
}

export function mediaSection(d, c, emails, {run, say, render}) {
  const s = d.settings, set = p => rpc('admin_media_settings', {p}), active = d.providers.find(p => p.enabled), r2 = d.providers.find(p => p.id === 'r2');
  const flip = (key, on, off, danger) => button(s[key] ? off : on, run(async () => { if (s[key] && danger && !confirm(L('Να σταματήσει για όλα τα μέλη;', 'Stop it for all members?'))) return; await set({[key]: !s[key]}); say(['Η ρύθμιση άλλαξε.', 'The setting was changed.']); await render(); }), s[key] ? 'danger' : 'primary');
  const fields = LIMITS.map(([k, a, b]) => { const mb = k.endsWith('bytes'), [l, i] = field([a, b], {type: 'number', min: 0, step: mb ? 'any' : 1, required: true, value: mb ? s[k] / 1e6 : s[k]}); return {k, mb, l, i}; });
  const full = d.accounts.reduce((n, a) => n + a.included, 0), used = d.accounts.reduce((n, a) => n + a.used, 0), month = d.days.filter(x => x.day.slice(0, 7) === new Date().toISOString().slice(0, 7)), sum = k => month.reduce((n, x) => n + x[k], 0);
  const both = (...x) => [x.map(v => v[0]).join(''), x.map(v => v[1]).join('')], t = v => [v, v];
  const fact = (name, value) => el('div', {className: 'stat'}, span(name), span(value, 'strong'));
  const box = card(['Χώρος και φωτογραφίες', 'Storage and photos'],
    line('Εδώ εμφανίζονται μόνο αριθμοί. Οι ιδιωτικές φωτογραφίες και τα ονόματα των αντικειμένων δεν φτάνουν σε αυτή τη σελίδα.', 'Only numbers are shown here. Private photos and item names never reach this page.'),
    el('div', {className: 'actions'}, flip('uploads_open', ['Άνοιγμα ανεβασμάτων', 'Open uploads'], ['ΔΙΑΚΟΠΗ ανεβασμάτων', 'STOP uploads'], true), flip('sync_open', ['Άνοιγμα συγχρονισμού και λήψεων', 'Open synchronisation and downloads'], ['ΔΙΑΚΟΠΗ συγχρονισμού και λήψεων', 'STOP synchronisation and downloads'], true)),
    el('div', {className: 'stats'}, fact(['Λείπουν ή άγνωστα αρχεία', 'Missing or unknown files'], `${d.missing} / ${d.unknown}`), fact(['Δαπάνη που επιτρέπεται', 'Spending allowed'], euro(s.spend_cap_micro))),
    line('Οι πληρωμένοι πάροχοι δεν ενεργοποιούνται από εδώ. Πρέπει να γίνει νέα, εγκεκριμένη αλλαγή στη βάση.', 'Paid providers cannot be switched on here. That takes a new, approved database change.'),
    button(['Καθαρισμός και συμφωνία με τον πάροχο', 'Clean up and reconcile with the provider'], run(async () => { await rpc('admin_media_check'); await sweep(); say(['Ο καθαρισμός έγινε.', 'The clean-up is done.']); await render(); })),
    span(['Αυτόν τον μήνα', 'This month'], 'h3'), table([['Ανεβάσματα', 'Uploads'], ['Λήψεις', 'Downloads'], ['Αποτυχίες', 'Failures'], ['Συγχρονισμοί', 'Synchronisations']], [[both(t(sum('up_files') + ' · '), size(sum('up_bytes'))), both(t(sum('down_files') + ' · '), size(sum('down_bytes'))), String(sum('failed')), String(sum('syncs'))]]),
    capacity(c, {fact, both, t}),
    span(['Κόστος', 'Cost'], 'h3'),
    span([`Σημερινή χρήση: ${size(used)[0]}, κόστος αποθήκευσης 0 € μέσα στο δωρεάν όριο.`, `Use today: ${size(used)[1]}, storage cost €0 within the free limit.`], 'p'),
    span([`Υποθετικό παράδειγμα: αν όλοι οι λογαριασμοί γέμιζαν το ανώτατο όριό τους, θα ήταν ${size(full)[0]}. Με τιμές καταλόγου, χωρίς το δωρεάν μέρος, τα πάγια, τον ΦΠΑ και τις λήψεις: ${euro(monthly(full, active))[0]} τον μήνα στο Supabase ή ${euro(monthly(full, r2))[0]} στο R2. Τα ανεβάσματα σταματούν στα ${size(c.cap)[0]} για όλα τα μέλη μαζί.`,
      `Hypothetical example: if every account filled its maximum, it would be ${size(full)[1]}. At list prices, before free parts, fixed fees, VAT and downloads: ${euro(monthly(full, active))[1]} a month at Supabase or ${euro(monthly(full, r2))[1]} at R2. Uploads stop at ${size(c.cap)[1]} for all members together.`], 'p'),
    el('details', {}, span(['Όρια', 'Limits'], 'summary'), el('form', {onsubmit: run(async e => { e.preventDefault(); await set(Object.fromEntries(fields.map(f => [f.k, Math.round(Number(f.i.value) * (f.mb ? 1e6 : 1))]))); say(['Τα όρια αποθηκεύτηκαν.', 'The limits were saved.']); await render(); })}, ...fields.map(f => f.l), el('button', {type: 'submit', className: 'primary'}, span(['Αποθήκευση ορίων', 'Save limits'])))),
    el('details', {}, span(['Ανά λογαριασμό', 'By account'], 'summary'), table([['Λογαριασμός', 'Account'], ['Φωτογραφίες', 'Photos'], ['Χώρος', 'Space']], d.accounts.slice(0, 200).map(a => [emails.get(a.id) ?? a.id, String(a.photos), both(size(a.used), t(' / '), size(a.included))]))));
  box.id = 'admin-media'; return box;
}
