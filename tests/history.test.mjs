// The history of the value lives on the device and in the JSON backup.
import test from 'node:test';
import assert from 'node:assert/strict';
import {addPoint, readPoints, mergePoints} from '../public/assets/history.mjs';
const p = (d, cost, value) => ({d, cost, value});

test('one point for each day on which something changed', () => {
  let h = addPoint([], '2026-01-01', {cost: 1, value: 2}); assert.deepEqual(h, [p('2026-01-01', 1, 2)]);
  assert.equal(addPoint(h, '2026-01-02', {cost: 1, value: 2}), h, 'nothing changed');
  h = addPoint(h, '2026-01-03', {cost: 1, value: 5}); h = addPoint(h, '2026-01-03', {cost: 1, value: 6}); assert.deepEqual(h, [p('2026-01-01', 1, 2), p('2026-01-03', 1, 6)]);
  assert.deepEqual(addPoint(h, '2026-01-03', {cost: 1, value: 2}), [p('2026-01-01', 1, 2)], 'a change that was undone the same day');
  assert.equal(addPoint(h, '2025-12-31', {cost: 9, value: 9}), h, 'a wrong clock does not rewrite the past');
  assert.deepEqual(addPoint([], '2026-01-01', {cost: 0, value: 0}), [], 'an empty collection starts nothing');
});
test('a damaged or foreign history is ignored, never trusted', () => {
  assert.deepEqual(readPoints([p('2026-01-02', 1, 2), p('2026-01-01', 1, 1)]).map(x => x.d), ['2026-01-01', '2026-01-02']);
  for (const bad of [null, 'x', {}, [null], [p('2026-02-30', 1, 1)], [p('2026-01-01', -1, 1)], [p('2026-01-01', 1, '<b>')], [p('2026-01-01', 1, 1e12)]]) assert.deepEqual(readPoints(bad), [], JSON.stringify(bad));
  assert.deepEqual(readPoints([{...p('2026-01-01', 1, 1), x: 5}]), [p('2026-01-01', 1, 1)]);
});
test('a backup is joined with the history of the device; the backup wins on the same day', () => {
  assert.deepEqual(mergePoints([p('2026-01-01', 1, 1), p('2026-01-03', 3, 3)], [p('2026-01-03', 4, 4), p('2026-01-02', 2, 2)]), [p('2026-01-01', 1, 1), p('2026-01-02', 2, 2), p('2026-01-03', 4, 4)]);
});
test('years of daily changes stay small: old months keep their last day', () => {
  let h = []; for (let i = 0; i < 2000; i++) h = addPoint(h, new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10), {cost: 1, value: i + 1});
  assert.ok(h.length <= 800, String(h.length)); assert.equal(h.at(-1).value, 2000); assert.ok(h.some(x => x.d === '2020-01-31') && !h.some(x => x.d === '2020-01-30'));
});
