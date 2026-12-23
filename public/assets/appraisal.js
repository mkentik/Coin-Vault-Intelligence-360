// Valuation page. The user types prices with their source; the server checks them and computes the estimate.
// This page shows results only: it never computes, guesses or downloads a price.
import {configured, session, needsMfa, rpc, select, message, meta, localItems, writeLocal, sync} from './cloud.mjs';
import {category, fieldsFor} from './categories.mjs';
import {el, span, button, card, field} from './ui.mjs';
import {L, put, translate} from './i18n.mjs';

const root = document.getElementById('valuation');
const status = document.getElementById('valuation-status');
const say = t => { put(status, t); };
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { say(message(e.code ?? e.message)); } };
const line = (greek, english) => span([greek, english], 'p');

const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'CAD', 'AUD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'BGN', 'TRY', 'JPY'];
const minor = currency => currency === 'JPY' ? 1 : 100;
const KIND = [['sold', 'Ολοκληρωμένη πώληση', 'Completed sale'], ['asking', 'Τιμή που ζητά ο πωλητής', 'Asking price']];
const TYPES = [['auction', 'Δημοπρασία', 'Auction'], ['dealer', 'Έμπορος', 'Dealer'], ['marketplace', 'Αγγελία ή marketplace', 'Listing or marketplace'], ['private', 'Ιδιωτική πώληση', 'Private sale'], ['other', 'Άλλο', 'Other']];
const RIGHTS = [['public_page', 'Τη διάβασα σε δημόσια σελίδα', 'I read it on a public page'], ['own_record', 'Δική μου αγορά ή πώληση', 'My own purchase or sale'], ['permission', 'Μου την έδωσε η πηγή με άδεια', 'The source gave it to me with permission']];
const BASIS = [['total', 'Τελική τιμή, με προμήθεια αγοραστή', 'Final price, with the buyer’s premium'], ['hammer', 'Τιμή σφυριού, χωρίς προμήθεια αγοραστή', 'Hammer price, without the buyer’s premium']];
const MATCH = [['unknown', 'Δεν ξέρω', 'I do not know'], ['same', 'Ίδια κατάσταση', 'Same condition'], ['better', 'Καλύτερη από το δικό μου', 'Better than mine'], ['worse', 'Χειρότερη από το δικό μου', 'Worse than mine']];
const REASONS = {
  used: ['Μετράει στην εκτίμηση', 'Counts in the estimate'],
  other_grade: ['Δεν μετράει: διαφορετική ή άγνωστη κατάσταση', 'Not counted: different or unknown condition'],
  fees_unknown: ['Δεν μετράει: Λείπει η προμήθεια αγοραστή', 'Not counted: the buyer’s premium is missing'],
  fx_missing: ['Δεν μετράει: λείπει η ισοτιμία', 'Not counted: the exchange rate is missing'],
  fx_far: ['Δεν μετράει: η ισοτιμία απέχει πάνω από 31 ημέρες από την πώληση', 'Not counted: the exchange rate is more than 31 days from the sale'],
  too_old: ['Δεν μετράει: παλαιότερη από 5 χρόνια', 'Not counted: older than 5 years'],
  duplicate: ['Δεν μετράει: ίδια με άλλη καταχώριση', 'Not counted: same as another entry'],
};
const CONFIDENCE = {low: ['Χαμηλή', 'Low'], medium: ['Μέτρια', 'Medium'], high: ['Υψηλή', 'High']};
const WARNINGS = {
  stale: ['Η πιο πρόσφατη πώληση είναι παλαιότερη από 12 μήνες.', 'The newest sale is more than 12 months old.'],
  one_source: ['Όλες οι τιμές προέρχονται από μία πηγή.', 'All prices come from one source.'],
  wide_range: ['Οι τιμές απέχουν πολύ μεταξύ τους.', 'The prices are far apart.'],
};
const pair = (list, value) => { const o = list.find(x => x[0] === value); return o ? [o[1], o[2]] : [value, value]; };
const both = fn => [fn('el-GR'), fn('en-IE')];
const euro = cents => both(l => new Intl.NumberFormat(l, {style: 'currency', currency: 'EUR'}).format(cents / 100));
const amount = (n, currency) => both(l => new Intl.NumberFormat(l, {style: 'currency', currency}).format(n / minor(currency)));
const day = d => both(l => new Date(d).toLocaleDateString(l, {timeZone: 'UTC'}));
const join = (separator, ...pairs) => [0, 1].map(i => pairs.map(p => [p].flat()[i] ?? p).join(separator));

