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
const LIMITS = [['global_cap_bytes', 'Συνολικός χώρος πλατφόρμας (MB, έως 900)', 'Platform space (MB, up to 900)'], ['community_pool_bytes', 'Κοινός χώρος μελών (MB, έως 900)', 'Shared space of the members (MB, up to 900)'],
  ['community_reserved_bytes', 'Κρατημένος χώρος ανά λογαριασμό (MB, έως 25)', 'Reserved space per account (MB, up to 25)'], ['community_accounts', 'Λογαριασμοί στην πιλοτική λειτουργία', 'Accounts in the pilot'],
  ['global_day_upload_bytes', 'Ανεβάσματα πλατφόρμας την ημέρα (MB)', 'Platform uploads a day (MB)'], ['global_month_upload_bytes', 'Ανεβάσματα πλατφόρμας τον μήνα (MB)', 'Platform uploads a month (MB)'], ['global_month_download_bytes', 'Λήψεις πλατφόρμας τον μήνα (MB, έως 2400)', 'Platform downloads a month (MB, up to 2400)'],
  ['user_day_upload_bytes', 'Ανεβάσματα μέλους την ημέρα (MB)', 'Member uploads a day (MB)'], ['user_month_upload_bytes', 'Ανεβάσματα μέλους τον μήνα (MB)', 'Member uploads a month (MB)'], ['user_day_download_bytes', 'Λήψεις μέλους την ημέρα (MB)', 'Member downloads a day (MB)'],
  ['user_day_files', 'Φωτογραφίες μέλους την ημέρα', 'Member photos a day'], ['user_day_syncs', 'Συγχρονισμοί μέλους την ημέρα', 'Member synchronisations a day']];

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
    el('div', {className: 'stats'}, fact(['Χώρος που πιάνεται', 'Space occupied'], both(size(d.occupied), t(' / '), size(s.global_cap_bytes))), fact(['Στον πάροχο', 'At the provider'], both(size(d.provider_bytes), t(` (${active?.id ?? '-'})`))), fact(['Σε κράτηση', 'Reserved'], size(d.reserved)),
      fact(['Για διαγραφή', 'Waiting to be erased'], both(t(d.waiting_erase.files + ' · '), size(d.waiting_erase.bytes))), fact(['Λείπουν ή άγνωστα αρχεία', 'Missing or unknown files'], `${d.missing} / ${d.unknown}`), fact(['Δαπάνη που επιτρέπεται', 'Spending allowed'], euro(s.spend_cap_micro))),
    line('Οι πληρωμένοι πάροχοι δεν ενεργοποιούνται από εδώ. Πρέπει να γίνει νέα, εγκεκριμένη αλλαγή στη βάση.', 'Paid providers cannot be switched on here. That takes a new, approved database change.'),
    button(['Καθαρισμός και συμφωνία με τον πάροχο', 'Clean up and reconcile with the provider'], run(async () => { await sweep(); say(['Ο καθαρισμός έγινε.', 'The clean-up is done.']); await render(); })),
    span(['Αυτόν τον μήνα', 'This month'], 'h3'), table([['Ανεβάσματα', 'Uploads'], ['Λήψεις', 'Downloads'], ['Αποτυχίες', 'Failures'], ['Συγχρονισμοί', 'Synchronisations']], [[both(t(sum('up_files') + ' · '), size(sum('up_bytes'))), both(t(sum('down_files') + ' · '), size(sum('down_bytes'))), String(sum('failed')), String(sum('syncs'))]]),
    span(['Χωρητικότητα δωρεάν μελών', 'Capacity for free members'], 'h3'),
    el('div', {className: 'stats'}, fact(['Λογαριασμοί', 'Accounts'], `${c.accounts} / ${c.account_limit}`), fact(['Θέσεις που απομένουν', 'Places left'], String(c.places)), fact(['Χώρος με κράτηση ή σε χρήση', 'Space reserved or in use'], both(size(c.committed), t(' / '), size(c.pool))),
      fact(['Λογαριασμοί πάνω από το όριο', 'Accounts above the limit'], String(c.over_limit)), fact(['Μέγεθος βάσης (δωρεάν έως 500 MB)', 'Database size (free up to 500 MB)'], size(c.database_bytes))),
    line('Έλεγξε τις θέσεις πριν δημιουργήσεις λογαριασμό στο Supabase. Η σελίδα του Supabase δεν γνωρίζει αυτό το όριο. Τις κλήσεις των Edge Functions και τη συνολική κίνηση τις βλέπεις μόνο στο Supabase, στη σελίδα Usage.', 'Check the places before you create an account in Supabase. The Supabase page does not know this limit. Edge Function calls and total traffic are visible only in Supabase, on the Usage page.'),
    span(['Κόστος', 'Cost'], 'h3'),
    span([`Σημερινή χρήση: ${size(used)[0]}, κόστος αποθήκευσης 0 € μέσα στο δωρεάν όριο.`, `Use today: ${size(used)[1]}, storage cost €0 within the free limit.`], 'p'),
    span([`Υποθετικό παράδειγμα: αν όλοι οι λογαριασμοί γέμιζαν το ανώτατο όριό τους, θα ήταν ${size(full)[0]}. Με τιμές καταλόγου, χωρίς το δωρεάν μέρος, τα πάγια, τον ΦΠΑ και τις λήψεις: ${euro(monthly(full, active))[0]} τον μήνα στο Supabase ή ${euro(monthly(full, r2))[0]} στο R2. Τα ανεβάσματα σταματούν στα ${size(c.pool)[0]} για όλα τα μέλη μαζί.`,
      `Hypothetical example: if every account filled its maximum, it would be ${size(full)[1]}. At list prices, before free parts, fixed fees, VAT and downloads: ${euro(monthly(full, active))[1]} a month at Supabase or ${euro(monthly(full, r2))[1]} at R2. Uploads stop at ${size(c.pool)[1]} for all members together.`], 'p'),
    el('details', {}, span(['Όρια', 'Limits'], 'summary'), el('form', {onsubmit: run(async e => { e.preventDefault(); await set(Object.fromEntries(fields.map(f => [f.k, Math.round(Number(f.i.value) * (f.mb ? 1e6 : 1))]))); say(['Τα όρια αποθηκεύτηκαν.', 'The limits were saved.']); await render(); })}, ...fields.map(f => f.l), el('button', {type: 'submit', className: 'primary'}, span(['Αποθήκευση ορίων', 'Save limits'])))),
    el('details', {}, span(['Ανά λογαριασμό', 'By account'], 'summary'), table([['Λογαριασμός', 'Account'], ['Φωτογραφίες', 'Photos'], ['Χώρος', 'Space']], d.accounts.slice(0, 200).map(a => [emails.get(a.id) ?? a.id, String(a.photos), both(size(a.used), t(' / '), size(a.included))]))));
  box.id = 'admin-media'; return box;
}
