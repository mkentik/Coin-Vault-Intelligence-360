// Purchase, sale, wish list and tags. These fields are the same for every category and live in the details of an item,
// so they travel through sync and backups like the rest. Other pages use only the fields of the category: a listing or
// an AI request never receives what the member paid or where they bought.
const amount = {type: 'money', min: 0, max: 100000000, step: '0.01'};
export const COMMON = [
  {key: 'status', el: 'Λίστα', en: 'List', type: 'select', group: 'list', empty: ['Στη συλλογή μου', 'In my collection'], options: [['wish', 'Επιθυμία, δεν το έχω ακόμα', 'Wish, I do not have it yet'], ['sold', 'Πουλήθηκε', 'Sold']]},
  {key: 'quantity', el: 'Ποσότητα', en: 'Quantity', type: 'number', integer: true, group: 'purchase', min: 1, max: 100000, step: '1'},
  {key: 'bought_on', el: 'Ημερομηνία αγοράς', en: 'Purchase date', type: 'date', group: 'purchase'},
  {key: 'bought_from', el: 'Από πού αγοράστηκε', en: 'Bought from', type: 'text', group: 'purchase'},
  {key: 'buy_costs', el: 'Μεταφορικά και προμήθεια αγοράς (€)', en: 'Purchase shipping and fees (€)', group: 'purchase', ...amount},
  {key: 'tags', el: 'Ετικέτες, με κόμμα ανάμεσα', en: 'Tags, separated by commas', short: ['Ετικέτες', 'Tags'], type: 'text', group: 'purchase'},
  {key: 'sold_price', el: 'Πουλήθηκε για (€)', en: 'Sold for (€)', group: 'sale', ...amount},
  {key: 'sold_on', el: 'Ημερομηνία πώλησης', en: 'Sale date', type: 'date', group: 'sale'},
  {key: 'sell_costs', el: 'Μεταφορικά και προμήθεια πώλησης (€)', en: 'Sale shipping and fees (€)', group: 'sale', ...amount},
];
export const isDate = v => { const t = /^\d{4}-\d\d-\d\d$/.test(v) ? new Date(v + 'T00:00:00Z') : NaN; return !Number.isNaN(+t) && t.toISOString().slice(0, 10) === v; };

const cents = x => Math.round((x ?? 0) * 100), sum = (rows, f) => rows.reduce((t, r) => t + cents(f(r)), 0) / 100;
export const stateOf = r => r.details?.status ?? 'owned';
export const paid = r => (cents(r.cost) + cents(r.details?.buy_costs)) / 100;
// Profit or loss. Null when it is not known: a wish, or a sale without a price.
export function result(r) {
  const d = r.details ?? {}, state = stateOf(r);
  if (state === 'wish' || (state === 'sold' && d.sold_price === undefined)) return null;
  return (state === 'sold' ? cents(d.sold_price) - cents(d.sell_costs) - cents(paid(r)) : cents(r.value) - cents(paid(r))) / 100;
}
export function tagsOf(r) {
  const seen = new Map();
  for (const t of (r.details?.tags ?? '').split(',').map(x => x.trim())) if (t && !seen.has(t.toLocaleLowerCase('el'))) seen.set(t.toLocaleLowerCase('el'), t);
  return [...seen.values()];
}
// The collection is what the member owns now. Sold items count only in the sales result.
export function collection(rows) {
  const by = s => rows.filter(r => stateOf(r) === s), owned = by('owned'), sold = by('sold'), priced = sold.filter(r => result(r) !== null);
  return {owned: owned.length, sold: sold.length, wish: by('wish').length, cost: sum(owned, paid), value: sum(owned, r => r.value), realized: sum(priced, result), unpriced: sold.length - priced.length};
}
export function byCategory(rows) {
  const groups = new Map();
  for (const r of rows) if (stateOf(r) === 'owned') groups.set(r.category, [...(groups.get(r.category) ?? []), r]);
  return [...groups].map(([category, list]) => ({category, count: list.length, cost: sum(list, paid), value: sum(list, r => r.value)})).sort((a, b) => b.value - a.value);
}
const oops = (el, en) => { throw Object.assign(new Error(el), {en}); };
// Sells n pieces of a record: [what stays, what was sold]. The cost, the estimate and the purchase fees are shared by
// pieces, in whole cents, so nothing is lost. What stays keeps the id, and with it the photographs and the cloud history.
export function splitSale(r, n, id) {
  const q = r.details.quantity ?? 1;
  if (!Number.isInteger(n) || n < 1 || n >= q) oops('Το πλήθος που πουλήθηκε πρέπει να είναι από 1 έως την ποσότητα.', 'The number sold must be from 1 to the quantity.');
  const share = x => Math.round(cents(x) * n / q) / 100, left = x => (cents(x) - cents(share(x))) / 100;
  const {status, sold_price, sold_on, sell_costs, ...kept} = r.details, fees = f => r.details.buy_costs === undefined ? {} : {buy_costs: f(r.details.buy_costs)};
  return [{...r, cost: left(r.cost), value: left(r.value), details: {...kept, quantity: q - n, ...fees(left)}},
    {...r, id, cost: share(r.cost), value: share(r.value), details: {...r.details, quantity: n, ...fees(share)}}];
}
const retag = (r, list) => { const {tags, ...rest} = r.details, text = list.join(', '); return {...r, details: text ? {...rest, tags: text} : rest}; };
const asTags = text => tagsOf({details: {tags: text}}), low = t => t.toLocaleLowerCase('el');
export const withTags = (r, text) => retag(r, tagsOf({details: {tags: [...tagsOf(r), ...asTags(text)].join(',')}}));
export const withoutTags = (r, text) => { const drop = asTags(text).map(low); return retag(r, tagsOf(r).filter(t => !drop.includes(low(t)))); };
