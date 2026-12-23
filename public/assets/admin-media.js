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
const LIMITS = [['global_cap_bytes', 'Συνολικός χώρος πλατφόρμας (MB, έως 900)', 'Platform space (MB, up to 900)'], ['trial_pool_bytes', 'Κοινός χώρος για όλα τα δοκιμαστικά (MB)', 'Shared space for all trials (MB)'],
  ['global_day_upload_bytes', 'Ανεβάσματα πλατφόρμας την ημέρα (MB)', 'Platform uploads a day (MB)'], ['global_month_upload_bytes', 'Ανεβάσματα πλατφόρμας τον μήνα (MB)', 'Platform uploads a month (MB)'], ['global_month_download_bytes', 'Λήψεις πλατφόρμας τον μήνα (MB, έως 2400)', 'Platform downloads a month (MB, up to 2400)'],
  ['user_day_upload_bytes', 'Ανεβάσματα μέλους την ημέρα (MB)', 'Member uploads a day (MB)'], ['user_month_upload_bytes', 'Ανεβάσματα μέλους τον μήνα (MB)', 'Member uploads a month (MB)'], ['user_day_download_bytes', 'Λήψεις μέλους την ημέρα (MB)', 'Member downloads a day (MB)'],
  ['user_day_files', 'Φωτογραφίες μέλους την ημέρα', 'Member photos a day'], ['user_day_syncs', 'Συγχρονισμοί μέλους την ημέρα', 'Member synchronisations a day']];

