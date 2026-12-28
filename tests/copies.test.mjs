// The reminder for a backup: what changed since the last copy, and when the member is reminded.
import test from 'node:test';
import assert from 'node:assert/strict';
import {review, copied, MANY} from '../public/assets/copies.mjs';
const r = (id, x = {}) => ({id, name: 'n' + id, category: 'Νομίσματα', cost: 1, value: 2, notes: '', details: {}, ...x});
const see = (state, rows, now) => { const {state: next, ...rest} = review(state, rows, now); return [rest, next]; };

test('changes since the copy: added, edited and deleted records, not their order', () => {
  const s = copied([r('a'), r('b', {details: {year: 1900, mint: 'x'}}), r('c')], '2026-12-01');
  assert.deepEqual(see(s, [r('c'), r('b', {details: {mint: 'x', year: 1900}}), r('a')], '2026-12-13')[0], {at: '2026-12-01', days: 12, changes: 0, due: false});
  assert.equal(see(s, [r('a', {notes: 'νέο'}), r('b', {details: {year: 1900, mint: 'x'}}), r('d')], '2026-12-02')[0].changes, 3);
  assert.equal(see(s, [r('a', {value: 3}), r('b', {details: {year: 1901, mint: 'x'}}), r('c')], '2026-12-02')[0].changes, 2);
});
test('the reminder comes a week after the first change, not a week after the copy', () => {
  let state = copied([r('a')], '2026-01-01'), seen;
  [seen, state] = see(state, [r('a')], '2026-12-01'); assert.equal(seen.due, false, 'an old copy without changes is enough'); assert.equal(state.since, undefined);
  [seen, state] = see(state, [r('a'), r('b')], '2026-12-10'); assert.equal(seen.due, false); assert.equal(state.since, '2026-12-10');
  [seen, state] = see(state, [r('a'), r('b'), r('c')], '2026-12-16'); assert.equal(seen.due, false); assert.equal(state.since, '2026-12-10');
  assert.equal(see(state, [r('a'), r('b')], '2026-12-17')[0].due, true);
  [seen, state] = see(state, [r('a')], '2026-12-17'); assert.equal(seen.due, false); assert.equal(state.since, undefined, 'an undone change is no change');
});
test('many changes are reminded at once, and an empty or unknown collection never is', () => {
  const many = Array.from({length: MANY}, (_, i) => r('m' + i));
  assert.equal(see(null, many, '2026-12-01')[0].due, true); assert.equal(see(null, many.slice(1), '2026-12-01')[0].due, false);
  assert.deepEqual(see(null, [r('a')], '2026-12-01')[0], {at: undefined, days: null, changes: 1, due: false});
  assert.equal(see(copied(many, '2026-01-01'), [], '2026-12-01')[0].due, false, 'nobody is asked to keep an empty copy');
});
test('damaged notes about the copy count as no copy, and a clock that went back gives no negative days', () => {
  for (const bad of [5, 'x', [], {at: '2026-13-01', marks: {}}, {at: '2026-01-01', marks: 3}, {at: '2026-01-01'}]) assert.equal(see(bad, [r('a')], '2026-12-01')[0].at, undefined);
  assert.equal(see(copied([r('a')], '2026-12-05'), [r('a')], '2026-12-01')[0].days, 0);
  assert.equal(see({since: 'x'}, [r('a')], '2026-12-01')[1].since, '2026-12-01');
});
