// Marketplace part of the admin page: open or close, review listings, marks, reports.
import {rpc} from './cloud.mjs';
import {el, span, button, card, field} from './ui.mjs';
import {put} from './i18n.mjs';

const FLAGS = {year_unknown: ['Άγνωστο έτος', 'Unknown year'], mineral_or_fossil: ['Ορυκτό ή πιθανό απολίθωμα', 'Mineral or possible fossil'], suspicious_words: ['Λέξεις που θυμίζουν αρχαίο ή ανασκαφή', 'Words that suggest an antiquity or excavation']};
const STATUS = {review: ['Περιμένει έλεγχο', 'Waiting for review'], published: ['Εμφανίζεται', 'Shown'], sold: ['Έκλεισε', 'Closed']};
const euro = (cents, l) => new Intl.NumberFormat(l, {style: 'currency', currency: 'EUR'}).format(cents / 100);
const pick = (words, options, value) => { const s = el('select', {}, ...options.map(([v, greek, english]) => put(el('option', {value: v}), [greek, english]))); s.value = value; return [el('label', {}, span(words), s), s]; };

function row(l, {run, say, render}) {
  const [noteL, note] = field(['Λόγος (τον βλέπει ο πωλητής)', 'Reason (the seller sees it)'], {maxLength: 500});
  const checked = el('input', {type: 'checkbox'});
  const decide = (action, words, done) => button(words, run(async () => {
    await rpc('admin_market_decide', {p_listing: l.id, p_version: l.version, p_action: action, p_note: note.value, p_checked: checked.checked}); say(done); await render();
  }), action === 'approve' ? 'primary' : 'danger');
  const [idL, identity] = pick(['Δοκιμαστική ένδειξη ταυτότητας', 'Test mark: identity'], [['unverified', 'Δεν ελέγχθηκε', 'Not checked'], ['verified', 'Ελέγχθηκε', 'Checked']], l.identity);
  const [posL, possession] = pick(['Δοκιμαστική ένδειξη κατοχής', 'Test mark: possession'], [['unproven', 'Δεν αποδείχθηκε', 'Not proven'], ['reviewed', 'Ελέγχθηκε', 'Checked']], l.possession);
  return el('article', {className: 'card'}, span(STATUS[l.status], 'strong'), el('h3', {textContent: l.title}),
    span([`${euro(l.asking_cents, 'el-GR')} · ${l.category} · ${l.made_year ?? 'άγνωστο έτος'} · ${l.seller}`, `${euro(l.asking_cents, 'en-IE')} · ${l.category} · ${l.made_year ?? 'year unknown'} · ${l.seller}`], 'p'),
    ...[l.condition, l.description, l.certificate].filter(Boolean).map(t => el('p', {textContent: t, className: 'plain'})),
    ...l.flags.map(f => put(el('p', {className: 'note danger'}), FLAGS[f] ?? [f, f])),
    l.status === 'review' && l.flags.length ? el('label', {}, checked, span([' Έλεγξα τις σημάνσεις και το αντικείμενο επιτρέπεται', ' I checked the flags and the item is allowed'])) : null, noteL,
    el('div', {className: 'actions'}, ...(l.status === 'review' ? [decide('approve', ['Έγκριση', 'Approve'], ['Η αγγελία εγκρίθηκε.', 'The listing was approved.']), decide('reject', ['Επιστροφή για διόρθωση', 'Return for correction'], ['Η αγγελία επιστράφηκε.', 'The listing was returned.'])] : []),
      decide('remove', ['Αφαίρεση', 'Remove'], ['Η αγγελία αφαιρέθηκε.', 'The listing was removed.'])),
    el('details', {}, span(['Ενδείξεις', 'Marks'], 'summary'), idL, posL, button(['Αποθήκευση ενδείξεων', 'Save marks'], run(async () => {
      await rpc('admin_market_marks', {p_listing: l.id, p_identity: identity.value, p_possession: possession.value}); say(['Οι ενδείξεις αποθηκεύτηκαν.', 'The marks were saved.']); await render();
    }))));
}
function report(r, {run, say, render}) {
  const [resL, res] = field(['Τι αποφάσισες', 'What you decided'], {maxLength: 500, required: true});
  return el('article', {className: 'card'}, span([`Αναφορά (${r.code}) για: ${r.about}`, `Report (${r.code}) about: ${r.about}`], 'h3'), el('p', {textContent: r.listing ?? ''}), el('p', {textContent: r.reason, className: 'plain'}),
    ...r.evidence.map(m => el('blockquote', {textContent: m.body, className: 'plain'})),
    el('form', {onsubmit: run(async e => { e.preventDefault(); await rpc('admin_market_close_report', {p_id: r.id, p_resolution: res.value}); say(['Η αναφορά έκλεισε.', 'The report was closed.']); await render(); })}, resL, el('button', {type: 'submit'}, span(['Κλείσιμο αναφοράς', 'Close report']))));
}

export function marketSection(d, tools) {
  const {run, say, render} = tools;
  const box = card(['Δοκιμαστικό marketplace', 'Marketplace test'],
    span(d.open ? [`Ανοιχτό για δοκιμές. Μέλη: ${d.members}.`, `Open for tests. Members: ${d.members}.`] : [`Κλειστό. Μέλη: ${d.members}.`, `Closed. Members: ${d.members}.`], 'p'),
    span(['Αρχαία και πολιτιστικά αντικείμενα απαγορεύονται όλα, ακόμη και με άδεια. Οι σημάνσεις είναι υποδείξεις. Η απουσία σήμανσης δεν αποδεικνύει ότι ένα αντικείμενο επιτρέπεται.', 'Antiquities and cultural objects are all prohibited, even with a permit. The flags are hints. No flag does not prove that an item is allowed.'], 'p'),
    button(d.open ? ['Κλείσιμο του marketplace', 'Close the marketplace'] : ['Άνοιγμα για δοκιμές', 'Open for tests'], run(async () => {
      await rpc('admin_market_open', {p_open: !d.open}); say(d.open ? ['Το marketplace έκλεισε.', 'The marketplace was closed.'] : ['Το marketplace άνοιξε για δοκιμές.', 'The marketplace was opened for tests.']); await render();
    }), d.open ? 'danger' : ''),
    d.reports.length ? el('div', {className: 'grid'}, ...d.reports.map(r => report(r, tools))) : span(['Καμία ανοιχτή αναφορά.', 'No open reports.'], 'p'),
    d.listings.length ? el('div', {className: 'grid'}, ...d.listings.map(l => row(l, tools))) : span(['Καμία αγγελία.', 'No listings.'], 'p'));
  box.id = 'admin-market';
  return box;
}
