// Marketplace part of the admin page: open or close, review listings, marks, reports.
import {gallery} from './photos-ui.js';
import {rpc} from './cloud.mjs';
import {el, span, button, card, field, yearText} from './ui.mjs';
import {put} from './i18n.mjs';

const FLAGS = {cultural_greece: ['Αρχαίο ή πολιτιστικό, προέλευση Ελλάδα. Θέλει άδεια από το ελληνικό κράτος.', 'Antiquity or cultural object, origin Greece. Needs a permit from the Greek state.'],
  cultural_unknown: ['Αρχαίο ή πολιτιστικό, άγνωστη προέλευση. Θέλει άδεια.', 'Antiquity or cultural object, unknown origin. Needs a permit.'],
  cultural_foreign: ['Αρχαίο ή πολιτιστικό από άλλη χώρα. Έλεγξε αν πρέπει να ζητήσεις έγγραφο νόμιμης εξαγωγής ή εισαγωγής στην ΕΕ.', 'Antiquity or cultural object from another country. Check whether to ask for proof of legal export or EU import.'],
  year_unknown: ['Άγνωστο έτος', 'Unknown year'], mineral_or_fossil: ['Ορυκτό ή πιθανό απολίθωμα', 'Mineral or possible fossil'], suspicious_words: ['Λέξεις που θυμίζουν αρχαίο ή ανασκαφή', 'Words that suggest an antiquity or excavation']};
const PERMIT = {requested: ['Έγγραφο: ζητήθηκε, δεν έχει σταλεί', 'Document: asked for, not sent yet'], submitted: ['Έγγραφο: στάλθηκε, άνοιξέ το πριν αποφασίσεις', 'Document: sent, open it before you decide'], verified: ['Έγγραφο: ελέγχθηκε', 'Document: checked'], rejected: ['Έγγραφο: δεν έγινε δεκτό', 'Document: not accepted']};
const STATUS = {review: ['Περιμένει έλεγχο', 'Waiting for review'], published: ['Εμφανίζεται', 'Shown'], sold: ['Έκλεισε', 'Closed']};
const euro = (cents, l) => new Intl.NumberFormat(l, {style: 'currency', currency: 'EUR'}).format(cents / 100);
const pick = (words, options, value) => { const s = el('select', {}, ...options.map(([v, greek, english]) => put(el('option', {value: v}), [greek, english]))); s.value = value; return [el('label', {}, span(words), s), s]; };

async function openPermit(l) {
  const d = await rpc('admin_market_permit', {p_listing: l.id});
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(d.content), c => c.charCodeAt(0))], {type: d.mime}));
  el('a', {href: url, download: 'permit.' + {'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png'}[d.mime]}).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function row(l, {run, say, render, pictures = []}) {
  const [noteL, note] = field(['Λόγος (τον βλέπει ο πωλητής)', 'Reason (the seller sees it)'], {maxLength: 500});
  const checked = el('input', {type: 'checkbox'});
  const decide = (action, words, done) => button(words, run(async () => {
    await rpc('admin_market_decide', {p_listing: l.id, p_version: l.version, p_action: action, p_note: note.value, p_checked: checked.checked}); say(done); await render();
  }), action === 'approve' ? 'primary' : 'danger');
  const [idL, identity] = pick(['Δοκιμαστική ένδειξη ταυτότητας', 'Test mark: identity'], [['unverified', 'Δεν ελέγχθηκε', 'Not checked'], ['verified', 'Ελέγχθηκε', 'Checked']], l.identity);
  const [posL, possession] = pick(['Δοκιμαστική ένδειξη κατοχής', 'Test mark: possession'], [['unproven', 'Δεν αποδείχθηκε', 'Not proven'], ['reviewed', 'Ελέγχθηκε', 'Checked']], l.possession);
  return el('article', {className: 'card'}, span(STATUS[l.status], 'strong'), el('h3', {textContent: l.title}), gallery(pictures.filter(p => p.ref === l.id), l.title),
    span([`${euro(l.asking_cents, 'el-GR')} · ${l.category} · ${yearText(l.made_year)[0]} · ${l.seller}`, `${euro(l.asking_cents, 'en-IE')} · ${l.category} · ${yearText(l.made_year)[1]} · ${l.seller}`], 'p'),
    ...[l.condition, l.description, l.certificate].filter(Boolean).map(t => el('p', {textContent: t, className: 'plain'})),
    ...l.flags.map(f => put(el('p', {className: 'note danger'}), FLAGS[f] ?? [f, f])),
    l.origin_country ? span([`Χώρα προέλευσης: ${l.origin_country}`, `Country of origin: ${l.origin_country}`], 'p') : null, PERMIT[l.permit] ? span(PERMIT[l.permit], 'p') : null,
    l.permit === 'submitted' ? button(['Άνοιγμα εγγράφου', 'Open document'], run(() => openPermit(l))) : null,
    l.status === 'review' && l.flags.length ? el('label', {}, checked, span([' Έλεγξα τις σημάνσεις και το αντικείμενο επιτρέπεται', ' I checked the flags and the item is allowed'])) : null, noteL,
    el('div', {className: 'actions'}, ...(l.status === 'review' ? [decide('approve', ['Έγκριση', 'Approve'], ['Η αγγελία εγκρίθηκε.', 'The listing was approved.']), decide('reject', ['Επιστροφή για διόρθωση', 'Return for correction'], ['Η αγγελία επιστράφηκε.', 'The listing was returned.']),
        button(['Ζήτησε έγγραφο', 'Ask for a document'], run(async () => { await rpc('admin_market_ask_permit', {p_listing: l.id, p_version: l.version, p_note: note.value}); say(['Ζητήθηκε έγγραφο από τον πωλητή.', 'The seller was asked for a document.']); await render(); }))] : []),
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
    span(['Για αρχαία και πολιτιστικά αντικείμενα από την Ελλάδα ή άγνωστης προέλευσης, η έγκριση γίνεται μόνο αφού σταλεί άδεια. Το αρχείο διαγράφεται μετά την απόφαση. Οι σημάνσεις είναι υποδείξεις. Η απουσία σήμανσης δεν αποδεικνύει ότι ένα αντικείμενο επιτρέπεται.', 'For antiquities and cultural objects of Greek or unknown origin, approval is possible only after a permit was sent. The file is deleted after the decision. The flags are hints. No flag does not prove that an item is allowed.'], 'p'),
    button(d.open ? ['Κλείσιμο του marketplace', 'Close the marketplace'] : ['Άνοιγμα για δοκιμές', 'Open for tests'], run(async () => {
      await rpc('admin_market_open', {p_open: !d.open}); say(d.open ? ['Το marketplace έκλεισε.', 'The marketplace was closed.'] : ['Το marketplace άνοιξε για δοκιμές.', 'The marketplace was opened for tests.']); await render();
    }), d.open ? 'danger' : ''),
    d.reports.length ? el('div', {className: 'grid'}, ...d.reports.map(r => report(r, tools))) : span(['Καμία ανοιχτή αναφορά.', 'No open reports.'], 'p'),
    d.listings.length ? el('div', {className: 'grid'}, ...d.listings.map(l => row(l, tools))) : span(['Καμία αγγελία.', 'No listings.'], 'p'));
  box.id = 'admin-market';
  return box;
}
