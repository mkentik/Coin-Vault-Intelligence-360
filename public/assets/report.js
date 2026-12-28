// The reports page. It only reads the collection of this device.
import {decode} from './model.mjs';
import {category} from './categories.mjs';
import {gaps, GAPS, years, totals, ledger, inventory} from './reports.mjs';
import {paid, knows, UNKNOWN} from './records.mjs';
import {described, fmt, signed, day} from './describe.mjs';
import {today} from './history.mjs';
import {paperPDF} from './pdf.mjs';
import {el, span} from './ui.mjs';
import {put, lang} from './i18n.mjs';
const KEY = 'coinvault-alpha-v1', $ = id => document.getElementById(id);
const fact = (name, value) => el('div', {}, span(name), span(value, 'strong'));
let rows = [];
function load() {
  try { rows = decode(localStorage.getItem(KEY) ?? '{"version":1,"items":[]}'); put($('report-status'), ''); }
  catch { rows = []; put($('report-status'), ['Η συλλογή αυτής της συσκευής δεν διαβάζεται. Δεν άλλαξε τίποτα.', 'The collection on this device cannot be read. Nothing was changed.']); }
}
const pick = r => el('a', {href: '/app/#edit=' + encodeURIComponent(r.id)}, span(r.name));
function missing() {
  const months = $('stale').value, list = gaps(rows, today(), Number(months)), old = $('gaps').querySelector('details[open]')?.dataset.key;
  const title = {stale: [`Εκτίμηση παλιότερη από ${months} μήνες`, `Estimate older than ${months} months`]};
  const line = (g, r) => el('li', {}, pick(r), ...(g.key === 'stale' ? [' · ', span([day(r.details.valued_on, 'el-GR'), day(r.details.valued_on, 'en-IE')])] : []));
  $('gaps').replaceChildren(...(list.length ? list.map(g => el('details', {open: g.key === old}, span((title[g.key] ?? GAPS[g.key]).map(x => `${x} (${g.rows.length})`), 'summary'), el('ul', {}, ...g.rows.map(r => line(g, r))))) : [span(rows.length ? ['Δεν λείπει κανένα από αυτά τα στοιχεία.', 'None of these details is missing.'] : ['Η συλλογή είναι άδεια.', 'The collection is empty.'], 'p')]));
  list.forEach((g, i) => { $('gaps').children[i].dataset.key = g.key; });
}
function money() {
  const box = $('year'), old = box.value, all = years(rows);
  box.replaceChildren(...[['', ['Όλα τα έτη', 'All years']], ...all.map(y => [y, y])].map(([v, t]) => { const o = span(t, 'option'); o.value = v; return o; }));
  if (all.includes(old)) box.value = old;
  const t = totals(rows, box.value);
  $('money').replaceChildren(fact([`Αγορές: ${t.buys}`, `Purchases: ${t.buys}`], fmt(t.paid)), fact([`Πωλήσεις, μετά τα έξοδα: ${t.sells}`, `Sales, after fees: ${t.sells}`], fmt(t.received)), fact(['Αποτέλεσμα πωλήσεων, πριν φόρους', 'Sales result, before tax'], t.sells > t.unpriced + t.unresolved ? signed(t.result) : '—'));
  put($('money-note'), [t.uncosted && [`Αγορές με άγνωστο κόστος: ${t.uncosted}. Δεν μετράνε στο ποσό.`, `Purchases with an unknown cost: ${t.uncosted}. They are not in the amount.`], t.unresolved && [`Πωλήσεις με άγνωστο κόστος αγοράς: ${t.unresolved}. Δεν μετράνε στο αποτέλεσμα.`, `Sales with an unknown purchase cost: ${t.unresolved}. They are not in the result.`], t.unpriced && [`Πωλήσεις χωρίς τιμή: ${t.unpriced}.`, `Sales without a price: ${t.unpriced}.`], t.undated && (box.value ? [`Κινήσεις χωρίς ημερομηνία: ${t.undated}. Δεν ανήκουν σε κανένα έτος.`, `Entries without a date: ${t.undated}. They belong to no year.`] : [`Κινήσεις χωρίς ημερομηνία: ${t.undated}.`, `Entries without a date: ${t.undated}.`])]
    .filter(Boolean).reduce((a, b) => [`${a[0]} ${b[0]}`.trim(), `${a[1]} ${b[1]}`.trim()], ['', '']));
  $('ledger').disabled = !(t.buys + t.sells);
}
// Which lines of a record are printed. The cost columns and the purchase lines follow the choices of the person.
const PRIVATE = {purchase: 'with-origin', provenance: 'with-origin', currency: 'with-cost'};
function paper() {
  const on = id => $(id).checked, cost = on('with-cost'), t = inventory(rows), name = $('holder').value.trim(), now = today();
  const lack = [cost && t.noCost && [`Με άγνωστο κόστος: ${t.noCost}.`, `With an unknown cost: ${t.noCost}.`], t.noValue && [`Χωρίς εκτίμηση: ${t.noValue}. Δεν μετράνε στην αξία.`, `Without an estimate: ${t.noValue}. They are not in the value.`]].filter(Boolean).reduce((a, b) => a ? [`${a[0]} ${b[0]}`, `${a[1]} ${b[1]}`] : b, null);
  const heads = [['Αντικείμενο', 'Item'], ['Ποσότητα', 'Quantity'], ...(cost ? [['Κόστος με έξοδα', 'Cost with fees']] : []), ['Εκτίμηση', 'Estimate']];
  const line = r => el('tr', {}, el('td', {}, span(r.name, 'strong'), ...described(r).filter(d => !['quantity', 'tags', 'spot', 'premium'].includes(d.key) && (d.key === 'buy_costs' ? cost : !PRIVATE[d.group] || on(PRIVATE[d.group])))
    .map(d => el('div', {}, span(d.label), span(d.value))), on('with-notes') && r.notes ? el('div', {}, span(['Σημειώσεις: ', 'Notes: ']), span(r.notes)) : null), span(String(r.details.quantity ?? 1), 'td'), cost ? span(known(r, 'cost', paid(r)), 'td') : null, span(known(r, 'value', r.value), 'td'));
  $('paper').replaceChildren(span(['Κατάλογος συλλογής', 'Collection inventory'], 'h2'),
    el('p', {}, span(['Ημερομηνία: ', 'Date: ']), span([day(now, 'el-GR'), day(now, 'en-IE')]), ...(name ? [span([' · Κάτοχος: ', ' · Owner: ']), span(name)] : [])),
    el('p', {}, span([`Καταχωρίσεις: ${t.count}`, `Records: ${t.count}`]), ...(cost ? [span([' · Κόστος με έξοδα: ', ' · Cost with fees: ']), span(fmt(t.cost))] : []), span([' · Εκτίμηση: ', ' · Estimate: ']), span(fmt(t.value))),
    ...(lack ? [span(lack, 'p')] : []),
    span(['Οι εκτιμήσεις και τα στοιχεία είναι δηλώσεις του κατόχου. Ο κατάλογος δεν είναι εκτίμηση ειδικού, πιστοποίηση γνησιότητας ή απόδειξη κυριότητας.', 'The estimates and the details are statements of the owner. This inventory is not an expert valuation, a certificate of authenticity or proof of ownership.'], 'p'),
    ...t.groups.map(g => { const c = category(g.category); return el('section', {}, span([c.el, c.en], 'h3'), el('div', {className: 'scroll'}, el('table', {}, el('thead', {}, el('tr', {}, ...heads.map(h => span(h, 'th')))), el('tbody', {}, ...g.rows.map(line)),
      el('tfoot', {}, el('tr', {}, span(['Σύνολο κατηγορίας', 'Category total'], 'th'), span('', 'th'), ...(cost ? [span(fmt(g.cost), 'th')] : []), span(fmt(g.value), 'th')))))); }));
  $('print').disabled = $('pdf').disabled = !t.count;
}
const known = (r, k, x) => knows(r, k) ? fmt(x) : UNKNOWN;
const draw = () => { missing(); money(); paper(); };
$('year').addEventListener('input', money); $('stale').addEventListener('input', missing);
for (const id of ['with-cost', 'with-origin', 'with-notes', 'holder']) $(id).addEventListener('input', paper);
// On an iPad, an application opened from the home screen cannot print. There a file goes through the share window, which can save and print it.
const home = navigator.standalone === true;
$('print').hidden = home;
$('print').addEventListener('click', () => window.print());
async function save(data, name, type) {
  const file = new File([data], name, {type});
  if (home && navigator.canShare?.({files: [file]})) {
    try { await navigator.share({files: [file]}); return; } catch (e) { if (e.name === 'AbortError') return; } // closed by the person
  }
  const url = URL.createObjectURL(file); el('a', {href: url, download: name}).click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('pdf').addEventListener('click', () => {
  put($('report-status'), '');
  try { save(paperPDF($('paper')), `collectvista-inventory-${today()}.pdf`, 'application/pdf'); }
  catch { put($('report-status'), ['Το PDF δεν δημιουργήθηκε. Δοκίμασε την εκτύπωση από το Safari.', 'The PDF could not be made. Try printing from Safari.']); }
});
$('ledger').addEventListener('click', () => {
  save(ledger(rows, $('year').value, lang()), `collectvista-purchases-sales${$('year').value ? '-' + $('year').value : ''}.csv`, 'text/csv;charset=utf-8');
});
addEventListener('storage', e => { if (e.key === KEY || e.key === null) { load(); draw(); } });
addEventListener('cv:lang', draw); // amounts follow the language
load(); draw();
