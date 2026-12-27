// Auction and grading calculators. Every percentage is typed by the member; none is assumed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {auction, highestBid, grading} from '../public/assets/calculators.mjs';
const A = {hammer: 1000, premium: 20, platform: 3, vatHammer: 0, vatFees: 24, shipping: 30, duty: 0, rate: null};

test('auction: fees, tax on the fees, delivery and import charges add up to the cent', () => {
  assert.deepEqual(auction(A), {hammer: 1000, premium: 200, platform: 30, vat: 55.2, shipping: 30, duty: 0, total: 1315.2, euro: null});
  assert.equal(auction({...A, vatHammer: 24}).total, 1555.2); assert.equal(auction({...A, duty: 5}).duty, 63); assert.equal(auction({...A, duty: 5}).total, 1378.2);
  assert.equal(auction({...A, rate: 0.8}).euro, 1644); assert.equal(auction({hammer: 33.33, premium: 22.5}).total, 40.83); assert.equal(auction({hammer: 10}).total, 10);
});
test('highest bid: the largest hammer price whose total stays within the limit', () => {
  for (const max of [1315.2, 500, 77.77, 31, 1e6]) { const bid = highestBid(A, max); assert.ok(auction({...A, hammer: bid}).total <= max, `${max}`); assert.ok(auction({...A, hammer: Math.round(bid * 100 + 1) / 100}).total > max, `${max} is the largest`); }
  assert.equal(highestBid(A, 1315.2), 1000); assert.equal(highestBid(A, 30), null, 'the delivery alone uses the money'); assert.equal(highestBid(A, 10), null);
});
test('grading: each scenario is compared with selling the item as it is', () => {
  const g = grading({now: 100, costs: 60, fee: 10, cases: [{price: 300, chance: 25}, {price: 150, chance: 50}, {price: 90, chance: 25}]});
  assert.deepEqual(g.cases, [120, -15, -69]); assert.equal(g.chances, 100); assert.equal(g.expected, 5.25); assert.equal(g.even, 166.67);
  assert.ok(166.67 * .9 - 60 >= 90 && 166.66 * .9 - 60 < 90, 'the smallest price that covers the cost');
});
test('grading: without chances that add up to 100 there is no average', () => {
  const g = grading({now: 100, costs: 60, fee: 0, cases: [{price: 300, chance: 50}, {price: null, chance: null}, {price: 100, chance: 20}]});
  assert.deepEqual(g.cases, [140, null, -60]); assert.equal(g.chances, 70); assert.equal(g.expected, null);
  assert.equal(grading({now: 1, costs: 1, fee: 0, cases: [{price: 5, chance: null}]}).chances, null);
  assert.equal(grading({now: 1, costs: 1, fee: 0, cases: [{price: 5, chance: 100}, {price: null, chance: 0}]}).expected, 3);
  assert.equal(grading({now: 1, costs: 1, fee: 0, cases: [{price: 5, chance: 60}, {price: null, chance: 40}]}).expected, null, 'a chance without a price');
  for (const [p, q] of [[33.3, 33.4], [10.1, 79.8]]) assert.equal(grading({now: 1, costs: 1, fee: 0, cases: [{price: 5, chance: p}, {price: 5, chance: p}, {price: 5, chance: q}]}).expected, 3, 'decimals');
});
test('invalid numbers are refused', () => {
  for (const bad of [{hammer: -1}, {hammer: NaN}, {hammer: 1e9}, {premium: 101}, {vatFees: -1}, {rate: 0}, {shipping: Infinity}]) assert.throws(() => auction({...A, ...bad}), RangeError, JSON.stringify(bad));
  assert.throws(() => highestBid(A, NaN), RangeError); assert.throws(() => grading({now: 1, costs: 1, fee: 100, cases: []}), RangeError, 'a fee of 100% leaves nothing'); assert.throws(() => grading({now: 1, costs: 1, fee: 0, cases: [{price: 1, chance: 101}]}), RangeError);
});
