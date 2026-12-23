// Closed marketplace sandbox. Test listings only: no payments, no uploads, no contracts.
// The server decides what a member may see and do; this page only shows it.
import {configured, session, needsMfa, rpc, message, localItems} from './cloud.mjs';
import {CATEGORIES, category, fieldsFor} from './categories.mjs';
import {el, span, button, card, field, announce, yearText} from './ui.mjs';
import {L, put, translate} from './i18n.mjs';
import {FEATURES} from './config.mjs';
import * as photos from './photos.mjs';
import {photoPanel, gallery, ROLES} from './photos-ui.js';

const root = document.getElementById('market');
const status = document.getElementById('market-status');
const say = t => announce(status, t, put);
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { say(message(e.code ?? e.message)); } };
const line = (greek, english) => span([greek, english], 'p');
const both = fn => [fn('el-GR'), fn('en-IE')];
const euro = cents => both(l => new Intl.NumberFormat(l, {style: 'currency', currency: 'EUR'}).format(cents / 100));
const when = d => both(l => new Date(d).toLocaleString(l, {dateStyle: 'short', timeStyle: 'short'}));
const text = (tag, value, className = '') => el(tag, {textContent: value, className});
const cents = input => Math.round(Number(input.value) * 100);

const TRADER = [['private', 'Ιδιώτης', 'Private person'], ['business', 'Επαγγελματίας', 'Business']];
const STATUS = {draft: ['Δεν εγκρίθηκε, διόρθωσέ τη', 'Not approved, correct it'], review: ['Περιμένει έλεγχο', 'Waiting for review'], published: ['Εμφανίζεται στα μέλη', 'Shown to members'],
  sold: ['Έκλεισε με δεκτή προσφορά', 'Closed with an accepted offer'], withdrawn: ['Την απέσυρες', 'You withdrew it'], removed: ['Την αφαίρεσε ο διαχειριστής', 'Removed by the administrator']};
const OFFER = {open: ['Ανοιχτή', 'Open'], accepted: ['Δεκτή', 'Accepted'], declined: ['Δεν έγινε δεκτή', 'Declined'], withdrawn: ['Αποσύρθηκε', 'Withdrawn'], expired: ['Έληξε', 'Expired']};
const REPORT = [['prohibited', 'Απαγορευμένο αντικείμενο', 'Prohibited item'], ['counterfeit', 'Υποψία πλαστού', 'Suspected counterfeit'], ['fraud', 'Υποψία απάτης', 'Suspected fraud'], ['abuse', 'Προσβλητική συμπεριφορά', 'Abusive behaviour'], ['other', 'Άλλο', 'Other']];
const ORIGIN = [['', 'Διάλεξε', 'Choose'], ['greece', 'Ελλάδα', 'Greece'], ['foreign', 'Άλλη χώρα', 'Another country'], ['unknown', 'Δεν ξέρω', 'I do not know']];
const PERMIT = {requested: ['Ο διαχειριστής ζητά άδεια ή έγγραφο', 'The administrator asks for a permit or document'], submitted: ['Το έγγραφο στάλθηκε και περιμένει έλεγχο', 'The document was sent and waits for review'],
  verified: ['Το έγγραφο ελέγχθηκε. Το αρχείο διαγράφηκε.', 'The document was checked. The file was deleted.'], rejected: ['Το έγγραφο δεν έγινε δεκτό. Το αρχείο διαγράφηκε.', 'The document was not accepted. The file was deleted.']};
const label = (list, v) => { const o = list.find(x => x[0] === v); return o ? [o[1], o[2]] : [v, v]; };

function choice(name, options) {
  const s = el('select', {}, ...options.map(([value, greek, english]) => put(el('option', {value}), [greek, english])));
  return [el('label', {}, span(name), s), s];
}
function area(name, props) { const t = el('textarea', {rows: 3, ...props}); return [el('label', {}, span(name), t), t]; }
const form = (submit, children, title) => {
  const send = el('button', {type: 'submit', className: 'primary'}, span(title));
  return el('form', {onsubmit: async e => { e.preventDefault(); send.disabled = true; await run(submit)(); send.disabled = false; }}, ...children, send);
};
const fold = (title, ...children) => el('details', {}, span(title, 'summary'), ...children);
const box = (id, title, ...children) => { const n = card(title, ...children); n.id = id; return n; };

