// Reading an Excel file on the device. The fixture was saved by LibreOffice from invented records.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {isXLSX, readXLSX} from '../public/assets/xlsx.mjs';
import {zip} from '../public/assets/zip.mjs';
import {autoMap, prepareImport} from '../public/assets/import-csv.mjs';
const text = s => new TextEncoder().encode(s);
// A workbook with one sheet, written by hand. parts replace or add files.
async function book(rows, parts = {}) {
  const all = {'xl/workbook.xml': '<workbook><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>', 'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${rows}</sheetData></worksheet>`, ...parts};
  return new Uint8Array(await zip(Object.entries(all).filter(([, v]) => v !== null).map(([name, v]) => ({name, bytes: text(v)}))).arrayBuffer());
}
const inline = (r, v) => `<c r="${r}" t="inlineStr"><is><t>${v}</t></is></c>`, HEAD = `<row r="1">${inline('A1', 'Title')}${inline('B1', 'Cost')}</row>`;

test('a real workbook: header below a title, Greek text, dates, formulas and the row numbers of the file', async () => {
  const bytes = new Uint8Array(await readFile(new URL('./fixtures/spreadsheet.xlsx', import.meta.url)));
  assert.ok(isXLSX(bytes)); assert.ok(!isXLSX(text('Title,Cost')));
  const p = await readXLSX(bytes);
  assert.deepEqual(p.headers, ['Title', 'Year', 'Quantity', 'Purchase Price', 'Estimate', 'Purchase date', 'Seller', 'Σχόλιο μου']);
  assert.deepEqual([p.sheet, p.sheets, p.at], ['Νομίσματα', 2, [4, 6, 7]]);
  assert.deepEqual(p.rows[0], ['Δραχμή & «Α» <1>', '1930', '3', '12.5', '33.3333333333333', '2024-05-06', 'Οίκος', 'α\nβ']);
  assert.deepEqual(p.rows[1], ['Sovereign', '1937', '1', '1500', '1750.99', '2023-12-31', '', '']);
  const r = prepareImport(p, {mapping: autoMap(p.headers, 'Νομίσματα'), defaultCategory: 'Νομίσματα', quantityMode: 'one', makeId: () => 'x'});
  assert.deepEqual(r.items.map(x => [x.name, x.cost, x.value, x.details]), [['Δραχμή & «Α» <1>', 37.5, 99.99, {quantity: 3, bought_on: '2024-05-06', bought_from: 'Οίκος', year: 1930}], ['Sovereign', 1500, 1750.99, {bought_on: '2023-12-31', year: 1937}]]);
  assert.match(r.items[0].notes, /Σχόλιο μου: α\nβ/); assert.deepEqual(r.issues.map(i => i.row), [7], 'the text 1.500 stays ambiguous, and the row is the one of the file');
});
test('cells: gaps, shared text without phonetics, booleans, errors, a formula without a result, the 1904 calendar', async () => {
  const p = await readXLSX(await book(HEAD + '<row r="2"><c r="B2"><v>0.30000000000000004</v></c></row><row r="3"><c r="A3" t="s"><v>0</v></c><c r="B3" t="e"><v>#DIV/0!</v></c></row><row r="4"><c r="A4" t="b"><v>1</v></c><c r="B4"><f>1+1</f></c></row><row r="5"><c r="A5" s="1"><v>1.5</v></c><c r="B5" s="0"><v>1</v></c></row>', {
    'xl/workbook.xml': '<x:workbook xmlns:x="a"><x:workbookPr date1904="1"/><x:sheets><x:sheet name="A" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>',
    'xl/sharedStrings.xml': '<sst><si><r><t>Α</t></r><r><t xml:space="preserve"> β</t></r><rPh sb="0" eb="1"><t>zz</t></rPh></si></sst>',
    'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="[$-408]d mmm yyyy"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>'}));
  assert.deepEqual(p.rows, [['', '0.3'], ['Α β', '#DIV/0!'], ['TRUE', '#N/A'], ['1904-01-02', '1']]);
});
test('files that cannot be read give a clear message, in both languages', async () => {
  const bad = async (bytes, re) => assert.rejects(readXLSX(await bytes), e => re.test(e.en) && /[α-ω]/.test(e.message) && !/[α-ω]/i.test(e.en));
  await bad(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), /\.xlsx or CSV/); assert.ok(isXLSX(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0])), 'an old or locked Excel file gets this message, not the one about CSV');
  await bad(text('PK\x03\x04 nothing'), /cannot be read/); await bad(book('', {'xl/workbook.xml': null}), /cannot be read/);
  await bad(book(''), /header/); await bad(book(HEAD), /header/);
  await bad(book(HEAD + '<row r="2"/>'.repeat(1) + Array.from({length: 10001}, (_, i) => `<row r="${i + 2}">${inline('A' + (i + 2), 'x')}</row>`).join('')), /10,000/);
  await bad(book(HEAD + `<row r="2">${inline('ZZZ2', 'x')}</row>`), /100 columns/);
});
test('a small file that unpacks to a very large one is refused', async () => {
  const big = new Uint8Array(await new Response(new Blob([new Uint8Array(41e6)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  const file = await book(HEAD), name = text('xl/worksheets/sheet1.xml'), made = new Uint8Array(await zip([{name: 'xl/workbook.xml', bytes: text('<workbook><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>')}, {name: 'xl/_rels/workbook.xml.rels', bytes: text('<Relationships><Relationship Id="rId1" Target="/xl/worksheets/sheet1.xml"/></Relationships>')}, {name: 'xl/worksheets/sheet1.xml', bytes: big}]).arrayBuffer());
  // Marks the last entry as compressed, in its own header and in the list at the end.
  const v = new DataView(made.buffer); for (let i = 0; i < made.length - 46; i++) for (const [sig, method, at] of [[0x04034b50, 8, 30], [0x02014b50, 10, 46]]) if (v.getUint32(i, true) === sig && name.every((x, k) => made[i + at + k] === x)) v.setUint16(i + method, 8, true);
  assert.ok(made.length < 1e5 && file.length); await assert.rejects(readXLSX(made), e => /too large/.test(e.en));
});
