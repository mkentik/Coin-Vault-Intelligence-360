// Reports: what is missing, purchases and sales for the accountant, the inventory.
import test from 'node:test';
import assert from 'node:assert/strict';
import {item} from '../public/assets/model.mjs';
import {today} from '../public/assets/history.mjs';
import {GAPS, gaps, events, years, ledger, totals, inventory} from '../public/assets/reports.mjs';
const make = (name, details = {}, o = {}) => item({name, category: 'Νομίσματα', cost: 100, value: 150, details, ...o}, o.id ?? name);
const lines = csv => csv.replace('\uFEFF', '').split('\r\n');

test('gaps: each kind lists only owned records, and a filled field is never missing', () => {
  const full = {bought_on: '2024-01-02', bought_from: 'x', documents: 'y', cert_number: 'z', valued_on: today()};
  const rows = [make('πλήρες', full), make('κενό', {}, {cost: 0, value: 0}), make('πουλημένο', {status: 'sold'}), make('επιθυμία', {status: 'wish'}), make('άλλο', {bought_on: '2024-01-02', bought_from: 'x', documents: 'y', valued_on: today()}, {category: 'Άλλα'})];
  const g = gaps(rows); assert.deepEqual(g.map(x => [x.key, x.rows.map(r => r.name)]), ['cost', 'value', 'bought_on', 'bought_from', 'documents', 'certificate'].map(k => [k, ['κενό']]), 'a category without a certificate field does not miss one');
  assert.deepEqual(gaps([make('πλήρες', full)]), []); for (const [k, v] of Object.entries(GAPS)) assert.equal(v.length, 2, k);
});
test('events: one purchase for each record that was bought and one sale for each sold one, oldest first', () => {
  const rows = [make('Β', {status: 'sold', bought_on: '2024-05-06', sold_on: '2025-01-02', sold_price: 200, sell_costs: 10, buy_costs: 5}), make('Α', {bought_on: '2023-01-01'}), make('χωρίς'), make('ευχή', {status: 'wish'}), make('χωρίς τιμή', {status: 'sold', bought_on: '2024-01-01', sold_on: '2025-03-03'})];
  assert.deepEqual(events(rows).map(e => [e.kind, e.date, e.row.name]), [['buy', '2023-01-01', 'Α'], ['buy', '2024-01-01', 'χωρίς τιμή'], ['buy', '2024-05-06', 'Β'], ['sell', '2025-01-02', 'Β'], ['sell', '2025-03-03', 'χωρίς τιμή'], ['buy', undefined, 'χωρίς']]);
  assert.deepEqual(years(rows), ['2025', '2024', '2023']);
  assert.deepEqual(totals(rows, ''), {buys: 4, uncosted: 0, paid: 405, sells: 2, received: 190, result: 85, unresolved: 0, unpriced: 1, undated: 1});
  assert.deepEqual(totals(rows, '2025'), {buys: 0, uncosted: 0, paid: 0, sells: 2, received: 190, result: 85, unresolved: 0, unpriced: 1, undated: 1}); assert.deepEqual(events(rows, '2024').length, 2);
});
test('the CSV opens in Greek and in English spreadsheets, keeps losses as numbers and disarms formulas', () => {
  const rows = [make('=1+1', {status: 'sold', bought_on: '2024-05-06', buy_currency: 'USD', buy_amount: 200, buy_rate: 1.09, sold_on: '2024-06-07', sold_price: 80, quantity: 2, documents: 'α;β "γ"'})];
  const el = lines(ledger(rows, '', 'el')), en = lines(ledger(rows, '', 'en'));
  assert.equal(el.length, 3); assert.equal(el[0].split(';').length, 15); assert.match(el[0], /Ημερομηνία/); assert.match(en[0], /"Date","/);
  assert.match(el[1], /^"Αγορά";"06\/05\/2024";"'=1\+1";"Νομίσματα";"2";"100,00";"0,00";"100,00";"";"";"USD";"200,00";"1,09";"";"α;β ""γ"""$/);
  assert.match(en[2], /^"Sale","2024-06-07","'=1\+1","[^"]+","2","80\.00","0\.00","80\.00","100\.00","-20\.00",/);
  assert.match(lines(ledger([make('x', {status: 'sold'})], '', 'el'))[2], /^"Πώληση";"";"x";"Νομίσματα";"1";"";"0,00";"";"100,00";"";/, 'an unknown price stays empty, not zero');
});
test('inventory: owned records by category, names in Greek order, exact totals', () => {
  const rows = [make('β', {buy_costs: 0.1}, {cost: 0.2}), make('Ά'), make('ρολόι', {}, {category: 'Ρολόγια', value: 900}), make('πουλημένο', {status: 'sold'})];
  assert.deepEqual(inventory(rows).groups.map(g => [g.category, g.rows.map(r => r.name), g.cost, g.value]), [['Ρολόγια', ['ρολόι'], 100, 900], ['Νομίσματα', ['Ά', 'β'], 100.3, 300]]);
  assert.deepEqual(inventory([make('Α 10'), make('Α 2')]).groups[0].rows.map(r => r.name), ['Α 2', 'Α 10']); assert.equal(totals([make('x', {}, {cost: 0})], '').uncosted, 1);
  assert.deepEqual([inventory(rows).count, inventory(rows).cost, inventory(rows).value], [3, 200.3, 1200]);
});
test('old estimates: the oldest first, counted from the day of the estimate; without a date the age is unknown', () => {
  const v = (name, valued_on, o) => make(name, {bought_on: '2020-01-01', bought_from: 'x', documents: 'y', cert_number: 'z', ...(valued_on ? {valued_on} : {}), ...o?.details}, o?.item);
  const rows = [v('όριο', '2026-02-28'), v('παλιό', '2026-02-27'), v('παλιότερο', '2020-05-05'), v('άγνωστο'), v('πουλημένο', '2020-01-01', {details: {status: 'sold'}}), v('μηδέν', '2020-01-01', {item: {value: 0}})];
  const of = months => Object.fromEntries(gaps(rows, '2027-02-28', months).map(g => [g.key, g.rows.map(r => r.name)]));
  assert.deepEqual(of(12), {value: ['μηδέν'], stale: ['παλιότερο', 'παλιό'], undated: ['άγνωστο']}); assert.deepEqual(of(24).stale, ['παλιότερο']);
  assert.deepEqual(gaps([v('α', '2026-08-30')], '2027-02-28', 6), [], 'six months before the end of February');
});
test('unknown amounts stay empty in the CSV and are counted, a true zero is a number', () => {
  const rows = [make('α', {status: 'sold', sold_on: '2025-01-01', sold_price: 80}, {cost: 0}), make('β', {true_zero: 'cost'}, {cost: 0}), make('γ', {}, {value: 0})], out = lines(ledger(rows, '', 'en'));
  assert.match(out.find(l => /^"Sale"/.test(l)), /"80\.00","0\.00","80\.00","","",/); assert.match(out.find(l => /^"Purchase",.*"α"/.test(l)), /"1","","0\.00","",/); assert.match(out.find(l => /"β"/.test(l)), /"1","0\.00","0\.00","0\.00",/);
  const t = totals(rows, ''); assert.deepEqual([t.uncosted, t.result, t.unresolved], [1, 0, 1]); const i = inventory(rows); assert.deepEqual([i.noCost, i.noValue], [0, 1]);
  assert.deepEqual(gaps(rows).filter(g => ['cost', 'value'].includes(g.key)).map(g => [g.key, g.rows.map(r => r.name)]), [['value', ['γ']]]);
});