let home, editing = null, pictures = [], sources = [];

// ---------- one listing ----------
function warning(l) {
  const from = l.origin === 'foreign' ? [`Προέλευση: ${l.origin_country}.`, `Origin: ${l.origin_country}.`] : l.origin === 'greece' ? ['Προέλευση: Ελλάδα.', 'Origin: Greece.'] : ['Προέλευση: άγνωστη.', 'Origin: unknown.'];
  const seen = l.permit === 'verified' ? [' Ο διαχειριστής είδε έγγραφο του πωλητή (δοκιμαστική ένδειξη).', ' The administrator saw a document of the seller (test mark).'] : [' Δεν έχει ελεγχθεί έγγραφο.', ' No document has been checked.'];
  return ['ΠΡΟΣΟΧΗ: αρχαίο ή πολιτιστικό αντικείμενο. ' + from[0] + seen[0] + ' Η κατοχή, η πώληση και η εξαγωγή του υπόκεινται σε νόμους. Ο έλεγχος δεν αποδεικνύει νόμιμη προέλευση ή γνησιότητα.',
    'WARNING: antiquity or cultural object. ' + from[1] + seen[1] + ' Laws apply to its possession, sale and export. The check does not prove legal origin or authenticity.'];
}
// Photos are drawn again as JPEG, smaller and without location data. PDF files are sent as they are.
async function fileText(file) {
  let blob = file;
  if (file.type !== 'application/pdf') {
    let picture; try { picture = await createImageBitmap(file); } catch { throw Object.assign(new Error(), {code: 'invalid_file'}); }
    const k = Math.min(1, 2000 / Math.max(picture.width, picture.height));
    const canvas = el('canvas', {width: Math.round(picture.width * k), height: Math.round(picture.height * k)});
    canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
    blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85));
  }
  if (!blob || blob.size > 3145728) throw Object.assign(new Error(), {code: 'invalid_file'});
  const bytes = new Uint8Array(await blob.arrayBuffer()); let out = '';
  for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(out);
}
function permitForm(l) {
  const [fileL, file] = field(['Άδεια κατοχής ή κυριότητας (PDF ή φωτογραφία, έως 3 MB)', 'Possession or ownership permit (PDF or photo, up to 3 MB)'], {type: 'file', accept: 'application/pdf,image/jpeg,image/png', required: true});
  return form(async () => {
    await rpc('market_send_permit', {p_listing: l.id, p_file: await fileText(file.files[0])});
    say(['Το έγγραφο στάλθηκε στον διαχειριστή.', 'The document was sent to the administrator.']); await draw();
  }, [line('Δοκιμή: στείλε ένα ψεύτικο έγγραφο, όχι πραγματική άδεια με προσωπικά στοιχεία. Το αρχείο το ανοίγει μόνο ο διαχειριστής και διαγράφεται μετά την απόφαση.', 'Test: send a made-up document, not a real permit with personal details. Only the administrator can open the file and it is deleted after the decision.'), fileL], ['Αποστολή εγγράφου', 'Send document']);
}
function facts(l) {
  const c = category(l.category);
  return [span(['ΔΟΚΙΜΑΣΤΙΚΗ ΑΓΓΕΛΙΑ', 'TEST LISTING'], 'strong'), text('h3', l.title), put(el('p', {className: 'price'}), euro(l.asking_cents)),
    span([`${c?.el ?? l.category} · ${yearText(l.made_year)[0]}`, `${c?.en ?? l.category} · ${yearText(l.made_year)[1]}`], 'p'),
    l.cultural ? put(el('p', {className: 'note danger'}), warning(l)) : null,
    l.condition ? text('p', l.condition) : null, l.description ? text('p', l.description, 'plain') : null];
}
function marks(l) {
  return el('ul', {className: 'details'},
    span([`Πωλητής: ${l.seller}, ${label(TRADER, l.trader)[0].toLowerCase()}`, `Seller: ${l.seller}, ${label(TRADER, l.trader)[1].toLowerCase()}`], 'li'),
    span(l.identity === 'verified' ? ['Ταυτότητα: δοκιμαστική ένδειξη ελέγχου', 'Identity: test mark of a check'] : ['Ταυτότητα: δεν ελέγχθηκε', 'Identity: not checked'], 'li'),
    span(l.possession === 'reviewed' ? ['Κατοχή: δοκιμαστική ένδειξη ελέγχου', 'Possession: test mark of a check'] : ['Κατοχή: δεν αποδείχθηκε', 'Possession: not proven'], 'li'),
    span(l.authentication === 'none' ? ['Γνησιότητα: δεν ελέγχθηκε', 'Authenticity: not checked']
      : [`Γνησιότητα: ο πωλητής δηλώνει πιστοποίηση «${l.certificate}». Δεν την ελέγξαμε.`, `Authenticity: the seller states the certificate “${l.certificate}”. We did not check it.`], 'li'));
}
function reportForm(listing, conversation) {
  const [codeL, code] = choice(['Λόγος', 'Reason'], REPORT), [whyL, why] = area(['Τι συνέβη', 'What happened'], {maxLength: 1000, required: true});
  return fold(['Αναφορά', 'Report'], form(async () => {
    await rpc('market_report', {p_listing: listing, p_conversation: conversation, p_code: code.value, p_reason: why.value});
    why.value = ''; say(['Η αναφορά στάλθηκε στον διαχειριστή.', 'The report was sent to the administrator.']);
  }, [conversation ? line('Μαζί στέλνονται τα 10 τελευταία μηνύματα που έγραψε η άλλη πλευρά.', 'The last 10 messages written by the other side are sent with it.') : null, codeL, whyL].filter(Boolean), ['Αποστολή αναφοράς', 'Send report']));
}
const blockButton = (listing, conversation) => button(['Αποκλεισμός μέλους', 'Block member'], run(async () => {
  if (!confirm(L('Να αποκλειστεί το μέλος; Δεν θα βλέπετε αγγελίες και δεν θα στέλνετε μηνύματα ο ένας στον άλλο.', 'Block this member? You will not see each other’s listings or send each other messages.'))) return;
  await rpc('market_block', {p_listing: listing, p_conversation: conversation}); say(['Το μέλος αποκλείστηκε.', 'The member was blocked.']); await draw();
}), 'danger');
function listingCard(l) {
  const article = el('article', {className: 'card'}, gallery(pictures.filter(p => p.ref === l.id), l.title), ...facts(l), marks(l));
  if (!home.me) return article;
  const [amountL, amount] = field(['Προσφορά (€)', 'Offer (€)'], {type: 'number', min: 0.01, max: 100000000, step: 0.01, required: true});
  const [bodyL, body] = area(['Μήνυμα', 'Message'], {maxLength: 2000, required: true});
  article.append(fold(['Κάνε δοκιμαστική προσφορά', 'Make a test offer'], line('Η προσφορά δεν σε δεσμεύει και δεν γίνεται πληρωμή.', 'The offer does not bind you and no payment is made.'),
      form(async () => { const c = await rpc('market_offer', {p_listing: l.id, p_amount_cents: cents(amount)}); say(['Η προσφορά στάλθηκε.', 'The offer was sent.']); await open(c); }, [amountL], ['Αποστολή προσφοράς', 'Send offer'])),
    fold(['Ρώτησε τον πωλητή', 'Ask the seller'], form(async () => { const c = await rpc('market_send', {p_listing: l.id, p_conversation: null, p_body: body.value}); say(''); await open(c); }, [bodyL], ['Αποστολή μηνύματος', 'Send message'])),
    reportForm(l.id, null), el('div', {className: 'actions'}, blockButton(l.id, null)));
  return article;
}

