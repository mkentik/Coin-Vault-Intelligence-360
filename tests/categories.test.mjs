import test from 'node:test';
import assert from 'node:assert/strict';
import {CATEGORIES, category, fieldsFor} from '../public/assets/categories.mjs';
import {item, decode, encode, cats} from '../public/assets/model.mjs';
import {metalValue, caratValue, comparables, gain} from '../public/assets/valuation.mjs';

const base = {name: 'x', cost: 10, value: 15, notes: ''};
const BARS = 'Μπάρες';

test('the registry keeps the 8 old category names and adds bars, pens and stones', () => {
  for (const old of ['Νομίσματα', 'Χαρτονομίσματα', 'Γραμματόσημα', 'Κάρτες TCG', 'Μετάλλια', 'Καρτ ποστάλ', 'Ρολόγια', 'Άλλα'])
    assert.ok(cats.includes(old), old);
  for (const added of [BARS, 'Συλλεκτικές πένες', 'Ορυκτά & πολύτιμοι λίθοι']) assert.ok(cats.includes(added), added);
  assert.equal(cats.length, 11);
  assert.equal(new Set(CATEGORIES.map(c => c.id)).size, cats.length);
});

test('every label in the registry exists in Greek and English', () => {
  for (const c of CATEGORIES) {
    for (const k of ['el', 'en', 'slot_el', 'slot_en', 'record_el', 'record_en']) assert.ok(c[k]?.trim(), c.id + ' ' + k);
    for (const f of fieldsFor(c.value)) {
      assert.ok(f.el && f.en, c.id + ' ' + f.key);
      for (const o of f.options ?? []) assert.ok(o[0] && o[1] && o[2], c.id + ' ' + f.key);
    }
  }
});

test('bars have independent metal and type fields with the approved options', () => {
  const fields = Object.fromEntries(fieldsFor(BARS).map(f => [f.key, f]));
  assert.deepEqual(fields.metal.options.map(o => o[2]),
    ['Gold', 'Silver', 'Platinum', 'Palladium', 'Copper', 'Rhodium', 'Other metals']);
  assert.deepEqual(fields.bar_type.options.map(o => o[2]),
    ['Investment', 'Collectible', 'Limited Edition', 'Historical & Vintage', 'Minted', 'Cast', 'Hand-Poured',
      'Commemorative', 'Art Bars', 'Custom / Other']);
  for (const key of ['manufacturer', 'country', 'year', 'weight_g', 'purity', 'serial', 'certification', 'condition', 'spot', 'premium'])
    assert.ok(fields[key], key);
});

test('details are typed, trimmed and limited to the fields of the category', () => {
  const v = item({...base, category: BARS, details: {metal: 'gold', bar_type: 'cast', weight_g: '31.10', purity: 999.9,
    serial: '  A1  ', country: '', year: '1968'}}, 'a');
  assert.deepEqual(v.details, {metal: 'gold', bar_type: 'cast', weight_g: 31.1, purity: 999.9, serial: 'A1', year: 1968});
  for (const details of [{metal: 'wood'}, {bar_type: 'gold'}, {weight_g: -1}, {weight_g: 'abc'}, {purity: 1001},
    {serial: 'n'.repeat(121)}, {nib: 'F'}, {unknown: 'x'}, {serial: {a: 1}}, [], 'text'])
    assert.throws(() => item({...base, category: BARS, details}, 'a'), JSON.stringify(details));
});

test('items saved before this change load unchanged and gain empty details', () => {
  const old = JSON.stringify({version: 1, items: [{id: 'a', name: 'Λίρα', category: 'Νομίσματα', cost: 400.5, value: 480, notes: 'n'}]});
  assert.deepEqual(decode(old), [{id: 'a', name: 'Λίρα', category: 'Νομίσματα', cost: 400.5, value: 480, notes: 'n', details: {}}]);
  const bar = item({...base, category: BARS, details: {metal: 'rhodium', bar_type: 'art'}}, 'b');
  assert.deepEqual(decode(encode([bar])), [bar]);
});

test('valuation tools use only numbers the user typed', () => {
  assert.equal(metalValue({weight_g: 100, purity: 999.9, spot: 70, premium: 5}), 7349.27);
  assert.equal(metalValue({weight_g: 100, purity: 916.7, spot: 70}), 6416.9);
  for (const missing of [{purity: 999, spot: 70}, {weight_g: 1, spot: 70}, {weight_g: 1, purity: 999}]) assert.equal(metalValue(missing), null);
  assert.equal(caratValue({carat: 2.5, price_per_carat: 400}), 1000);
  assert.equal(caratValue({carat: 2.5}), null);
  assert.equal(comparables('100\n300\n 200,50 \n\n'), 200.5);
  assert.equal(comparables('10 20'), 15);
  assert.equal(comparables(''), null);
  assert.throws(() => comparables('10\nabc'));
  assert.equal(gain({cost: 100.1, value: 90}), -10.1);
});

test('every category accepts an item with no details', () => {
  for (const c of cats) assert.deepEqual(item({...base, category: c}, 'a').details, {});
  assert.equal(category('nope'), undefined);
});
