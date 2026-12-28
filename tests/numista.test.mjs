// A Numista export: the columns are those of a real file, the coins are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readCSV, autoMap, prepareImport} from '../public/assets/import-csv.mjs';
import {fromNumista} from '../public/assets/numista.mjs';
const HEAD = ['Country', 'Issuer', 'Ruling authority', 'Currency', 'Face value', 'Reference', 'N# number (with link)', 'Title', 'Type', 'Shape', 'Composition', 'Weight', 'Diameter', 'Length', 'Width', 'Thickness', 'Orientation', 'Year', 'Gregorian year', 'Mintmark', 'Marks', 'References', 'Comment', 'Grade', 'Buying price (EUR)', 'Estimate (EUR)', 'Private comment', 'Public comment', 'Storage location', 'Acquisition place', 'Acquisition date', 'Internal ID', 'Weight', 'Third-party grading', 'Grade', 'Details', 'Slab number', 'CAC sticker'];
const csv = (rows, head = HEAD) => [head, ...rows].map(r => r.map(x => `"${String(x ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
const coin = o => { const seen = {}; return HEAD.map(h => { seen[h] = (seen[h] ?? 0) + 1; return o[seen[h] > 1 ? h + ' 2' : h] ?? ''; }); };
const run = (rows, head) => { const p = fromNumista(readCSV(csv(rows, head))); return prepareImport(p, {mapping: autoMap(p.headers, 'Νομίσματα'), defaultCategory: 'Νομίσματα', quantityMode: 'one', includeSimilar: true, makeId: () => 'x'}); };

test('a slabbed gold coin: prices, own weight, purity, slab grade, date and place', () => {
  const r = run([coin({Country: 'Testland', Issuer: 'Testland Empire', 'Ruling authority': 'House of Test • Ann (1900-1910)', Currency: 'Pound (1800-1971)', 'Face value': 1, Reference: 'KM# 1', 'N# number (with link)': 'N# 1', Title: '1 Sovereign - Ann', Type: 'Standard circulation coins', Shape: 'Round', Composition: 'Gold (.9167)', Weight: '7.9881', Diameter: '22.05', Length: '22.05', Thickness: '1.52', Orientation: 'Medal alignment ↑↑', Year: 1905, 'Gregorian year': 1905, Mintmark: 'M', References: 'PCGS# 1', Comment: 'Proof', Grade: 'UNC', 'Buying price (EUR)': '403.5', 'Estimate (EUR)': '1050.27', 'Private comment': 'ιδιωτικό', 'Public comment': 'R3', 'Storage location': 'BOX, 1', 'Acquisition place': 'HOUSE', 'Acquisition date': '2024-10-27', 'Weight 2': 8, 'Third-party grading': 'NGC', 'Grade 2': 'MS62', Details: 'DPL', 'Slab number': '123-001'})]);
  assert.deepEqual(r.issues, []); const [x] = r.items; assert.deepEqual([x.name, x.cost, x.value], ['1 Sovereign - Ann', 403.5, 1050.27]);
  assert.deepEqual(x.details, {country: 'Testland', year: 1905, mint: 'M', metal: 'gold', weight_g: 8, purity: 916.7, grade: 'NGC MS62 DPL', cert_number: '123-001', bought_on: '2024-10-27', bought_from: 'HOUSE', tags: 'BOX 1'});
  assert.equal(x.notes, 'ιδιωτικό\nR3\nProof\nTestland Empire · House of Test • Ann (1900-1910) · 1 Pound (1800-1971) · KM# 1 · N# 1 · Standard circulation coins · Ø 22.05 mm · Thickness 1.52 mm · Medal alignment ↑↑ · PCGS# 1 · Grade UNC · Catalogue weight 7.9881 g');
});
test('years: the Gregorian one counts, what the coin shows and a range stay in the notes', () => {
  const of = (Year, g) => { const x = run([coin({Title: 'A', Type: 'Coins', Year, 'Gregorian year': g, 'Buying price (EUR)': 1, 'Estimate (EUR)': 1})]).items[0]; return [x.details.year, x.notes]; };
  assert.deepEqual(of(1958, 1966), [1966, 'Coins · Year on the coin 1958']); assert.deepEqual(of('', '1564-1595'), [undefined, 'Coins · Year 1564-1595']); assert.deepEqual(of(1900, ''), [1900, 'Coins']);
});
test('metal: only a clear composition is read; plated, mixed and unknown ones stay in the notes', () => {
  const of = Composition => { const x = run([coin({Title: 'A', Composition, 'Buying price (EUR)': 1, 'Estimate (EUR)': 1})]).items[0]; return [x.details.metal, x.details.purity, x.notes]; };
  assert.deepEqual(of('Silver (.925)'), ['silver', 925, '']); assert.deepEqual(of('Gold'), ['gold', undefined, '']); assert.deepEqual(of('Gold (.900) (10% copper)'), ['gold', 900, 'Gold (.900) (10% copper)']); assert.deepEqual(of('Silver (.9999)'), ['silver', 999.9, '']);
  assert.deepEqual(of('Bimetallic: gold centre in silver ring'), ['bimetallic', undefined, 'Bimetallic: gold centre in silver ring']);
  for (const c of ['Silver plated', 'Copper-nickel (75% Cu, 25% Ni)', 'Nickel silver', 'Billon (.465 silver)', 'Brass']) assert.deepEqual(of(c), [undefined, undefined, c]);
});
test('missing prices, other currencies, extra columns and other files', () => {
  const r = run([coin({Title: 'A'})]); assert.equal(r.missing, 1); assert.match(r.items[0].notes, /cost not supplied/);
  const usd = HEAD.map(h => h === 'Buying price (EUR)' ? 'Buying price (USD)' : h), x = run([coin({Title: 'A', 'Buying price (EUR)': 40})], usd).items[0]; assert.equal(x.cost, 0); assert.match(x.notes, /Buying price \(USD\): 40/, 'dollars are never taken as euros');
  const more = run([[...coin({Title: 'A', 'Buying price (EUR)': 5}), 3, 'z']], [...HEAD, 'Quantity', 'My column']).items[0]; assert.equal(more.details.quantity, 3); assert.match(more.notes, /My column: z/);
  const other = readCSV('Title,Currency,Cost\nA,EUR,5'); assert.equal(fromNumista(other), other, 'another file is not touched'); assert.ok(fromNumista(readCSV(csv([coin({Title: 'A'})]))).numista);
});