// Listing photographs are separate copies. Private photographs of the collection stay private.
function listingPhotos(l) {
  return fold(['Φωτογραφίες αγγελίας', 'Listing photos'], photoPanel({module: 'market', ref: l.id, roles: ['front', 'reverse', 'edge', 'certificate', 'detail'], cloud: true, sources,
    notice: ['Ανεβαίνει χωριστό αντίγραφο για την αγγελία. Τα μέλη το βλέπουν μόνο μετά την έγκριση του διαχειριστή. Μην δείχνεις πρόσωπα, διευθύνσεις ή προσωπικά στοιχεία.', 'A separate copy is uploaded for the listing. Members see it only after the administrator approves it. Do not show faces, addresses or personal details.'],
    before: () => confirm(l.status === 'published' ? L('Η αγγελία θα κρυφτεί μέχρι να εγκρίνει ο διαχειριστής τη νέα φωτογραφία. Οι ανοιχτές προσφορές κλείνουν. Να συνεχίσω;', 'The listing will be hidden until the administrator approves the new photo. Open offers close. Continue?')
      : L('Να δημοσιευτεί αυτό το αντίγραφο στην αγγελία μετά από έγκριση;', 'Publish this copy on the listing after approval?'))}));
}
let sending = false;
async function sendPhotos() {
  if (sending || !(await photos.waiting()).some(a => a.state === 'pending' && !a.tries) && !(await removing())) return;
  sending = true;
  try { const r = await photos.syncPhotos({manual: true}); if (r.state !== 'ok') say(message(r.state)); else if (r.sent) { say(['Η φωτογραφία ανέβηκε και περιμένει έγκριση.', 'The photo was uploaded and waits for approval.']); await draw(); } } finally { sending = false; }
}
const removing = () => photos.unsent();
if (FEATURES.media) window.addEventListener('photos:changed', () => run(sendPhotos)());