export function mediaSection(d, emails, {run, say, render}) {
  const s = d.settings, set = p => rpc('admin_media_settings', {p}), active = d.providers.find(p => p.enabled), r2 = d.providers.find(p => p.id === 'r2');
  const flip = (key, on, off, danger) => button(s[key] ? off : on, run(async () => { if (s[key] && danger && !confirm(L('Να σταματήσει για όλα τα μέλη;', 'Stop it for all members?'))) return; await set({[key]: !s[key]}); say(['Η ρύθμιση άλλαξε.', 'The setting was changed.']); await render(); }), s[key] ? 'danger' : 'primary');
  const fields = LIMITS.map(([k, a, b]) => { const mb = k.endsWith('bytes'), [l, i] = field([a, b], {type: 'number', min: 0, step: mb ? 'any' : 1, required: true, value: mb ? s[k] / 1e6 : s[k]}); return {k, mb, l, i}; });
  const plans = d.plans.map(p => ({...p, members: d.accounts.filter(a => a.plan === p.id)})), promised = d.accounts.reduce((n, a) => n + a.included + a.extra, 0), used = d.accounts.reduce((n, a) => n + a.used, 0);
  const income = plans.reduce((n, p) => n + p.members.length * (p.monthly_cents ?? 0), 0) * 10000, month = d.days.filter(x => x.day.slice(0, 7) === new Date().toISOString().slice(0, 7)), sum = k => month.reduce((n, x) => n + x[k], 0);
  const both = (...x) => [x.map(v => v[0]).join(''), x.map(v => v[1]).join('')], t = v => [v, v];
  const fact = (name, value) => el('div', {className: 'stat'}, span(name), span(value, 'strong'));
  const box = card(['Χώρος και φωτογραφίες', 'Storage and photos'],
    line('Εδώ εμφανίζονται μόνο αριθμοί. Οι ιδιωτικές φωτογραφίες και τα ονόματα των αντικειμένων δεν φτάνουν σε αυτή τη σελίδα.', 'Only numbers are shown here. Private photos and item names never reach this page.'),
    el('div', {className: 'actions'}, flip('uploads_open', ['Άνοιγμα ανεβασμάτων', 'Open uploads'], ['ΔΙΑΚΟΠΗ ανεβασμάτων', 'STOP uploads'], true), flip('sync_open', ['Άνοιγμα συγχρονισμού και λήψεων', 'Open synchronisation and downloads'], ['ΔΙΑΚΟΠΗ συγχρονισμού και λήψεων', 'STOP synchronisation and downloads'], true),
      flip('packages_open', ['Άνοιγμα εικονικών πακέτων', 'Open simulated packages'], ['Κλείσιμο εικονικών πακέτων', 'Close simulated packages'])),
    el('div', {className: 'stats'}, fact(['Χώρος που πιάνεται', 'Space occupied'], both(size(d.occupied), t(' / '), size(s.global_cap_bytes))), fact(['Στον πάροχο', 'At the provider'], both(size(d.provider_bytes), t(` (${active?.id ?? '-'})`))), fact(['Σε κράτηση', 'Reserved'], size(d.reserved)),
      fact(['Για διαγραφή', 'Waiting to be erased'], both(t(d.waiting_erase.files + ' · '), size(d.waiting_erase.bytes))), fact(['Λείπουν ή άγνωστα αρχεία', 'Missing or unknown files'], `${d.missing} / ${d.unknown}`), fact(['Δαπάνη που επιτρέπεται', 'Spending allowed'], euro(s.spend_cap_micro))),
    line('Οι πληρωμένοι πάροχοι δεν ενεργοποιούνται από εδώ. Πρέπει να γίνει νέα, εγκεκριμένη αλλαγή στη βάση.', 'Paid providers cannot be switched on here. That takes a new, approved database change.'),
    button(['Καθαρισμός και συμφωνία με τον πάροχο', 'Clean up and reconcile with the provider'], run(async () => { await sweep(); say(['Ο καθαρισμός έγινε.', 'The clean-up is done.']); await render(); })),
    span(['Αυτόν τον μήνα', 'This month'], 'h3'), table([['Ανεβάσματα', 'Uploads'], ['Λήψεις', 'Downloads'], ['Αποτυχίες', 'Failures'], ['Συγχρονισμοί', 'Synchronisations']], [[both(t(sum('up_files') + ' · '), size(sum('up_bytes'))), both(t(sum('down_files') + ' · '), size(sum('down_bytes'))), String(sum('failed')), String(sum('syncs'))]]),
    span(['Ανά συνδρομή', 'By plan'], 'h3'), table([['Συνδρομή', 'Plan'], ['Μέλη', 'Members'], ['Χώρος', 'Space'], ['Κόστος αν γεμίσει: Supabase', 'Cost if full: Supabase'], ['R2', 'R2']],
      plans.map(p => [p.id, String(p.members.length), both(size(p.members.reduce((n, a) => n + a.used, 0)), t(' / '), size(p.bytes)), euro(monthly(p.bytes, active)), euro(monthly(p.bytes, r2))])),
    span(['Ανά πακέτο', 'By package'], 'h3'), table([['Πακέτο', 'Package'], ['Τιμή τον μήνα', 'Price a month'], ['Κόστος αν γεμίσει: Supabase', 'Cost if full: Supabase'], ['R2', 'R2']], d.packages.map(p => [size(p.bytes).map(x => '+' + x), euro(p.monthly_cents * 10000), euro(monthly(p.bytes, active)), euro(monthly(p.bytes, r2))])),
    span(['Έσοδα και κόστος (εικονικά)', 'Revenue and cost (simulated)'], 'h3'),
    span([`Εικονικά έσοδα συνδρομών: ${euro(income)[0]} τον μήνα. Σημερινή χρήση: ${size(used)[0]}, κόστος 0 € στο δωρεάν όριο. Αν όλοι γέμιζαν τον χώρο τους: ${size(promised)[0]}, ${euro(monthly(promised, r2))[0]} στο R2 ή ${euro(monthly(promised, active))[0]} στο Supabase, χωρίς το δωρεάν μέρος, τα πάγια, τον ΦΠΑ και τις λήψεις.`,
      `Simulated plan revenue: ${euro(income)[1]} a month. Use today: ${size(used)[1]}, cost €0 within the free limit. If everyone filled their space: ${size(promised)[1]}, ${euro(monthly(promised, r2))[1]} at R2 or ${euro(monthly(promised, active))[1]} at Supabase, before free parts, fixed fees, VAT and downloads.`], 'p'),
    el('details', {}, span(['Όρια', 'Limits'], 'summary'), el('form', {onsubmit: run(async e => { e.preventDefault(); await set(Object.fromEntries(fields.map(f => [f.k, Math.round(Number(f.i.value) * (f.mb ? 1e6 : 1))]))); say(['Τα όρια αποθηκεύτηκαν.', 'The limits were saved.']); await render(); })}, ...fields.map(f => f.l), el('button', {type: 'submit', className: 'primary'}, span(['Αποθήκευση ορίων', 'Save limits'])))),
    el('details', {}, span(['Ανά λογαριασμό και εικονικά πακέτα', 'By account and simulated packages'], 'summary'), table([['Λογαριασμός', 'Account'], ['Συνδρομή', 'Plan'], ['Φωτογραφίες', 'Photos'], ['Χώρος', 'Space'], ['', '']], d.accounts.slice(0, 200).map(a => {
      const change = (p, words) => button(words, run(async () => { await rpc('admin_media_package', {p_user: a.id, p_package: p}); say(['Το πακέτο άλλαξε.', 'The package was changed.']); await render(); }));
      return [emails.get(a.id) ?? a.id, a.plan, String(a.photos), both(size(a.used), t(' / '), size(a.included + a.extra)), el('span', {}, a.extra ? change(null, ['Λήξη πακέτων', 'End packages']) : change('plus2', ['+2 GB για δοκιμή', '+2 GB as a test']))]; }))));
  box.id = 'admin-media'; return box;
}