function choice(label, options, value) {
  const s = el('select', {}, ...options.map(([v, greek, english]) => put(el('option', {value: v}), greek === undefined ? v : [greek, english])));
  s.value = value;
  return [el('label', {}, span(label), s), s];
}

let items = [], current = null, report = null, editing = null;
const body = el('div', {className: 'stack'});

// ---------- estimate ----------
const range = e => join(' – ', euro(e.low_cents), euro(e.high_cents));
function estimateCard() {
  const e = report.estimate, own = items.find(i => i.id === current);
  const box = e.state === 'ok'
    ? card(['Εκτίμηση από τις πωλήσεις που έγραψες', 'Estimate from the sales you typed'],
      put(el('p', {className: 'price'}), euro(e.median_cents)),
      line('Η μεσαία τιμή των πωλήσεων.', 'The middle price of the sales.'),
      span(join(' ', e.sold_count >= 8 ? ['Οι μισές πωλήσεις έγιναν από', 'Half of the sales were from'] : ['Από τη χαμηλότερη έως την υψηλότερη:', 'From the lowest to the highest:'], range(e)), 'p'),
      span(join('', ['Πωλήσεις: ', 'Sales: '], [e.sold_count, e.sold_count], ['. Πηγές: ', '. Sources: '], [e.source_count, e.source_count], ['. Από ', '. From '], day(e.oldest_on), [' έως ', ' to '], day(e.newest_on), ['.', '.']), 'p'),
      span(join('', ['Αξιοπιστία στοιχείων: ', 'Strength of the evidence: '], CONFIDENCE[e.confidence]), 'p'),
      ...e.warnings.map(w => put(el('p', {className: 'note'}), WARNINGS[w])),
      el('div', {className: 'actions'},
        button(['Αποθήκευση αποτίμησης', 'Save valuation'], run(async () => { await rpc('save_valuation', {p_item: current}); say(['Η αποτίμηση αποθηκεύτηκε.', 'The valuation was saved.']); await draw(); }), 'primary'),
        button(['Χρήση ως εκτίμηση στη συλλογή', 'Use as the estimate in the collection'], run(() => apply(e.median_cents)))))
    : card(['Δεν υπάρχουν αρκετά στοιχεία', 'Not enough evidence'],
      span([`Πωλήσεις που μετρούν: ${e.sold_count} από ${e.needed}. Δεν δείχνω εκτίμηση με λιγότερες.`, `Sales that count: ${e.sold_count} of ${e.needed}. No estimate is shown with fewer.`], 'p'));
  box.id = 'estimate';
  if (own) box.append(span(join('', ['Τώρα στη συλλογή: ', 'Now in the collection: '], euro(own.value_cents)), 'p'));
  return box;
}
function askingCard() {
  const a = report.asking, box = card(['Τιμές που ζητούν οι πωλητές', 'Asking prices'],
    line('Δεν μετρούν στην εκτίμηση. Ένας πωλητής ζητά όσο θέλει και η πώληση δεν έχει γίνει.', 'They do not count in the estimate. A seller asks any price and no sale has happened.'),
    a.count ? span(join('', ['Τιμές: ', 'Prices: '], [a.count, a.count], ['. Μεσαία: ', '. Middle: '], euro(a.median_cents), ['. Από ', '. From '], range({low_cents: a.low_cents, high_cents: a.high_cents}), ['.', '.']), 'p')
      : line('Καμία τιμή.', 'No prices.'));
  box.id = 'asking';
  return box;
}