// ---------- own listings ----------
function sellForm(l) {
  const [titleL, title] = field(['Τίτλος', 'Title'], {maxLength: 120, required: true, value: l?.title ?? ''});
  const [catL, cat] = choice(['Κατηγορία', 'Category'], CATEGORIES.map(c => [c.value, c.el, c.en]));
  cat.value = l?.category ?? CATEGORIES[0].value;
  const [yearL, year] = field(['Έτος κατασκευής ή έκδοσης (κενό αν δεν το ξέρεις, -300 για το 300 π.Χ.)', 'Year made or issued (empty if you do not know, -300 for 300 BC)'], {type: 'number', min: -10000, max: 2100, step: 1, value: l?.made_year ?? ''});
  const [condL, cond] = field(['Κατάσταση', 'Condition'], {maxLength: 120, value: l?.condition ?? ''});
  const [priceL, price] = field(['Τιμή που ζητάς (€)', 'Asking price (€)'], {type: 'number', min: 0.01, max: 100000000, step: 0.01, required: true, value: l ? String(l.asking_cents / 100) : ''});
  const [descL, desc] = area(['Περιγραφή', 'Description'], {maxLength: 2000, value: l?.description ?? ''});
  const [certL, cert] = field(['Πιστοποίηση τρίτου, αν υπάρχει (εταιρεία και αριθμός)', 'Third-party certificate, if any (company and number)'], {maxLength: 120, value: l?.certificate ?? ''});
  const declared = el('input', {type: 'checkbox', required: true});
  const cult = el('input', {type: 'checkbox', checked: l?.cultural ?? false});
  const cultural = {label: el('label', {}, cult, span([' Είναι αρχαίο ή προστατευόμενο πολιτιστικό αντικείμενο', ' It is an antiquity or a protected cultural object']))};
  const [originL, origin] = choice(['Χώρα προέλευσης', 'Country of origin'], ORIGIN); origin.value = l?.origin ?? '';
  const [countryL, country] = field(['Ποια χώρα', 'Which country'], {maxLength: 60, value: l?.origin_country ?? ''});
  const extra = el('div', {className: 'note danger', id: 'cultural'},
    line('ΠΡΟΣΟΧΗ: για αρχαία και πολιτιστικά αντικείμενα ισχύουν ειδικοί νόμοι. Η αγγελία εμφανίζεται μόνο μετά από έλεγχο. Για προέλευση από την Ελλάδα ή άγνωστη, πρέπει να στείλεις άδεια κατοχής ή κυριότητας από το ελληνικό κράτος. Για άλλη χώρα, ο διαχειριστής αποφασίζει αν θα ζητήσει έγγραφο.',
      'WARNING: special laws apply to antiquities and cultural objects. The listing is shown only after review. For Greek or unknown origin you must send a possession or ownership permit from the Greek state. For another country, the administrator decides whether to ask for a document.'), originL, countryL);
  const old = () => cult.checked || (year.value !== '' && Number(year.value) <= 1830);
  const refresh = () => { extra.hidden = !old(); origin.required = old(); countryL.hidden = origin.value !== 'foreign'; country.required = old() && origin.value === 'foreign'; };
  for (const n of [cult, year, origin]) n.addEventListener('input', refresh);
  refresh();
  let items = []; try { items = localItems(); } catch { /* damaged local data: typing by hand still works */ }
  const [pickL, pick] = choice(['Συμπλήρωση από τη συλλογή μου (προαιρετικά)', 'Fill in from my collection (optional)'], [['', '—', '—'], ...items.map(i => [i.id, i.name, i.name])]);
  // Only name, category, year and condition are copied. Cost, estimate, notes and serial numbers stay private.
  pick.addEventListener('change', () => {
    const i = items.find(x => x.id === pick.value); if (!i) return;
    title.value = i.name; cat.value = i.category; year.value = i.details.year ?? ''; refresh();
    const f = fieldsFor(i.category).find(x => ['grade', 'condition'].includes(x.key) && i.details[x.key] !== undefined);
    const o = f?.options?.find(x => x[0] === i.details[f.key]);
    cond.value = f ? o ? L(o[1], o[2]) : String(i.details[f.key]) : '';
  });
  return box('sell', l ? ['Διόρθωση αγγελίας', 'Correct the listing'] : ['Νέα δοκιμαστική αγγελία', 'New test listing'],
    line('Ο διαχειριστής ελέγχει κάθε αγγελία πριν τη δουν τα άλλα μέλη. Μην γράφεις τηλέφωνο, διεύθυνση ή στοιχεία τράπεζας.', 'The administrator checks every listing before other members see it. Do not type a phone number, address or bank details.'),
    form(async () => {
      await rpc('market_save_listing', {p: {id: l?.id ?? null, title: title.value, category: cat.value, made_year: year.value === '' ? null : Number(year.value), condition: cond.value,
        asking_cents: cents(price), description: desc.value, certificate: cert.value, declared: declared.checked,
        cultural: old(), origin: old() ? origin.value : '', origin_country: old() && origin.value === 'foreign' ? country.value : ''}});
      editing = null; say(['Η αγγελία στάλθηκε για έλεγχο.', 'The listing was sent for review.']); await draw();
    }, [...(items.length && !l ? [pickL] : []), titleL, el('div', {className: 'fields'}, catL, yearL, priceL), condL, descL, certL,
      cultural.label, extra,
      el('label', {}, declared, span([' Δηλώνω ότι τα στοιχεία είναι αληθινά, ότι έγραψα αν το αντικείμενο είναι αρχαίο ή πολιτιστικό, ότι δεν προέρχεται από παράνομη ανασκαφή ή εξαγωγή και ότι δεν γνωρίζω ότι είναι πλαστό ή κλεμμένο.',
        ' I state that the details are true, that I said whether the item is an antiquity or a cultural object, that it does not come from an illegal excavation or export, and that I do not know it to be fake or stolen.']))], ['Αποστολή για έλεγχο', 'Send for review']),
    l ? button(['Ακύρωση', 'Cancel'], () => { editing = null; show(); }) : null);
}
function mineCard() {
  return box('mine', ['Οι αγγελίες μου', 'My listings'], ...(home.mine.length ? [el('div', {className: 'grid'}, ...home.mine.map(l => el('article', {className: 'card'}, ...facts(l), span(STATUS[l.status], 'strong'),
    FEATURES.media && home.open && home.me && ['draft', 'review', 'published', 'withdrawn'].includes(l.status) ? listingPhotos(l) : null,
    PERMIT[l.permit] ? span(PERMIT[l.permit], 'p') : null, l.note ? span([`Μήνυμα διαχειριστή: ${l.note}`, `Message from the administrator: ${l.note}`], 'p') : null,
    home.open && l.status === 'review' && ['requested', 'submitted'].includes(l.permit) ? permitForm(l) : null,
    home.open && ['draft', 'review', 'published', 'withdrawn'].includes(l.status) && home.me ? button(['Διόρθωση', 'Correct'], () => { editing = l; show(); document.getElementById('sell').scrollIntoView(); }) : null,
    ['draft', 'review', 'published'].includes(l.status) ? button(['Απόσυρση', 'Withdraw'], run(async () => { await rpc('market_withdraw', {p_listing: l.id}); say(['Η αγγελία αποσύρθηκε.', 'The listing was withdrawn.']); await draw(); })) : null)))]
    : [line('Δεν έχεις αγγελίες.', 'You have no listings.')]));
}

