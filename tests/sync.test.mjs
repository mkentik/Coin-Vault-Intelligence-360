import test from 'node:test';
import assert from 'node:assert/strict';
import {diff, merge, resolve, toRow, fromRow, known, rebuild} from '../public/assets/sync.mjs';
import {item} from '../public/assets/model.mjs';

const it = (id, name = 'n' + id) => ({id, name, category: 'Νομίσματα', cost: 1.15, value: 2, notes: ''});
const row = (i, version, extra = {}) => ({...toRow(i), version, deleted: false, ...extra});
const gone = (id, version) => ({id, version, deleted: true, name: '', category: '', cost_cents: 0, value_cents: 0, notes: ''});

test('first sync uploads every local item as new', () => {
  const c = diff([it('a'), it('b')], {});
  assert.deepEqual(c.map(x => [x.id, x.base, x.deleted, x.cost_cents]), [['a', 0, false, 115], ['b', 0, false, 115]]);
});
test('only edits and deletions are sent afterwards', () => {
  const base = {a: row(it('a'), 1), b: row(it('b'), 4), c: row(it('c'), 2)};
  const c = diff([it('a'), it('b', 'changed')], base);
  assert.deepEqual(c.map(x => [x.id, x.base, x.deleted]), [['b', 4, false], ['c', 2, true]]);
});
test('items from another device arrive and remote deletions apply', () => {
  const local = [it('a')], base = {a: row(it('a'), 1)};
  const r = merge({sent: local, current: local, base, items: [gone('a', 2), row(it('z'), 1)], conflicts: []});
  assert.deepEqual(r.items.map(x => x.id), ['z']);
  assert.equal(r.base.a, undefined);
  assert.deepEqual(diff(r.items, r.base), []);
});
test('an edit made while the request was running is kept and sent next time', () => {
  const sent = [it('a', 'v1')], current = [it('a', 'v2'), it('new')];
  const r = merge({sent, current, base: {}, items: [row(it('a', 'v1'), 1)], conflicts: []});
  assert.equal(r.items.find(x => x.id === 'a').name, 'v2');
  assert.deepEqual(diff(r.items, r.base).map(x => [x.id, x.base]), [['a', 1], ['new', 0]]);
});
test('a conflict changes nothing locally until the user chooses', () => {
  const local = [it('a', 'mine')], base = {a: row(it('a', 'old'), 1)};
  const r = merge({sent: local, current: local, base, items: [row(it('a', 'theirs'), 2)], conflicts: ['a']});
  assert.equal(r.items[0].name, 'mine');
  assert.deepEqual(r.base, base);
  assert.equal(r.conflicts[0].server.name, 'theirs');

  const mine = resolve(r, 'a', 'device');
  assert.deepEqual(diff(mine.items, mine.base).map(x => [x.name, x.base]), [['mine', 2]]);
  const theirs = resolve(r, 'a', 'cloud');
  assert.equal(theirs.items[0].name, 'theirs'); assert.deepEqual(diff(theirs.items, theirs.base), []);
  const both = resolve(r, 'a', 'both', () => 'copy');
  assert.deepEqual(both.items.map(x => [x.id, x.name]).sort(), [['a', 'theirs'], ['copy', 'mine']]);
  assert.deepEqual(diff(both.items, both.base).map(x => x.id), ['copy']);
});
test('deleted here but edited elsewhere is a conflict the user can settle either way', () => {
  const base = {a: row(it('a'), 1)};
  const r = merge({sent: [], current: [], base, items: [row(it('a', 'newer'), 2)], conflicts: ['a']});
  assert.deepEqual(r.items, []);
  assert.equal(resolve(r, 'a', 'cloud').items[0].name, 'newer');
  const del = resolve(r, 'a', 'device');
  assert.deepEqual(diff(del.items, del.base).map(x => [x.base, x.deleted]), [[2, true]]);
});
test('a wiped cloud copy never erases the device', () => {
  const local = [it('a')], base = {a: row(it('a'), 3)};
  const r = merge({sent: [], current: local, base, items: [], conflicts: []});
  assert.equal(r.items.length, 1);
});
test('cloud rows that fail local validation stop the merge', () => {
  assert.throws(() => merge({sent: [], current: [], base: {}, items: [row(it('a'), 1, {category: 'bad'})], conflicts: []}));
});
test('edited here but deleted elsewhere: keeping this device recreates it', () => {
  const local = [it('a', 'mine')], base = {a: row(it('a'), 1)};
  const r = merge({sent: local, current: local, base, items: [gone('a', 2)], conflicts: ['a']});
  const mine = resolve(r, 'a', 'device');
  assert.deepEqual(diff(mine.items, mine.base).map(x => [x.base, x.deleted]), [[2, false]]);
  assert.deepEqual(resolve(r, 'a', 'cloud').items, []);
});

const bar = item({name: 'Bar', category: 'Μπάρες', cost: 1, value: 2, notes: '', details: {metal: 'gold', bar_type: 'cast', weight_g: 100}}, 'bar');

test('category details travel to the server and back', () => {
  assert.deepEqual(toRow(bar).details, bar.details);
  assert.deepEqual(fromRow({...toRow(bar)}), bar);
});

test('the order of keys inside details is not a change (the database reorders them)', () => {
  const stored = {...toRow(bar), details: {weight_g: 100, metal: 'gold', bar_type: 'cast'}, version: 3};
  assert.deepEqual(diff([bar], {bar: stored}), []);
  assert.equal(diff([item({...bar, details: {...bar.details, weight_g: 101}}, 'bar')], {bar: stored}).length, 1);
});

test('a row stored before details existed is not a change for an item without details', () => {
  const old = item({name: 'x', category: 'Νομίσματα', cost: 1, value: 2, notes: ''}, 'o');
  const {details, ...row} = toRow(old);
  assert.deepEqual(diff([old], {o: {...row, version: 1}}), []);
});

test('a server without the details column does not erase the details on the device', () => {
  const {details, ...row} = toRow(bar);
  const merged = merge({sent: [bar], current: [bar], base: {}, items: [{...row, version: 1, deleted: false}], conflicts: []});
  assert.deepEqual(merged.items, [bar]);
});

test('the device tells the server which version of each item it holds', () => {
  assert.deepEqual(known({a: row(it('a'), 1), b: row(it('b'), 4)}), {a: 1, b: 4});
  assert.deepEqual(known({}), {});
});

test('a reply with only the changes gives the same result as a full reply', () => {
  const base = {a: row(it('a'), 1), b: row(it('b'), 2), c: row(it('c'), 3), d: row(it('d'), 1)};
  const local = [it('a'), it('b', 'edited here'), it('c'), it('d')];
  const full = [row(it('a'), 1), row(it('b', 'edited here'), 3), gone('c', 4), row(it('e'), 1)]; // d was wiped, e is new
  const delta = {items: full.slice(1), gone: ['d']};
  const args = {sent: local, current: local, base, conflicts: []};
  assert.deepEqual(merge({...args, items: rebuild(base, delta)}), merge({...args, items: full}));
});

test('an empty reply keeps every item and nothing is sent again', () => {
  const base = {a: row(it('a'), 1), b: row(it('b'), 2)}, local = [it('a'), it('b')];
  const r = merge({sent: local, current: local, base, items: rebuild(base, {items: [], gone: []}), conflicts: []});
  assert.deepEqual(r.items.map(toRow), local.map(toRow)); assert.deepEqual(r.base, base); assert.deepEqual(diff(r.items, r.base), []);
});