// Writes the middle price into the collection of this device, then the normal sync sends it.
async function apply(cents) {
  if (meta().userId !== session()?.user.id) return say(message(meta().userId ? 'other-account' : 'not-linked'));
  const list = localItems(), found = list.find(i => i.id === current);
  if (!found) return say(['Το αντικείμενο δεν υπάρχει σε αυτή τη συσκευή. Κάνε πρώτα συγχρονισμό από τη σελίδα Λογαριασμός.', 'The item is not on this device. Sync first on the Account page.']);
  if (!confirm(L('Η εκτίμηση στη συλλογή θα γίνει ', 'The estimate in the collection will become ') + L(...euro(cents)) + L('. Να συνεχίσω;', '. Continue?'))) return;
  writeLocal(list.map(i => i.id === current ? {...i, value: cents / 100} : i));
  const r = await sync();
  await load();
  say(r.state === 'ok' && !r.conflicts ? ['Η εκτίμηση της συλλογής άλλαξε και συγχρονίστηκε.', 'The estimate in the collection was changed and synced.']
    : join(' ', ['Η εκτίμηση άλλαξε σε αυτή τη συσκευή.', 'The estimate was changed on this device.'], message(r.state)));
}

// ---------- form ----------
function priceForm(c) {
  const today = new Date().toLocaleDateString('sv-SE'); // local date as YYYY-MM-DD
  const [kindL, kind] = choice(['Είδος τιμής', 'Kind of price'], KIND, c?.kind ?? 'sold');
  const [amountL, sum] = field(['Ποσό', 'Amount'], {type: 'number', min: 0.01, max: 100000000, step: 0.01, required: true, value: c ? String(c.amount / minor(c.currency)) : ''});
  const [currencyL, currency] = choice(['Νόμισμα συναλλαγής', 'Currency'], CURRENCIES.map(x => [x]), c?.currency ?? 'EUR');
  const [dateL, date] = field(['Ημερομηνία πώλησης ή ελέγχου', 'Date of the sale or of the check'], {type: 'date', min: '1900-01-01', max: today, required: true, value: c?.observed_on ?? ''});
  const [basisL, basis] = choice(['Τι περιλαμβάνει η τιμή', 'What the price includes'], BASIS, c?.price_basis ?? 'total');
  const [premiumL, premium] = field(['Προμήθεια αγοραστή (%)', 'Buyer’s premium (%)'], {type: 'number', min: 0, max: 100, step: 0.01, value: c?.premium_percent ?? ''});
  const [rateL, rate] = field(['Ισοτιμία: πόσες μονάδες δίνει 1 €', 'Exchange rate: units for 1 €'], {type: 'number', min: 0.0001, max: 1000000, step: 'any', value: c?.fx_rate ?? ''});
  const [rateDateL, rateDate] = field(['Ημερομηνία ισοτιμίας', 'Date of the exchange rate'], {type: 'date', max: today, value: c?.fx_date ?? ''});
  const [typeL, type] = choice(['Είδος πηγής', 'Kind of source'], TYPES, c?.source_type ?? 'auction');
  const [nameL, name] = field(['Όνομα πηγής', 'Name of the source'], {maxLength: 120, required: true, value: c?.source_name ?? ''});
  const [urlL, url] = field(['Σύνδεσμος (https, προαιρετικά)', 'Link (https, optional)'], {type: 'url', pattern: 'https://.*', maxLength: 500, value: c?.source_url ?? ''});
  const [rightsL, rights] = choice(['Πώς έχεις την τιμή', 'How you have the price'], RIGHTS, c?.rights_basis ?? 'public_page');
  const [matchL, match] = choice(['Κατάσταση σε σχέση με το δικό σου', 'Condition compared with yours'], MATCH, c?.grade_match ?? 'unknown');
  const [gradeL, grade] = field(['Βαθμός ή κατάσταση όπως τη γράφει η πηγή (προαιρετικά)', 'Grade or condition as the source gives it (optional)'], {maxLength: 60, value: c?.grade ?? ''});
  const [noteL, note] = field(['Σημείωση (προαιρετικά)', 'Note (optional)'], {maxLength: 500, value: c?.note ?? ''});
  const rateHelp = line('Γράψε την ισοτιμία της ημέρας της πώλησης, για παράδειγμα από την Ευρωπαϊκή Κεντρική Τράπεζα. Αν 1 € δίνει 1,10 $, γράψε 1.10.', 'Type the rate of the day of the sale, for example from the European Central Bank. If 1 € gives $1.10, type 1.10.');
  const premiumHelp = line('Αν δεν την ξέρεις, άφησέ την κενή. Η τιμή θα αποθηκευτεί, αλλά δεν θα μετρήσει.', 'If you do not know it, leave it empty. The price is saved but does not count.');
  const adapt = () => {
    for (const n of [premiumL, premiumHelp]) n.hidden = basis.value !== 'hammer';
    for (const n of [rateL, rateDateL, rateHelp]) n.hidden = currency.value === 'EUR';
  };
  basis.addEventListener('change', adapt); currency.addEventListener('change', adapt); adapt();
  const optional = v => v.trim() === '' ? null : v.trim();
  const send = el('button', {type: 'submit', className: 'primary'}, span(['Αποθήκευση τιμής', 'Save price']));
  const box = card(c ? ['Διόρθωση τιμής', 'Correct the price'] : ['Νέα τιμή', 'New price'],
    line('Γράψε μόνο τιμές που είδες εσύ. Μην υπολογίζεις τα μεταφορικά. Μην αντιγράφεις κείμενα ή φωτογραφίες της πηγής.', 'Type only prices that you saw yourself. Leave out shipping. Do not copy texts or photos of the source.'),
    el('form', {onsubmit: async e => {
      e.preventDefault();
      send.disabled = true;
      await run(async () => {
        const hammer = basis.value === 'hammer', foreign = currency.value !== 'EUR';
        await rpc('save_comparable', {p: {id: c?.id ?? null, item_id: current, kind: kind.value, amount: Math.round(Number(sum.value) * minor(currency.value)), currency: currency.value,
          observed_on: date.value, price_basis: basis.value, premium_percent: hammer ? optional(premium.value) : null, fx_rate: foreign ? optional(rate.value) : null, fx_date: foreign ? optional(rateDate.value) : null,
          source_type: type.value, source_name: name.value, source_url: optional(url.value), rights_basis: rights.value, grade_match: match.value, grade: optional(grade.value), note: optional(note.value)}});
        editing = null; say(['Η τιμή αποθηκεύτηκε.', 'The price was saved.']); await draw();
      })();
      send.disabled = false;
    }}, kindL, el('div', {className: 'fields'}, amountL, currencyL, dateL), basisL, premiumL, premiumHelp, el('div', {className: 'fields'}, rateL, rateDateL), rateHelp,
    el('div', {className: 'fields'}, typeL, nameL), urlL, rightsL, matchL, gradeL, noteL,
    el('div', {className: 'actions'}, send, c ? button(['Ακύρωση', 'Cancel'], () => { editing = null; show(); }) : null)));
  box.id = 'price-form';
  return box;
}

