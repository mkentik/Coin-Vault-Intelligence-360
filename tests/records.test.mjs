// Purchase, sale, wish list and tags: extra fields that every category shares.
import test from 'node:test';
import assert from 'node:assert/strict';
import {item, encode, decode} from '../public/assets/model.mjs';
import {diff, merge, toRow, fromRow} from '../public/assets/sync.mjs';
import {CATEGORIES, fieldsFor} from '../public/assets/categories.mjs';
import {COMMON, stateOf, tagsOf, paid, result, collection, byCategory, splitSale, withTags, withoutTags, toEuro, rateFor, check, dated, knows, withZeros} from '../public/assets/records.mjs';
const make = (details = {}, o = {}) => item({name: 'x', category: 'Νομίσματα', cost: 100, value: 150, details, ...o}, o.id ?? 'a');
const sold = (d = {}, o) => make({status: 'sold', sold_price: 200, ...d}, o);

test('the shared fields are allowed in every category and never clash with its own', () => {
  for (const c of CATEGORIES) {
    assert.deepEqual(fieldsFor(c.value).filter(f => COMMON.some(x => x.key === f.key)), []);
    assert.equal(make({status: 'wish', tags: 'δώρο'}, {category: c.value}).details.status, 'wish');
  }
});
test('dates, amounts and quantities are checked', () => {
  const d = make({quantity: '3', bought_on: '2024-02-29', bought_from: ' Δημοπρασία ', buy_costs: '4.555', tags: 'α, β'}).details;
  assert.deepEqual(d, {quantity: 3, bought_on: '2024-02-29', bought_from: 'Δημοπρασία', buy_costs: 4.56, tags: 'α, β'});
  for (const bad of [{quantity: 0}, {quantity: 1.5}, {quantity: '1e3'}, {bought_on: '2023-02-29'}, {bought_on: '29/2/2024'}, {bought_on: 5}, {sold_on: '2024-13-01'}, {buy_costs: -1}, {sold_price: 'x'}, {sell_costs: 1e9}, {status: 'lost'}, {status: 'owned'}, {unknown: 1}])
    assert.throws(() => make(bad), undefined, JSON.stringify(bad));
  assert.deepEqual(make({quantity: '', bought_on: '', sold_price: ''}).details, {});
});
test('an item from before these fields stays exactly as it was', () => {
  const old = '{"version":1,"items":[{"id":"1","name":"Παλιό","category":"Νομίσματα","cost":1,"value":2,"notes":"","details":{"year":1990}}]}';
  assert.deepEqual(JSON.parse(encode(decode(old))), JSON.parse(old)); assert.equal(stateOf(decode(old)[0]), 'owned');
});
test('the result counts every cost; an unknown sale price is unknown, not zero', () => {
  assert.equal(paid(make({buy_costs: 10})), 110); assert.equal(result(make({buy_costs: 10})), 40);
  assert.equal(result(sold({buy_costs: 10, sell_costs: 20.1})), 69.9); assert.equal(result(sold({sold_price: 0})), -100);
  assert.equal(result(make({status: 'sold'})), null); assert.equal(result(make({status: 'wish'})), null);
  assert.equal(result(make({buy_costs: 0.1}, {cost: 0.2, value: 0.3})), 0);
});
test('totals: sold items and wishes are not part of the collection', () => {
  const rows = [make({buy_costs: 5}), sold({}, {id: 'b'}), make({status: 'sold'}, {id: 'c'}), make({status: 'wish'}, {id: 'd'})];
  assert.deepEqual(collection(rows), {owned: 1, sold: 2, wish: 1, cost: 105, value: 150, realized: 100, unpriced: 1, uncosted: 0, noCost: 0, noValue: 0, gain: 45, counted: 1});
  assert.deepEqual(collection([]), {owned: 0, sold: 0, wish: 0, cost: 0, value: 0, realized: 0, unpriced: 0, uncosted: 0, noCost: 0, noValue: 0, gain: 0, counted: 0});
});
test('value by category: largest first, only what is in the collection', () => {
  const rows = [make(), make({}, {id: 'b', category: 'Ρολόγια', value: 900}), make({}, {id: 'c'}), sold({}, {id: 'd', category: 'Μπάρες'})];
  assert.deepEqual(byCategory(rows), [{category: 'Ρολόγια', count: 1, cost: 100, value: 900, noValue: 0}, {category: 'Νομίσματα', count: 2, cost: 200, value: 300, noValue: 0}]);
});
test('tags: separated by commas, without repeats or empty ones', () => assert.deepEqual(tagsOf(make({tags: ' δώρο, ,Δώρο, ασήμι'})), ['δώρο', 'ασήμι']));
test('the shared fields travel through sync and backup unchanged', () => {
  const r = sold({quantity: 2, sold_on: '2026-01-02', tags: 'α'}); assert.deepEqual(decode(encode([r])), [r]); assert.deepEqual(fromRow(toRow(r)), r);
  const base = {a: {...toRow(make()), version: 1, deleted: false}}; assert.equal(diff([r], base).length, 1);
  const m = merge({sent: [], current: [], base: {}, items: [{...toRow(r), version: 2, deleted: false}], conflicts: []}); assert.deepEqual(m.items, [r]);
});
test('selling a part leaves the rest in the collection and shares every cent', () => {
  const r = make({status: 'sold', sold_price: 90, sell_costs: 2, sold_on: '2026-01-02', quantity: 3, bought_on: '2024-05-06', buy_costs: 10, tags: 'δώρο'}), [rest, part] = splitSale(r, 1, 'b');
  assert.deepEqual([rest.id, rest.cost, rest.value, rest.details], ['a', 66.67, 100, {quantity: 2, bought_on: '2024-05-06', buy_costs: 6.67, tags: 'δώρο'}]);
  assert.deepEqual([part.id, part.cost, part.value, part.details.quantity, part.details.buy_costs, part.details.sold_price, part.details.sell_costs], ['b', 33.33, 50, 1, 3.33, 90, 2]);
  assert.equal(result(part), 51.34); assert.equal(r.cost, 100, 'the original is not changed');
  for (const x of [rest, part]) assert.deepEqual(item(x, x.id), x); // both are valid records
  for (let q = 2; q < 9; q++) for (let n = 1; n < q; n++) { const [x, y] = splitSale(make({status: 'sold', sold_price: 1, quantity: q, buy_costs: 7.77}, {cost: 100.01, value: 0.05}), n, 'b');
    assert.deepEqual([x.cost + y.cost, x.value + y.value, x.details.buy_costs + y.details.buy_costs].map(v => Math.round(v * 100)), [10001, 5, 777]); assert.equal(x.details.quantity + y.details.quantity, q); }
  for (const n of [0, 3, 4, 1.5, NaN]) assert.throws(() => splitSale(r, n, 'b'), e => !!e.en);
});
test('tags are added once and removed without regard to capitals', () => {
  const r = make({tags: 'Χρυσός, δώρο'});
  assert.equal(withTags(r, 'χρυσός, νέο').details.tags, 'Χρυσός, δώρο, νέο'); assert.equal(withoutTags(r, 'ΔΏΡΟ').details.tags, 'Χρυσός');
  assert.deepEqual(withoutTags(r, 'δώρο,χρυσός').details, {}); assert.equal(withTags(make(), 'α').details.tags, 'α'); assert.equal(r.details.tags, 'Χρυσός, δώρο');
});
test('a purchase in another currency: the euros come from the rate, or the rate from the euros', () => {
  assert.equal(toEuro(200, 1.09), 183.49); assert.equal(toEuro(15000, 162.5), 92.31); assert.equal(rateFor(200, 183.49), 1.0899777); assert.equal(toEuro(200, rateFor(200, 183.49)), 183.49);
  for (const bad of [[0, 1], [1, 0], [NaN, 1], [1, undefined], [-1, 1]]) { assert.ok(Number.isNaN(toEuro(...bad))); assert.ok(Number.isNaN(rateFor(...bad))); }
  const r = make({buy_currency: 'USD', buy_amount: '200', buy_rate: '1.09'}); assert.deepEqual(r.details, {buy_currency: 'USD', buy_amount: 200, buy_rate: 1.09}); assert.equal(check(r), r);
  for (const bad of [{buy_currency: 'EUR'}, {buy_currency: 'XXX'}, {buy_rate: 0}, {buy_amount: -1}]) assert.throws(() => make(bad));
  for (const part of [{buy_currency: 'USD'}, {buy_amount: 5}, {buy_rate: 2}, {buy_currency: 'USD', buy_amount: 5}, {buy_currency: 'USD', buy_amount: 0, buy_rate: 2}]) assert.throws(() => check(make(part)), e => /νόμισμα/.test(e.message) && /currency/.test(e.en));
});
test('a sale cannot be before the purchase; an item too large for the cloud is refused before it is saved', () => {
  assert.throws(() => check(sold({bought_on: '2024-05-06', sold_on: '2024-05-05'})), e => !!e.en); assert.ok(check(sold({bought_on: '2024-05-06', sold_on: '2024-05-06'})));
  const heavy = {prev_owners: '"'.repeat(500), documents: '"'.repeat(300), auction: '"'.repeat(120), lot: '"'.repeat(120), bought_from: '"'.repeat(120), tags: '"'.repeat(120)};
  for (const c of CATEGORIES) { // plain text in every field always fits in the 4,000 characters of the database
    const all = Object.fromEntries([...fieldsFor(c.value), ...COMMON].map(f => [f.key, f.type === 'select' ? f.options[0][0] : f.type === 'date' ? '2024-01-01' : f.type === 'text' ? 'α'.repeat(f.chars ?? 120) : f.integer ? f.max : f.min || 1]));
    assert.ok(check(make(all, {category: c.value})), c.value);
  }
  const cards = Object.fromEntries(fieldsFor('Κάρτες TCG').filter(f => f.type === 'text').map(f => [f.key, '"'.repeat(120)]));
  assert.throws(() => check(make({...heavy, ...cards}, {category: 'Κάρτες TCG'})), e => /μεγάλα/.test(e.message) && !!e.en);
});
test('provenance: longer texts, a lot and a date, kept through sync and backup', () => {
  const d = {prev_owners: 'Συλλογή Α\nΙδιωτική συλλογή', auction: 'Οίκος, πώληση 12', lot: '345Α', auction_on: '1998-11-20', documents: 'Τιμολόγιο'}, r = make(d);
  assert.deepEqual(r.details, d); assert.deepEqual(decode(encode([r])), [r]); assert.deepEqual(fromRow(toRow(r)), r);
  assert.ok(make({prev_owners: 'x'.repeat(500)})); assert.throws(() => make({prev_owners: 'x'.repeat(501)})); assert.throws(() => make({lot: 'x'.repeat(121)})); assert.throws(() => make({auction_on: '20/11/1998'}));
});
test('selling a part shares the amount in the other currency too', () => {
  const [a, b] = splitSale(make({status: 'sold', sold_price: 1, quantity: 3, buy_currency: 'USD', buy_amount: 100, buy_rate: 1, auction: 'x'}), 1, 'b');
  assert.deepEqual([a.details.buy_amount, b.details.buy_amount, a.details.buy_currency, b.details.buy_rate, a.details.auction], [66.67, 33.33, 'USD', 1, 'x']); assert.equal('buy_costs' in a.details, false);
});
test('the day of an estimate follows a new amount, never an unchanged one, and a typed date wins', () => {
  const r = (value, valued_on, status) => ({value, details: {...(valued_on && {valued_on}), ...(status && {status})}}), on = (old, now) => dated(old, now, '2026-12-27').details.valued_on;
  assert.equal(on(undefined, r(10)), '2026-12-27'); assert.equal(on(undefined, r(10, '2025-01-01')), '2025-01-01'); assert.equal(on(undefined, r(0)), undefined); assert.equal(on(undefined, r(5, undefined, 'sold')), undefined);
  assert.equal(on(r(10, '2025-01-01'), r(11, '2025-01-01')), '2026-12-27'); assert.equal(on(r(10, '2025-01-01'), r(11, '2026-06-06')), '2026-06-06'); assert.equal(on(r(10, '2025-01-01'), r(10, '2025-01-01')), '2025-01-01');
  assert.equal(on(r(10), r(10)), undefined, 'the age of an older record is not invented'); assert.equal(on(r(10, '2025-01-01'), r(0, '2025-01-01')), undefined); assert.equal(on(r(10, '2025-01-01', 'sold'), r(10, '2025-01-01', 'sold')), '2025-01-01');
});
test('an unknown amount is not zero: no profit, no loss, and the totals say how many are missing', () => {
  const r = (cost, value, details = {}) => item({name: 'x', category: 'Νομίσματα', cost, value, details}, 'x');
  for (const x of [r(400, 0), r(0, 500), r(0, 0), r(0, 0, {status: 'sold', sold_price: 90})]) assert.equal(result(x), null);
  assert.equal(result(r(0, 500, {true_zero: 'cost'})), 500, 'a gift'); assert.equal(result(r(400, 0, {true_zero: 'value'})), -400); assert.equal(result(r(0, 0, {true_zero: 'both'})), 0); assert.equal(result(r(0, 0, {true_zero: 'cost', status: 'sold', sold_price: 90})), 90);
  assert.ok(!knows(r(0, 5), 'cost') && knows(r(0, 5), 'value') && knows(r(0, 5, {true_zero: 'cost'}), 'cost') && !knows(r(0, 0, {true_zero: 'cost'}), 'value'));
  const t = collection([r(400, 0), r(0, 500, {buy_costs: 5}), r(100, 150), r(0, 70, {true_zero: 'cost'}), r(0, 0, {status: 'sold', sold_price: 90}), r(10, 0, {status: 'sold'})]);
  assert.deepEqual([t.cost, t.value, t.noCost, t.noValue, t.gain, t.counted, t.unpriced, t.uncosted, t.realized], [505, 720, 1, 1, 120, 2, 1, 1, 0]);
  assert.equal(byCategory([r(400, 0), r(1, 2)])[0].noValue, 1); const [left, gone] = splitSale(r(0, 9, {true_zero: 'cost', quantity: 3, status: 'sold', sold_price: 5}), 1, 'y'); assert.deepEqual([left, gone].map(x => knows(x, 'cost')), [true, true]);
});
test('a zero counts only when it was typed; an amount or an empty field ends it', () => {
  const z = (cost, value, typed, old) => withZeros({cost, value, details: {...(old && {true_zero: old}), metal: 'gold'}}, typed).details;
  assert.deepEqual(z(0, 0, {cost: true, value: false}), {metal: 'gold', true_zero: 'cost'}); assert.equal(z(0, 0, {cost: true, value: true}).true_zero, 'both'); assert.equal(z(0, 0, {cost: false, value: true}, 'both').true_zero, 'value');
  assert.deepEqual(z(5, 0, {cost: true, value: false}, 'cost'), {metal: 'gold'});
  assert.equal(dated(undefined, {value: 0, details: {true_zero: 'value'}}, '2026-12-28').details.valued_on, '2026-12-28');
});
