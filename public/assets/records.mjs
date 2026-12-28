// Purchase, sale, wish list and tags. These fields are the same for every category and live in the details of an item,
// so they travel through sync and backups like the rest. Other pages use only the fields of the category: a listing or
// an AI request never receives what the member paid or where they bought.
const amount = {type: 'money', min: 0, max: 100000000, step: '0.01'};
// Currencies of a purchase abroad. The person types the rate or the euros; no page asks a service for a rate.
const CURRENCIES = [['USD', 'Δολάριο ΗΠΑ', 'US dollar'], ['GBP', 'Λίρα Αγγλίας', 'Pound sterling'], ['CHF', 'Ελβετικό φράγκο', 'Swiss franc'], ['JPY', 'Γιεν Ιαπωνίας', 'Japanese yen'], ['CAD', 'Δολάριο Καναδά', 'Canadian dollar'], ['AUD', 'Δολάριο Αυστραλίας', 'Australian dollar'], ['NZD', 'Δολάριο Νέας Ζηλανδίας', 'New Zealand dollar'], ['SEK', 'Κορόνα Σουηδίας', 'Swedish krona'], ['NOK', 'Κορόνα Νορβηγίας', 'Norwegian krone'], ['DKK', 'Κορόνα Δανίας', 'Danish krone'], ['PLN', 'Ζλότι Πολωνίας', 'Polish zloty'], ['CZK', 'Κορόνα Τσεχίας', 'Czech koruna'], ['HUF', 'Φιορίνι Ουγγαρίας', 'Hungarian forint'], ['RON', 'Λέου Ρουμανίας', 'Romanian leu'], ['TRY', 'Λίρα Τουρκίας', 'Turkish lira'], ['CNY', 'Γιουάν Κίνας', 'Chinese yuan'], ['HKD', 'Δολάριο Χονγκ Κονγκ', 'Hong Kong dollar'], ['SGD', 'Δολάριο Σιγκαπούρης', 'Singapore dollar'], ['INR', 'Ρουπία Ινδίας', 'Indian rupee'], ['ZAR', 'Ραντ Νότιας Αφρικής', 'South African rand'], ['AED', 'Ντιρχάμ Εμιράτων', 'UAE dirham'], ['ILS', 'Σέκελ Ισραήλ', 'Israeli shekel'], ['MXN', 'Πέσο Μεξικού', 'Mexican peso'], ['BRL', 'Ρεάλ Βραζιλίας', 'Brazilian real']].map(([c, el, en]) => [c, `${el} (${c})`, `${en} (${c})`]);
export const COMMON = [
  {key: 'status', el: 'Λίστα', en: 'List', type: 'select', group: 'list', empty: ['Στη συλλογή μου', 'In my collection'], options: [['wish', 'Επιθυμία, δεν το έχω ακόμα', 'Wish, I do not have it yet'], ['sold', 'Πουλήθηκε', 'Sold']]},
  {key: 'quantity', el: 'Ποσότητα', en: 'Quantity', type: 'number', integer: true, group: 'purchase', min: 1, max: 100000, step: '1'},
  // Zero means that an amount is not known, unless this field says that zero is right, e.g. a gift. The form sets it, no input shows it.
  {key: 'true_zero', el: 'Ποσό που είναι πράγματι 0', en: 'Amount that really is 0', type: 'select', group: 'amounts', options: [['cost', 'Κόστος', 'Cost'], ['value', 'Εκτίμηση', 'Estimate'], ['both', 'Κόστος και εκτίμηση', 'Cost and estimate']]},
  {key: 'valued_on', el: 'Έλεγχος αξίας στις', en: 'Value checked on', type: 'date', group: 'estimate'},
  {key: 'bought_on', el: 'Ημερομηνία αγοράς', en: 'Purchase date', type: 'date', group: 'purchase'},
  {key: 'bought_from', el: 'Από πού αγοράστηκε', en: 'Bought from', type: 'text', group: 'purchase'},
  {key: 'buy_costs', el: 'Μεταφορικά και προμήθεια αγοράς (€)', en: 'Purchase shipping and fees (€)', group: 'purchase', ...amount},
  {key: 'tags', el: 'Ετικέτες, με κόμμα ανάμεσα', en: 'Tags, separated by commas', short: ['Ετικέτες', 'Tags'], type: 'text', group: 'purchase'},
  {key: 'buy_currency', el: 'Νόμισμα αγοράς', en: 'Purchase currency', type: 'select', group: 'currency', empty: ['Ευρώ (EUR)', 'Euro (EUR)'], options: CURRENCIES},
  {key: 'buy_amount', el: 'Ποσό στο αρχικό νόμισμα', en: 'Amount in the original currency', short: ['Αρχικό ποσό', 'Original amount'], group: 'currency', ...amount},
  {key: 'buy_rate', el: 'Ισοτιμία: πόσα έδινε το 1 €', en: 'Rate: how much 1 € bought', short: ['Ισοτιμία', 'Rate'], type: 'number', group: 'currency', min: 0.000001, max: 100000000, step: 'any'},
  {key: 'prev_owners', el: 'Προηγούμενοι κάτοχοι ή συλλογές', en: 'Previous owners or collections', short: ['Προηγούμενοι κάτοχοι', 'Previous owners'], type: 'text', long: true, chars: 500, group: 'provenance'},
  {key: 'auction', el: 'Δημοπρασία: οίκος και τίτλος', en: 'Auction: house and title', short: ['Δημοπρασία', 'Auction'], type: 'text', group: 'provenance'},
  {key: 'lot', el: 'Αριθμός λαχνού', en: 'Lot number', type: 'text', group: 'provenance'},
  {key: 'auction_on', el: 'Ημερομηνία δημοπρασίας', en: 'Auction date', type: 'date', group: 'provenance'},
  {key: 'documents', el: 'Αποδείξεις και έγγραφα που έχω', en: 'Receipts and documents I hold', short: ['Έγγραφα', 'Documents'], type: 'text', long: true, chars: 300, group: 'provenance'},
  {key: 'sold_price', el: 'Πουλήθηκε για (€)', en: 'Sold for (€)', group: 'sale', ...amount},
  {key: 'sold_on', el: 'Ημερομηνία πώλησης', en: 'Sale date', type: 'date', group: 'sale'},
  {key: 'sell_costs', el: 'Μεταφορικά και προμήθεια πώλησης (€)', en: 'Sale shipping and fees (€)', group: 'sale', ...amount},
];
export const isDate = v => { const t = /^\d{4}-\d\d-\d\d$/.test(v) ? new Date(v + 'T00:00:00Z') : NaN; return !Number.isNaN(+t) && t.toISOString().slice(0, 10) === v; };