// ---------- lists ----------
function priceRow(c) {
  const rule = c.kind === 'asking' && c.status === 'used' ? ['Εκτός εκτίμησης: ζητούμενη τιμή', 'Outside the estimate: asking price'] : REASONS[c.status];
  const converted = c.eur_cents !== null && (c.currency !== 'EUR' || c.premium_percent) ? join('', [' → ', ' → '], euro(c.eur_cents)) : ['', ''];
  return el('article', {className: 'card'}, span(pair(KIND, c.kind), 'small'),
    span(join('', amount(c.amount, c.currency), converted), 'h3'),
    span(join(' · ', [c.source_name, c.source_name], pair(TYPES, c.source_type), day(c.observed_on)), 'p'),
    span(join('', pair(MATCH, c.grade_match), c.grade ? [` (${c.grade})`, ` (${c.grade})`] : ['', '']), 'p'),
    c.premium_percent !== null ? span([`Προμήθεια αγοραστή: ${c.premium_percent}%`, `Buyer’s premium: ${c.premium_percent}%`], 'p') : null,
    c.fx_rate !== null ? span(join('', [`Ισοτιμία: 1 € = ${c.fx_rate} ${c.currency}, `, `Rate: 1 € = ${c.fx_rate} ${c.currency}, `], day(c.fx_date)), 'p') : null,
    c.note ? el('p', {textContent: c.note}) : null,
    span(rule, 'strong'),
    c.source_url ? el('p', {}, el('a', {href: c.source_url, target: '_blank', rel: 'noopener noreferrer'}, span(['Άνοιγμα πηγής ↗', 'Open the source ↗']))) : null,
    el('div', {className: 'actions'},
      button(['Διόρθωση', 'Correct'], () => { editing = c; show(); document.getElementById('price-form').scrollIntoView(); }),
      button(['Διαγραφή', 'Delete'], run(async () => {
        if (!confirm(L('Διαγραφή αυτής της τιμής;', 'Delete this price?'))) return;
        await rpc('delete_comparable', {p_id: c.id}); if (editing?.id === c.id) editing = null; say(['Η τιμή διαγράφηκε.', 'The price was deleted.']); await draw();
      }))));
}
function priceList() {
  const box = card(['Οι τιμές που έγραψες', 'The prices you typed'], ...(report.comparables.length ? [el('div', {className: 'grid'}, ...report.comparables.map(priceRow))]
    : [line('Δεν έχεις γράψει τιμές για αυτό το αντικείμενο.', 'You have not typed prices for this item.')]));
  box.id = 'prices';
  return box;
}
function revisionList() {
  const box = card(['Αποθηκευμένες αποτιμήσεις', 'Saved valuations'], ...(report.revisions.length ? report.revisions.map(r => el('details', {},
    span(join(' · ', day(r.at), euro(r.estimate.median_cents), range(r.estimate), CONFIDENCE[r.estimate.confidence]), 'summary'),
    el('ul', {}, ...r.evidence.map(x => span(join(' · ', euro(x.eur_cents), [x.source_name, x.source_name], day(x.observed_on)), 'li')))))
    : [line('Καμία ακόμα. Μια αποθηκευμένη αποτίμηση κρατά τις τιμές της, ακόμα κι αν αλλάξεις τις τιμές αργότερα.', 'None yet. A saved valuation keeps its prices, even if you change the prices later.')]));
  box.id = 'revisions';
  return box;
}