// ---------- conversations ----------
async function open(id) {
  const c = await rpc('market_conversation', {p_conversation: id});
  const [bodyL, body] = area(['Μήνυμα', 'Message'], {maxLength: 2000, required: true});
  const act = (offer, action, words) => button(words, run(async () => {
    if (action === 'accept' && !confirm(L('Να γίνει δεκτή η δοκιμαστική προσφορά; Η αγγελία θα κλείσει.', 'Accept the test offer? The listing will close.'))) return;
    await rpc('market_answer', {p_offer: offer.id, p_action: action}); say(['Η απάντηση καταγράφηκε.', 'The answer was recorded.']); await open(id);
  }));
  root.replaceChildren(el('div', {className: 'actions'}, button(['← Πίσω', '← Back'], run(async () => { say(''); await draw(); })), button(['Ανανέωση', 'Refresh'], run(() => open(id)))),
    box('conversation', [`Συνομιλία με: ${c.other}`, `Conversation with: ${c.other}`], text('p', c.title), span(['ΔΟΚΙΜΑΣΤΙΚΗ ΣΥΝΑΛΛΑΓΗ. Καμία πληρωμή.', 'TEST DEAL. No payment.'], 'strong'),
      ...c.offers.map(o => el('div', {className: 'conflict'}, span([`${o.mine ? 'Η προσφορά σου' : 'Προσφορά'}: ${euro(o.amount_cents)[0]} · ${OFFER[o.status][0]}`, `${o.mine ? 'Your offer' : 'Offer'}: ${euro(o.amount_cents)[1]} · ${OFFER[o.status][1]}`], 'p'),
        o.status !== 'open' || !home.open ? null : el('div', {className: 'actions'}, ...(o.mine ? [act(o, 'withdraw', ['Απόσυρση προσφοράς', 'Withdraw offer'])] : [act(o, 'accept', ['Αποδοχή', 'Accept']), act(o, 'decline', ['Απόρριψη', 'Decline'])])))),
      el('ul', {className: 'talk'}, ...c.messages.map(m => el('li', {}, span([`${m.mine ? 'Εσύ' : c.other} · ${when(m.at)[0]}`, `${m.mine ? 'You' : c.other} · ${when(m.at)[1]}`], 'small'), text('p', m.body, 'plain')))),
      home.open ? form(async () => { await rpc('market_send', {p_listing: null, p_conversation: id, p_body: body.value}); say(''); await open(id); }, [bodyL], ['Αποστολή μηνύματος', 'Send message']) : null,
      line('Μην στέλνεις τηλέφωνο, διεύθυνση, στοιχεία τράπεζας ή έγγραφα ταυτότητας.', 'Do not send a phone number, address, bank details or identity documents.'),
      reportForm(null, id), el('div', {className: 'actions'}, blockButton(null, id))));
  translate(root);
}
function conversationsCard() {
  return box('conversations', ['Προσφορές και μηνύματα', 'Offers and messages'], ...(home.conversations.length ? home.conversations.map(c => el('p', {},
    button([`${c.title} · ${c.other} · ${c.selling ? 'πουλάς' : 'αγοράζεις'} · ${when(c.at)[0]}`, `${c.title} · ${c.other} · ${c.selling ? 'selling' : 'buying'} · ${when(c.at)[1]}`], run(() => open(c.id))))) : [line('Καμία συνομιλία.', 'No conversations.')]));
}