const cents = x => Math.round((x ?? 0) * 100), sum = (rows, f) => rows.reduce((t, r) => t + cents(f(r)), 0) / 100;
export const stateOf = r => r.details?.status ?? 'owned';
export const paid = r => (cents(r.cost) + cents(r.details?.buy_costs)) / 100;
// Is this amount known? k: 'cost' or 'value'.
export const knows = (r, k) => r[k] > 0 || [k, 'both'].includes(r.details?.true_zero);
export const UNKNOWN = ['Άγνωστο', 'Unknown'];
// typed: which of the two amounts the person wrote. A zero that was written is a true zero, an empty field is an unknown amount.
export function withZeros(r, typed) {
  const {true_zero, ...rest} = r.details, zeros = ['cost', 'value'].filter(k => typed[k] && !r[k]);
  return {...r, details: zeros.length ? {...rest, true_zero: zeros.length === 2 ? 'both' : zeros[0]} : rest};
}
// Profit or loss. Null when it is not known: a wish, a sale without a price, or an unknown cost or estimate.
export function result(r) {
  const d = r.details ?? {}, state = stateOf(r);
  if (state === 'wish' || !knows(r, 'cost') || (state === 'sold' ? d.sold_price === undefined : !knows(r, 'value'))) return null;
  return (state === 'sold' ? cents(d.sold_price) - cents(d.sell_costs) - cents(paid(r)) : cents(r.value) - cents(paid(r))) / 100;
}
export function tagsOf(r) {
  const seen = new Map();
  for (const t of (r.details?.tags ?? '').split(',').map(x => x.trim())) if (t && !seen.has(t.toLocaleLowerCase('el'))) seen.set(t.toLocaleLowerCase('el'), t);
  return [...seen.values()];
}
const lacking = (rows, k) => rows.filter(r => !knows(r, k)).length;
// The collection is what the member owns now. Sold items count only in the sales result.
export function collection(rows) {
  const by = s => rows.filter(r => stateOf(r) === s), owned = by('owned'), sold = by('sold'), done = sold.filter(r => result(r) !== null), both = owned.filter(r => result(r) !== null), unpriced = sold.filter(r => r.details.sold_price === undefined).length;
  return {owned: owned.length, sold: sold.length, wish: by('wish').length, cost: sum(owned, paid), value: sum(owned, r => r.value), realized: sum(done, result), unpriced, uncosted: sold.length - done.length - unpriced,
    noCost: lacking(owned, 'cost'), noValue: lacking(owned, 'value'), gain: sum(both, result), counted: both.length}; // the gain counts only what has both amounts
}
export function byCategory(rows) {
  const groups = new Map();
  for (const r of rows) if (stateOf(r) === 'owned') groups.set(r.category, [...(groups.get(r.category) ?? []), r]);
  return [...groups].map(([category, list]) => ({category, count: list.length, cost: sum(list, paid), value: sum(list, r => r.value), noValue: lacking(list, 'value')})).sort((a, b) => b.value - a.value);
}
const positive = (...all) => all.every(x => Number.isFinite(x) && x > 0);
export const toEuro = (amount, rate) => positive(amount, rate) ? Math.round(amount / rate * 100) / 100 : NaN;
export const rateFor = (amount, euros) => positive(amount, euros) ? Number((amount / euros).toPrecision(8)) : NaN;
const oops = (el, en) => { throw Object.assign(new Error(el), {en}); };
// Rules between the fields of one record, for the form and the CSV import. A stored record is never refused by them.
export function check(r) {
  const d = r.details;
  if (d.sold_on && d.bought_on && d.sold_on < d.bought_on) oops('Η πώληση δεν γίνεται πριν από την αγορά. Έλεγξε τις ημερομηνίες.', 'The sale cannot be before the purchase. Check the dates.');
  if (['buy_currency', 'buy_amount', 'buy_rate'].some(k => d[k] !== undefined) && !(d.buy_currency && positive(d.buy_amount, d.buy_rate)))
    oops('Για αγορά σε άλλο νόμισμα γράψε το νόμισμα, το ποσό και την ισοτιμία ή τα ευρώ που πλήρωσες.', 'For a purchase in another currency give the currency, the amount and the rate or the euros you paid.');
  // The database keeps up to 4,000 characters of details and writes a space after each colon and comma.
  if (JSON.stringify(d).length + 2 * Object.keys(d).length > 4000) oops('Τα κείμενα είναι πολύ μεγάλα όλα μαζί. Γράψε λιγότερα στην προέλευση.', 'The texts are too long together. Write less in the provenance.');
  return r;
}
// Sells n pieces of a record: [what stays, what was sold]. The cost, the estimate, the purchase fees and the amount in another currency are shared by
// pieces, in whole cents, so nothing is lost. What stays keeps the id, and with it the photographs and the cloud history.
export function splitSale(r, n, id) {
  const q = r.details.quantity ?? 1;
  if (!Number.isInteger(n) || n < 1 || n >= q) oops('Το πλήθος που πουλήθηκε πρέπει να είναι από 1 έως την ποσότητα.', 'The number sold must be from 1 to the quantity.');
  const share = x => Math.round(cents(x) * n / q) / 100, left = x => (cents(x) - cents(share(x))) / 100;
  const {status, sold_price, sold_on, sell_costs, ...kept} = r.details, fees = f => Object.fromEntries(['buy_costs', 'buy_amount'].filter(k => r.details[k] !== undefined).map(k => [k, f(r.details[k])]));
  return [{...r, cost: left(r.cost), value: left(r.value), details: {...kept, quantity: q - n, ...fees(left)}},
    {...r, id, cost: share(r.cost), value: share(r.value), details: {...r.details, quantity: n, ...fees(share)}}];
}
// The day of an estimate. A new amount gets today, unless the person typed another date. An unchanged amount keeps what it had, also nothing.
export function dated(old, r, today) {
  const {valued_on, ...rest} = r.details, set = d => ({...r, details: {...rest, ...(d && {valued_on: d})}});
  if (!knows(r, 'value')) return set(); if (old ? old.value === r.value && knows(old, 'value') : stateOf(r) === 'sold') return r;
  return set(valued_on && valued_on !== old?.details.valued_on ? valued_on : today);
}
const retag = (r, list) => { const {tags, ...rest} = r.details, text = list.join(', '); return {...r, details: text ? {...rest, tags: text} : rest}; };
const asTags = text => tagsOf({details: {tags: text}}), low = t => t.toLocaleLowerCase('el');
export const withTags = (r, text) => retag(r, tagsOf({details: {tags: [...tagsOf(r), ...asTags(text)].join(',')}}));
export const withoutTags = (r, text) => { const drop = asTags(text).map(low); return retag(r, tagsOf(r).filter(t => !drop.includes(low(t)))); };
