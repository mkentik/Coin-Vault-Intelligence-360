import test from 'node:test';
import assert from 'node:assert/strict';
import {makePDF, wrap} from '../public/assets/pdf.mjs';
test('the PDF has one A4 page for each picture and a correct table of positions', () => {
  const jpeg = Uint8Array.from([255, 216, 0, 200, 255, 217]), bytes = makePDF([jpeg, jpeg], 100, 141), text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n')); assert.ok(text.endsWith('%%EOF\n')); assert.match(text, /\/Count 2/); assert.equal(text.match(/\/Type \/Page /g).length, 2);
  const start = Number(text.match(/startxref\n(\d+)/)[1]); assert.equal(text.slice(start, start + 4), 'xref');
  const offsets = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1])); assert.equal(offsets.length, 8);
  offsets.forEach((o, i) => assert.ok(text.slice(o).startsWith(`${i + 1} 0 obj\n`), `object ${i + 1}`));
  const at = text.indexOf('stream\n') + 7; assert.deepEqual([...bytes.slice(at, at + 6)], [...jpeg]);
});
test('wrap keeps the lines of the text, folds at spaces and cuts a word that is too long', () => {
  const measure = s => s.length;
  assert.deepEqual(wrap('ένα δύο τρία\nτέσσερα', 8, measure), ['ένα δύο', 'τρία', 'τέσσερα']); assert.deepEqual(wrap('abcdefghij kl', 4, measure), ['abcd', 'efgh', 'ij', 'kl']); assert.deepEqual(wrap('', 4, measure), ['']);
});