// ---------- membership ----------
function joinCard() {
  const [nameL, name] = field(['Δημόσιο όνομα (όχι το πραγματικό σου)', 'Public name (not your real one)'], {maxLength: 40, required: true, value: home.me?.name ?? ''});
  const [traderL, trader] = choice(['Πουλάω ως', 'I sell as'], TRADER); trader.value = home.me?.trader ?? 'private';
  const agree = el('input', {type: 'checkbox', required: true});
  const join = form(async () => { await rpc('market_join', {p_name: name.value, p_trader: trader.value, p_agree: agree.checked}); say(['Το προφίλ αποθηκεύτηκε.', 'The profile was saved.']); await draw(); },
    [nameL, traderL, el('label', {}, agree, span([' Συμφωνώ: τα άλλα μέλη βλέπουν το όνομα, την ιδιότητα και τις εγκεκριμένες αγγελίες μου. Οι αγγελίες είναι δοκιμαστικές και δεν γίνονται πληρωμές.',
      ' I agree: other members see my name, my status and my approved listings. The listings are tests and no payments are made.']))], home.me ? ['Αλλαγή προφίλ', 'Change profile'] : ['Συμμετοχή στη δοκιμή', 'Join the test']);
  if (!home.me) return box('membership', ['Συμμετοχή', 'Membership'], join);
  return box('membership', ['Το προφίλ μου', 'My profile'], span([`${home.me.name} · ${label(TRADER, home.me.trader)[0]}`, `${home.me.name} · ${label(TRADER, home.me.trader)[1]}`], 'p'),
    home.open ? fold(['Αλλαγή προφίλ', 'Change profile'], join) : null,
    ...home.blocks.map(b => el('div', {className: 'actions'}, span([`Αποκλεισμένο μέλος: ${b.name}`, `Blocked member: ${b.name}`]), button(['Άρση αποκλεισμού', 'Unblock'], run(async () => { await rpc('market_unblock', {p_id: b.id}); say(''); await draw(); })))),
    button(['Αποχώρηση και διαγραφή των στοιχείων μου', 'Leave and delete my data here'], run(async () => {
      if (!confirm(L('Θα διαγραφούν οι αγγελίες, οι προσφορές και οι συνομιλίες σου στο marketplace, και από την άλλη πλευρά. Η συλλογή σου δεν αλλάζει. Να συνεχίσω;', 'Your marketplace listings, offers and conversations will be deleted, for the other side too. Your collection does not change. Continue?'))) return;
      await rpc('market_leave'); editing = null; say(['Τα στοιχεία σου στο marketplace διαγράφηκαν.', 'Your marketplace data was deleted.']); await draw();
    }), 'danger'));
}
function show() {
  const parts = [];
  if (!home.open) parts.push(box('closed', ['Το marketplace είναι κλειστό', 'The marketplace is closed'], line('Ο διαχειριστής το ανοίγει μόνο για δοκιμές.', 'The administrator opens it only for tests.')));
  if (home.open && !home.me) parts.push(joinCard());
  if (home.me) parts.push(mineCard());
  if (home.open) parts.push(box('listings', ['Αγγελίες άλλων μελών', 'Listings of other members'], ...(home.listings.length ? [el('div', {className: 'grid'}, ...home.listings.map(listingCard))] : [line('Δεν υπάρχουν ακόμη. Οι δικές σου είναι στην κάρτα «Οι αγγελίες μου».', 'None yet. Yours are in the card “My listings”.')])));
  if (home.me) { parts.push(conversationsCard()); if (home.open) parts.push(sellForm(editing)); parts.push(joinCard()); }
  root.replaceChildren(...parts); translate(root);
}
async function draw() {
  home = await rpc('market_home');
  if (FEATURES.media) {
    try {
      pictures = home.listings.length ? await rpc('media_listings', {p_listings: home.listings.map(l => l.id)}) : [];
      const names = new Map(localItems().map(i => [i.id, i.name]));
      sources = (await photos.list('vault')).filter(a => names.has(a.ref)).map(a => ({photo: a, words: ROLES[a.role].map(w => `${names.get(a.ref)}, ${w}`)}));
    } catch (e) { pictures = []; say(message(e.code ?? e.message)); }
  }
  show();
}

const blocked = words => root.replaceChildren(card(['Χωρίς πρόσβαση', 'No access'], span(words, 'p'), el('a', {href: '/account/', className: 'button'}, span(['Λογαριασμός', 'Account']))));
const s = session();
if (!configured || !s) blocked(['Συνδέσου πρώτα από τη σελίδα Λογαριασμός.', 'Sign in first on the Account page.']);
else if (needsMfa(s)) blocked(['Δώσε τον κωδικό δεύτερου παράγοντα στη σελίδα Λογαριασμός.', 'Enter the second factor code on the Account page.']);
else run(draw)();