function itemFacts() {
  const i = items.find(x => x.id === current), c = category(i.category);
  const facts = fieldsFor(i.category).filter(f => ['grade', 'condition', 'grading_company'].includes(f.key) && i.details?.[f.key] !== undefined)
    .map(f => { const o = f.options?.find(x => x[0] === i.details[f.key]); return join(': ', [f.el, f.en], o ? [o[1], o[2]] : [i.details[f.key], i.details[f.key]]); });
  return span(join(' · ', c ? [c.el, c.en] : [i.category, i.category], ...facts), 'p');
}
function show() {
  body.replaceChildren(itemFacts(), estimateCard(), askingCard(), priceForm(editing), priceList(), revisionList());
  translate(root);
}
async function draw() {
  const wanted = current, r = await rpc('item_valuation', {p_item: wanted});
  if (wanted !== current) return; // another item was chosen meanwhile
  report = r; show();
}
async function load() {
  items = await select('vault_items?select=id,name,category,value_cents,details&deleted=is.false&order=name');
  if (!items.length) return root.replaceChildren(card(['Δεν υπάρχουν αντικείμενα στο cloud', 'There are no items in the cloud'],
    line('Η αποτίμηση δουλεύει με αντικείμενα που συγχρόνισες. Κάνε πρώτα συγχρονισμό.', 'Valuation works with items that you synced. Sync first.'), account()));
  if (!items.some(i => i.id === current)) current = items[0].id;
  const [label, picker] = choice(['Αντικείμενο', 'Item'], items.map(i => [i.id, i.name, i.name]), current);
  picker.addEventListener('change', run(async () => { current = picker.value; editing = null; say(''); await draw(); }));
  root.replaceChildren(card(['Διάλεξε αντικείμενο', 'Choose an item'], label), body);
  await draw();
}
const account = () => el('a', {href: '/account/', className: 'button'}, span(['Λογαριασμός', 'Account']));
const blocked = text => root.replaceChildren(card(['Χωρίς πρόσβαση', 'No access'], span(text, 'p'), account()));

const s = session();
if (!configured || !s) blocked(['Συνδέσου πρώτα από τη σελίδα Λογαριασμός.', 'Sign in first on the Account page.']);
else if (needsMfa(s)) blocked(['Δώσε τον κωδικό δεύτερου παράγοντα στη σελίδα Λογαριασμός.', 'Enter the second factor code on the Account page.']);
else run(load)();
