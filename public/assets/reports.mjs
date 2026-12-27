// Reports from the records of this device. Nothing is sent anywhere.
import {fieldsFor, category} from './categories.mjs';
import {stateOf, paid, result, collection, byCategory} from './records.mjs';
import {cell} from './import-csv.mjs';

// What is missing from a record that the member owns. Zero counts as missing: the model cannot tell "free" from "unknown".
export const GAPS = {
  cost: ['Χωρίς κόστος αγοράς', 'Without a purchase cost'], value: ['Χωρίς εκτίμηση', 'Without an estimate'],
  bought_on: ['Χωρίς ημερομηνία αγοράς', 'Without a purchase date'], bought_from: ['Χωρίς πηγή αγοράς', 'Without a source of purchase'],
  documents: ['Χωρίς αποδείξεις ή έγγραφα', 'Without receipts or documents'], certificate: ['Χωρίς πιστοποιητικό', 'Without a certificate'],
};
const CERTIFICATES = ['cert_number', 'certification'];
function lacks(r, key) {
  if (key === 'cost' || key === 'value') return !r[key];
  if (key !== 'certificate') return r.details[key] === undefined;
  const fields = fieldsFor(r.category).filter(f => CERTIFICATES.includes(f.key));
  return fields.length > 0 && fields.every(f => r.details[f.key] === undefined);
}
export const gaps = rows => Object.keys(GAPS).map(key => ({key, rows: rows.filter(r => stateOf(r) === 'owned' && lacks(r, key))})).filter(g => g.rows.length);

// Purchases and sales. An event without a date comes last and belongs to no year.
export function events(rows, year = '') {
  const all = rows.filter(r => stateOf(r) !== 'wish').flatMap(row => [{kind: 'buy', date: row.details.bought_on, row}, ...(stateOf(row) === 'sold' ? [{kind: 'sell', date: row.details.sold_on, row}] : [])]);
  return all.filter(e => !year || e.date?.startsWith(year)).sort((a, b) => (a.date ?? '9999') < (b.date ?? '9999') ? -1 : (a.date ?? '9999') > (b.date ?? '9999') ? 1 : 0);
}
export const years = rows => [...new Set(events(rows).filter(e => e.date).map(e => e.date.slice(0, 4)))].sort().reverse();
const cents = x => Math.round((x ?? 0) * 100), sum = (list, f) => list.reduce((t, x) => t + cents(f(x)), 0) / 100;
const received = r => r.details.sold_price === undefined ? null : (cents(r.details.sold_price) - cents(r.details.sell_costs)) / 100;
export function totals(rows, year) {
  const list = events(rows, year), of = kind => list.filter(e => e.kind === kind).map(e => e.row), buys = of('buy'), sells = of('sell'), priced = sells.filter(r => received(r) !== null);
  return {buys: buys.length, free: buys.filter(r => !r.cost).length, paid: sum(buys, paid), sells: sells.length, received: sum(priced, received), result: sum(priced, result), unpriced: sells.length - priced.length, undated: events(rows).filter(e => !e.date).length};
}
const HEADS = [['Κίνηση', 'Type'], ['Ημερομηνία', 'Date'], ['Αντικείμενο', 'Item'], ['Κατηγορία', 'Category'], ['Ποσότητα', 'Quantity'], ['Ποσό (€)', 'Amount (EUR)'], ['Έξοδα (€)', 'Fees (EUR)'], ['Σύνολο (€)', 'Total (EUR)'],
  ['Κόστος αγοράς με έξοδα (€)', 'Purchase cost with fees (EUR)'], ['Αποτέλεσμα πριν φόρους (€)', 'Result before tax (EUR)'], ['Αρχικό νόμισμα', 'Original currency'], ['Αρχικό ποσό', 'Original amount'], ['Μονάδες για 1 €', 'Units for 1 EUR'], ['Από πού αγοράστηκε', 'Bought from'], ['Έγγραφα', 'Documents']];
// A Greek spreadsheet expects semicolons and decimal commas, an English one commas and points.
export function ledger(rows, year, lang) {
  const greek = lang === 'el', i = greek ? 0 : 1, raw = v => v === null || v === undefined ? '""' : `"${greek ? String(v).replace('.', ',') : v}"`, euro = v => raw(v === null || v === undefined ? v : v.toFixed(2));
  const date = d => d && greek ? d.split('-').reverse().join('/') : d;
  const body = events(rows, year).map(({kind, date: on, row}) => {
    const d = row.details, buy = kind === 'buy', c = category(row.category);
    return [cell((buy ? ['Αγορά', 'Purchase'] : ['Πώληση', 'Sale'])[i]), cell(date(on)), cell(row.name), cell(greek ? c.el : c.en), raw(d.quantity ?? 1),
      euro(buy ? row.cost : d.sold_price), euro((buy ? d.buy_costs : d.sell_costs) ?? 0), euro(buy ? paid(row) : received(row)), euro(buy ? null : paid(row)), euro(buy ? null : result(row)),
      cell(buy ? d.buy_currency : ''), euro(buy ? d.buy_amount : null), raw(buy ? d.buy_rate : null), cell(d.bought_from), cell(d.documents)];
  });
  return '\uFEFF' + [HEADS.map(h => cell(h[i])), ...body].map(r => r.join(greek ? ';' : ',')).join('\r\n');
}
export function inventory(rows) {
  const t = collection(rows);
  return {count: t.owned, cost: t.cost, value: t.value, groups: byCategory(rows).map(g => ({...g, rows: rows.filter(r => stateOf(r) === 'owned' && r.category === g.category).sort((a, b) => a.name.localeCompare(b.name, 'el', {numeric: true}))}))};
}
