// Purchase, sale, wish list and tags: extra fields that every category shares.
import test from 'node:test';
import assert from 'node:assert/strict';
import {item, encode, decode} from '../public/assets/model.mjs';
import {diff, merge, toRow, fromRow} from '../public/assets/sync.mjs';
import {CATEGORIES, fieldsFor} from '../public/assets/categories.mjs';
import {COMMON, stateOf, tagsOf, paid, result, collection, byCategory, splitSale, withTags, withoutTags} from '../public/assets/records.mjs';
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
  assert.deepEqual(collection(rows), {owned: 1, sold: 2, wish: 1, cost: 105, value: 150, realized: 100, unpriced: 1});
  assert.deepEqual(collection([]), {owned: 0, sold: 0, wish: 0, cost: 0, value: 0, realized: 0, unpriced: 0});
});
test('value by category: largest first, only what is in the collection', () => {
  const rows = [make(), make({}, {id: 'b', category: 'Ρολόγια', value: 900}), make({}, {id: 'c'}), sold({}, {id: 'd', category: 'Μπάρες'})];
  assert.deepEqual(byCategory(rows), [{category: 'Ρολόγια', count: 1, cost: 100, value: 900}, {category: 'Νομίσματα', count: 2, cost: 200, value: 300}]);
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
