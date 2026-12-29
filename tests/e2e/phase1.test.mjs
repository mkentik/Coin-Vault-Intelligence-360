// Phase 1 browser acceptance tests (Chromium). Needs Playwright installed outside the
// project; run with: node --test tests/e2e/phase1.test.mjs
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile, cp, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join, extname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium, devices} = createRequire(import.meta.url)('playwright');
const REPO = resolve(fileURLToPath(import.meta.url), '../../..');
const PUBLIC = join(REPO, 'public');
const TYPES = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript',
  '.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2','.webmanifest':'application/manifest+json','.txt':'text/plain'};

// Static server that applies public/_headers, so the CSP is exercised too.
async function serve(root, port = 0) {
  const headers = Object.fromEntries((await readFile(join(root, '_headers'), 'utf8')).split('\n').slice(1)
    .filter(l => l.includes(':')).map(l => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
  const server = createServer(async (req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = await readFile(join(root, path));
      res.writeHead(200, {...headers, 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream'});
      res.end(body);
    } catch { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  return {origin: `http://127.0.0.1:${server.address().port}`, port: server.address().port,
    close: () => new Promise(r => { server.close(r); server.closeAllConnections(); })};
}

let browser, site;
before(async () => { browser = await chromium.launch(); site = await serve(PUBLIC); });
after(async () => { await browser.close(); await site.close(); });

// A fresh context per test: empty localStorage, no service worker. Fails on any page error.
async function withPage(run, options = {serviceWorkers: 'block'}) {
  const context = await browser.newContext({locale: 'el-GR', ...options});
  const errors = [], external = [];
  context.on('request', r => { if (/^https?:/.test(r.url()) && !r.url().startsWith('http://127.0.0.1')) external.push(r.url()); });
  context.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  context.on('weberror', e => errors.push(String(e.error())));
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  try {
    await run(page, context);
    assert.deepEqual(errors, [], 'console errors');
    assert.deepEqual(external, [], 'requests to other hosts');
  } finally { await context.close(); }
}

const KEY = 'coinvault-alpha-v1';
const stored = page => page.evaluate(k => localStorage.getItem(k), KEY);
const names = page => page.locator('#items h3').allTextContents();
async function add(page, name, {category = 'Νομίσματα', cost = '10', value = '15', notes = ''} = {}) {
  const form = page.locator('#item-form');
  await form.getByLabel('Όνομα').fill(name);
  await form.getByLabel('Κατηγορία').selectOption(category);
  await form.getByLabel('Κόστος αγοράς').fill(cost);
  await form.getByLabel('Εκτίμηση').fill(value);
  await form.getByLabel('Σημειώσεις').fill(notes);
  await form.getByRole('button', {name: 'Αποθήκευση'}).click();
}
const upload = (page, text, name = 'b.json') =>
  page.locator('#import').setInputFiles({name, mimeType: 'application/json', buffer: Buffer.from(text)});
const backup = items => JSON.stringify({version: 1, items});
const rec = (id, name) => ({id, name, category: 'Νομίσματα', cost: 1, value: 2, notes: ''});

const ROUTES = ['/', '/knowledge/', '/blog/', '/books/', '/community/', '/marketplace/', '/pricing/', '/app/', '/report/', '/calculators/',
  '/privacy/', '/blog/first-collection/', '/blog/safe-trading/', '/blog/show-and-tell/', '/blog/valuation/'];
const EXTERNAL = ['https://www.facebook.com/share/g/1CVeZWr61K/',
  'https://www.tiktok.com/@captain_collector.gr?_r=1&_t=ZS-9CRKBN9wcWy',
  'https://www.instagram.com/captain_collector.gr?jplx=bjVwa25odDZjc2Ny', 'https://mkentik.gumroad.com/l/xrpzu'];

test('every internal link on every page opens a page with a heading', () => withPage(async page => {
  const links = new Set();
  for (const route of ROUTES) {
    assert.equal((await page.goto(site.origin + route)).status(), 200, route);
    for (const href of await page.locator('a[href^="/"]').evaluateAll(a => a.map(x => x.getAttribute('href')))) links.add(href);
  }
  assert.ok(links.size >= 12);
  for (const href of links) {
    await page.goto(site.origin + '/');
    await page.goto(site.origin + href);
    assert.ok(await page.locator('h1').count() >= 1, href);
  }
  await page.goto(site.origin + '/');
  for (const name of ['Αρχική', 'Εγκυκλοπαίδεια', 'Blog', 'Βιβλία', 'Κοινότητα', 'Marketplace', 'Δωρεάν πρόσβαση', 'Η συλλογή μου']) {
    await page.locator('nav').getByRole('link', {name}).click();
    assert.equal(await page.locator('nav [aria-current="page"]').textContent(), name);
  }
}));

test('external links are exact and open without opener access', () => withPage(async page => {
  const found = new Set();
  for (const route of ROUTES) {
    await page.goto(site.origin + route);
    for (const a of await page.locator('a[href^="http"]').evaluateAll(as => as.map(x => [x.getAttribute('href'), x.rel, x.target]))) {
      assert.ok(EXTERNAL.includes(a[0]), 'unexpected external link ' + a[0]);
      assert.match(a[1], /noopener/); assert.equal(a[2], '_blank'); found.add(a[0]);
    }
  }
  assert.deepEqual([...found].sort(), [...EXTERNAL].sort());
}));

test('every form control and button has an accessible name', () => withPage(async page => {
  for (const route of ['/app/', '/knowledge/']) {
    await page.goto(site.origin + route);
    const unnamed = await page.locator('input, select, textarea, button').evaluateAll(els => els
      .filter(e => !(e.labels?.length ? [...e.labels].map(l => l.textContent).join('') : e.getAttribute('aria-label') || e.textContent).trim())
      .map(e => e.outerHTML));
    assert.deepEqual(unnamed, [], route);
  }
}));

test('add, edit, cancel, filter, delete and totals', () => withPage(async page => {
  await page.goto(site.origin + '/app/');
  await add(page, 'Λίρα 1911', {cost: '400.50', value: '480', notes: 'δική μου'});
  await add(page, 'Γραμματόσημο', {category: 'Γραμματόσημα', cost: '2', value: '3'});
  assert.equal(await page.locator('#count').textContent(), '2');
  assert.match(await page.locator('#cost').textContent(), /402,50/);
  await page.locator('#filter').fill('γραμμα');
  assert.deepEqual(await names(page), ['Γραμματόσημο']);
  await page.locator('#filter').fill('');
  const first = page.locator('#items article').first();
  await first.getByRole('button', {name: 'Επεξεργασία'}).click();
  await page.getByRole('button', {name: 'Ακύρωση'}).click();
  assert.equal(await page.locator('#form-heading').textContent(), 'Νέο αντικείμενο');
  await first.getByRole('button', {name: 'Επεξεργασία'}).click();
  assert.equal(await page.locator('#item-form [name=notes]').inputValue(), 'δική μου');
  await add(page, 'Λίρα 1912', {cost: '401', value: '481'});
  assert.deepEqual(await names(page), ['Λίρα 1912', 'Γραμματόσημο']);
  await page.locator('#items article').first().getByRole('button', {name: 'Διαγραφή'}).click();
  assert.deepEqual(await names(page), ['Γραμματόσημο']);
  await page.reload();
  assert.deepEqual(await names(page), ['Γραμματόσημο'], 'data persists after reload');
}));

const plain = async (page, sel) => (await page.locator(sel).textContent()).replace(/\s/g, ' ');
const choices = (page, sel) => page.locator(sel + ' option').allTextContents();
const shoot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/${name}.png`, fullPage: true}); };

test('purchase, sale, wish list, tags and the chart', () => withPage(async page => {
  await page.setViewportSize({width: 375, height: 740}); await page.goto(site.origin + '/app/'); const f = page.locator('#item-form'), save = () => f.getByRole('button', {name: 'Αποθήκευση'}).click();
  assert.equal(await page.locator('#chart-box').isVisible(), false); assert.equal(await page.locator('#sales').isVisible(), false);
  await f.getByText('Αγορά, ποσότητα και ετικέτες').click();
  await f.getByLabel('Ποσότητα').fill('3'); await f.getByLabel('Ημερομηνία αγοράς').fill('2024-05-06'); await f.getByLabel('Από πού αγοράστηκε').fill('Δημοπρασία'); await f.getByLabel('Μεταφορικά και προμήθεια αγοράς').fill('10'); await f.getByLabel('Ετικέτες').fill('ασήμι, δώρο');
  assert.equal(await plain(page, '#item-gain'), 'Άγνωστο', 'fees alone are not a loss'); await add(page, 'Δραχμή', {cost: '100', value: '150'});
  assert.match(await plain(page, '#cost'), /110,00/); const one = page.locator('#items article').filter({hasText: 'Δραχμή'});
  for (const t of ['Ποσότητα: 3', '6/5/2024', 'Δημοπρασία', 'Ετικέτες: ασήμι, δώρο', '+40,00']) assert.ok((await one.innerText()).replace(/\s/g, ' ').includes(t), t);
  await add(page, 'Ρολόι τσέπης', {category: 'Ρολόγια', cost: '200', value: '900'});
  // a wish is not part of the collection
  await f.getByLabel('Λίστα').selectOption('wish'); await add(page, 'Στατήρας', {cost: '0', value: '5000'});
  assert.equal(await page.locator('#count').textContent(), '2'); assert.equal(await page.locator('#filter-state').inputValue(), 'wish', 'the saved record is visible'); assert.deepEqual(await names(page), ['Στατήρας']);
  await page.locator('#filter-state').selectOption('owned'); assert.deepEqual(await names(page), ['Δραχμή', 'Ρολόι τσέπης']);
  // chart: largest first
  assert.deepEqual((await page.locator('#chart li').allInnerTexts()).map(t => t.split('\n')[0]), ['Ρολόγια', 'Νομίσματα']);
  const widths = await page.locator('#chart i').evaluateAll(x => x.map(n => n.getBoundingClientRect().width)); assert.ok(Math.abs(widths[1] / widths[0] - 150 / 900) < .02, String(widths)); assert.ok(widths[0] > 280, 'the chart uses the width of its card'); await shoot(page, 'c-list');
  // filters
  await page.locator('#filter-tag').selectOption('δώρο'); assert.deepEqual(await names(page), ['Δραχμή']); await page.locator('#filter-tag').selectOption(''); await page.locator('#filter-category').selectOption('Ρολόγια'); assert.deepEqual(await names(page), ['Ρολόι τσέπης']); await page.locator('#filter-category').selectOption('');
  // sale: the price is required, the dates must make sense
  await one.getByRole('button', {name: 'Πουλήθηκε'}).click(); await f.getByLabel('Πουλήθηκε για').waitFor(); await save(); assert.equal(await one.count(), 1, 'nothing without a price');
  await f.getByLabel('Πόσα πουλήθηκαν').fill('3'); await f.getByLabel('Πουλήθηκε για').fill('180'); await f.getByLabel('Μεταφορικά και προμήθεια πώλησης').fill('20.5'); await f.getByLabel('Ημερομηνία πώλησης').fill('2024-05-05'); await shoot(page, 'c-sale'); await save();
  await page.getByText('Η πώληση δεν γίνεται πριν από την αγορά.').waitFor(); await f.getByLabel('Ημερομηνία πώλησης').fill('2026-01-02'); assert.match(await plain(page, '#item-gain'), /\+49,50/); await save();
  assert.deepEqual(await names(page), ['Δραχμή']); assert.equal(await page.locator('#count').textContent(), '1'); assert.match(await plain(page, '#realized'), /\+49,50/); assert.match(await plain(page, '#cost'), /200,00/);
  assert.deepEqual(await choices(page, '#filter-state'), ['Στη συλλογή μου (1)', 'Επιθυμίες (1)', 'Πουλημένα (1)', 'Όλα (3)']); await shoot(page, 'c-sold');
  await page.reload(); await page.locator('#filter-state').selectOption('sold'); assert.deepEqual(await names(page), ['Δραχμή'], 'the sale stays in the history');
  // undoing a sale asks first, because its details go
  let asked = ''; page.removeAllListeners('dialog'); page.on('dialog', d => { asked = d.message(); d.accept(); });
  await one.getByRole('button', {name: 'Επεξεργασία'}).click(); await f.getByLabel('Λίστα').selectOption(''); await save(); assert.match(asked, /στοιχεία της πώλησης/);
  assert.equal(await page.locator('#count').textContent(), '2'); assert.equal(await page.locator('#sales').isVisible(), false);
  // a wish that was bought
  await page.locator('#filter-state').selectOption('wish'); await page.getByRole('button', {name: 'Το αγόρασα'}).click(); assert.equal(await f.getByLabel('Λίστα').inputValue(), ''); await f.getByLabel('Κόστος αγοράς').fill('4500'); await save(); assert.equal(await page.locator('#count').textContent(), '3');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
  await page.evaluate(() => { localStorage.setItem('cv-lang', 'en'); }); await page.reload(); assert.deepEqual(await choices(page, '#filter-state'), ['In my collection (3)', 'Wishes (0)', 'Sold (0)', 'All (3)']); assert.match(await page.locator('#chart').innerText(), /Coins/);
}));

const say = page => page.locator('#status').textContent();
test('a part of a quantity is sold; the rest stays with its id', () => withPage(async page => {
  await page.goto(site.origin + '/app/'); const f = page.locator('#item-form'), save = () => f.getByRole('button', {name: 'Αποθήκευση'}).click(), items = async () => JSON.parse(await stored(page)).items;
  await f.getByText('Αγορά, ποσότητα και ετικέτες').click(); await f.getByLabel('Ποσότητα').fill('3'); await add(page, 'Δραχμή', {cost: '100', value: '150'}); const id = (await items())[0].id;
  await page.locator('#items article').getByRole('button', {name: 'Πουλήθηκε'}).click(); await f.getByLabel('Πουλήθηκε για').fill('90'); await save(); assert.equal((await items()).length, 1, 'the number of pieces is asked');
  await f.getByLabel('Πόσα πουλήθηκαν').fill('4'); await save(); assert.equal((await items()).length, 1, 'never more than there are');
  await f.getByLabel('Πόσα πουλήθηκαν').fill('1'); assert.match(await plain(page, '#item-gain'), /\+56,67/); await shoot(page, 'c2-part'); await save(); assert.equal(await say(page), 'Πουλήθηκαν 1 από 3. Στη συλλογή έμειναν 2.');
  const [rest, sold] = await items(); assert.equal(rest.details.valued_on, sold.details.valued_on); for (const x of [rest, sold]) delete x.details.valued_on; assert.deepEqual([rest.id, rest.cost, rest.value, rest.details], [id, 66.67, 100, {quantity: 2}]); assert.deepEqual([sold.cost, sold.details], [33.33, {status: 'sold', quantity: 1, sold_price: 90}]); assert.notEqual(sold.id, id);
  await page.locator('#items article').getByRole('button', {name: 'Επεξεργασία'}).click(); assert.equal(await f.getByLabel('Πόσα πουλήθηκαν').isVisible(), false); await save(); assert.equal((await items()).length, 2, 'editing a sale does not split it again');
}));

test('many records at once, and possible duplicates', () => withPage(async page => {
  await page.setViewportSize({width: 375, height: 740}); await page.goto(site.origin + '/app/'); const tags = async () => JSON.parse(await stored(page)).items.map(i => i.details.tags ?? '');
  for (const n of ['Λίρα', 'Άλλο', 'ΛΙΡΑ']) await add(page, n); await add(page, 'Γραμματόσημο', {category: 'Γραμματόσημα'});
  await page.getByRole('button', {name: 'Επιλογή πολλών'}).click(); await page.locator('#bulk-tag').fill('δώρο'); await page.getByRole('button', {name: 'Προσθήκη ετικέτας'}).click(); assert.equal(await say(page), 'Διάλεξε πρώτα αντικείμενα.');
  await page.locator('#filter-category').selectOption('Νομίσματα'); await page.getByRole('button', {name: 'Επιλογή όσων φαίνονται'}).click(); await page.getByLabel('Επιλογή Άλλο').uncheck(); assert.match(await page.locator('#bulk-count').textContent(), /2 από 3/); await shoot(page, 'c2-bulk');
  await page.getByRole('button', {name: 'Προσθήκη ετικέτας'}).click(); assert.deepEqual(await tags(), ['δώρο', '', 'δώρο', '']); assert.equal(await say(page), 'Η ετικέτα μπήκε σε 2 αντικείμενα.');
  await page.locator('#filter-category').selectOption('Γραμματόσημα'); assert.match(await page.locator('#bulk-count').textContent(), /: 0 από 1/, 'what is hidden is not selected'); await page.locator('#filter-category').selectOption('');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
  await page.locator('#filter-state').selectOption('twins'); assert.deepEqual(await names(page), ['Λίρα', 'ΛΙΡΑ']); assert.ok(await page.locator('#twins-note').isVisible());
  await page.getByLabel('Επιλογή ΛΙΡΑ', {exact: true}).check(); await page.getByRole('button', {name: 'Αφαίρεση ετικέτας'}).click(); assert.equal(await say(page), 'Η ετικέτα αφαιρέθηκε από 1 αντικείμενα.');
  await page.locator('#bulk-delete').click(); assert.equal(await say(page), 'Διαγράφηκαν 1 αντικείμενα.'); assert.deepEqual((await names(page)).sort(), ['Άλλο', 'Γραμματόσημο', 'Λίρα'].sort());
}));

test('value history: one point a day, in the backup, erased with the data', () => withPage(async page => {
  await page.goto(site.origin + '/app/'); await add(page, 'Λίρα', {cost: '100', value: '150'}); const hist = () => page.evaluate(() => JSON.parse(localStorage.getItem('collectvista-history-v1')));
  assert.equal((await hist()).length, 1); assert.equal(await page.locator('#history-box').isVisible(), false, 'one day is not a history');
  await page.evaluate(() => localStorage.setItem('collectvista-history-v1', JSON.stringify([{d: '2026-01-01', cost: 40, value: 50}, {d: '2026-03-01', cost: 40, value: 120}]))); await page.reload();
  assert.deepEqual((await hist()).map(p => p.value), [50, 120, 150]); await page.locator('#history svg').waitFor(); await shoot(page, 'c2-history');
  await page.locator('#history svg').hover({position: {x: 1, y: 20}}); assert.match(await plain(page, '.history-key'), /50,00.*40,00.*1\/1\/2026/);
  const file = page.waitForEvent('download'); await page.locator('#export').click(); const text = await readFile(await (await file).path(), 'utf8'); assert.equal(JSON.parse(text).history.length, 3);
  await page.locator('#clear').click(); assert.equal(await hist(), null); await upload(page, text); await page.locator('#history svg').waitFor(); assert.equal((await hist()).length, 3);
  await upload(page, JSON.stringify({...JSON.parse(text), history: [{d: 'x', cost: '<img>'}]})); await page.getByText('Εισήχθησαν 1 εγγραφές.').waitFor(); assert.equal((await hist()).length, 3, 'a bad history is ignored, the items are read');
  await page.evaluate(() => localStorage.setItem('cv-lang', 'en')); await page.reload(); await page.locator('#history summary').click(); assert.match(await page.locator('#history').innerText(), /All changes[\s\S]*Value €150/);
}));

test('item text is shown as text, never as HTML', () => withPage(async page => {
  await page.goto(site.origin + '/app/');
  await add(page, '<img src=x onerror=alert(1)>', {notes: '<b>x</b>'});
  assert.equal(await page.locator('#items img, #items b').count(), 0);
  assert.deepEqual(await names(page), ['<img src=x onerror=alert(1)>']);
}));

test('encyclopedia search hides topics that do not match', () => withPage(async page => {
  await page.goto(site.origin + '/knowledge/');
  await page.getByLabel('Αναζήτηση στις ενότητες').fill('asking');
  assert.deepEqual(await page.locator('[data-knowledge]:visible h2').allTextContents(), ['Όροι αποτίμησης']);
}));

for (const scheme of ['light', 'dark']) test(`small gold headings have 4.5:1 contrast: ${scheme}`, () => withPage(async page => {
  await page.emulateMedia({colorScheme: scheme});
  await page.goto(site.origin + '/app/');
  const ratio = await page.evaluate(() => {
    const lum = css => { const [r, g, b] = css.match(/[\d.]+/g).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const [a, b] = [lum(getComputedStyle(document.querySelector('.kicker')).color), lum(getComputedStyle(document.body).backgroundColor)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  assert.ok(ratio >= 4.5, ratio.toFixed(2));
}));

test('sale calculator', () => withPage(async page => {
  await page.goto(site.origin + '/app/');
  assert.match(await page.locator('#profit').textContent(), /25,20/);
  await page.locator('#fee').fill('101');
  assert.equal(await page.locator('#profit').textContent(), 'Μη έγκυρη εισαγωγή');
}));

test('export then clear then import restores the same data', () => withPage(async page => {
  await page.goto(site.origin + '/app/');
  await add(page, 'A', {notes: 'n'});
  const before = await stored(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Εξαγωγή JSON'}).click()]);
  assert.equal(download.suggestedFilename(), 'coinvault-backup.json');
  const text = await readFile(await download.path(), 'utf8');
  await page.getByRole('button', {name: 'Διαγραφή τοπικών δεδομένων'}).click();
  assert.equal(await stored(page), null);
  await upload(page, text);
  await page.locator('#status', {hasText: 'Εισήχθησαν 1'}).waitFor();
  assert.equal(await stored(page), before);
}));

test('damaged, invalid and oversized backups are rejected and data is kept', () => withPage(async page => {
  await page.goto(site.origin + '/app/');
  await add(page, 'Keep me');
  const before = await stored(page);
  const bad = ['{', '', 'null', '[]', '{"version":2,"items":[]}', backup([rec('a', 'x'), rec('a', 'y')]),
    backup([{...rec('a', 'x'), cost: -1}]), backup([{...rec('a', 'x'), category: 'zzz'}]), ' '.repeat(2 * 1024 * 1024 + 1)];
  for (const text of bad) {
    await page.evaluate(() => { document.querySelector('#status').textContent = ''; });
    await upload(page, text);
    await page.locator('#status', {hasText: 'Η εισαγωγή απέτυχε'}).waitFor();
    assert.equal(await stored(page), before, text.slice(0, 60));
  }
}));

test('damaged stored data is not overwritten by adding an item', () => withPage(async page => {
  await page.goto(site.origin + '/app/');
  await page.evaluate(k => localStorage.setItem(k, '{damaged'), KEY);
  await page.reload();
  await add(page, 'New');
  assert.equal(await stored(page), '{damaged');
}));

test('two open tabs do not overwrite each other', () => withPage(async (a, context) => {
  await a.goto(site.origin + '/app/');
  const b = await context.newPage();
  await b.goto(site.origin + '/app/');
  await add(a, 'From tab A');
  await add(b, 'From tab B');
  await a.reload();
  assert.deepEqual(await names(a), ['From tab A', 'From tab B']);
}));

test('editing an item that another tab deleted does not report a false save', () => withPage(async (a, context) => {
  await a.goto(site.origin + '/app/');
  await add(a, 'Doomed');
  const b = await context.newPage();
  b.on('dialog', d => d.accept());
  await b.goto(site.origin + '/app/');
  await a.locator('#items article').getByRole('button', {name: 'Επεξεργασία'}).click();
  await b.locator('#items article').getByRole('button', {name: 'Διαγραφή'}).click();
  await a.locator('#form-heading', {hasText: 'Νέο αντικείμενο'}).waitFor({timeout: 3000});
  assert.deepEqual(await names(a), []);
}));

for (const [label, options] of Object.entries({
  'small phone 320px': {viewport: {width: 320, height: 640}},
  'Pixel 7 emulation': devices['Pixel 7'],
  'iPad portrait size': {viewport: {width: 810, height: 1080}},
  'iPad landscape size': {viewport: {width: 1080, height: 810}},
  'desktop 1440px': {viewport: {width: 1440, height: 900}},
})) test(`no sideways scrolling: ${label}`, () => withPage(async page => {
  for (const route of ROUTES) {
    await page.goto(site.origin + route);
    if (route === '/app/') await add(page, 'W'.repeat(120), {cost: '100000000', value: '100000000', notes: 'n'.repeat(200)});
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 0, `${route} overflows by ${over}px`);
  }
}, {...options, serviceWorkers: 'block'}));

// Own server and copy of public/, so the server can be stopped and the site rebuilt.
test('offline install, offline use, then update', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cv-e2e-'));
  await cp(PUBLIC, join(dir, 'public'), {recursive: true});
  await cp(join(REPO, 'scripts'), join(dir, 'scripts'), {recursive: true});
  await cp(join(REPO, 'config', 'categories.json'), join(dir, 'config', 'categories.json'));
  let server = await serve(join(dir, 'public'));
  try {
    await withPage(async page => {
      await page.goto(server.origin + '/app/');
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.waitForFunction(() => navigator.serviceWorker.controller);
      await add(page, 'Offline item');
      const port = server.port;
      await server.close();
      for (const route of ROUTES) assert.equal((await page.goto(server.origin + route)).status(), 200, 'offline ' + route);
      await page.goto(server.origin + '/app/');
      assert.deepEqual(await names(page), ['Offline item']);
      await add(page, 'Added offline');
      assert.equal(await page.locator('#count').textContent(), '2');

      const oldCache = await page.evaluate(() => caches.keys());
      const build = join(dir, 'scripts', 'home.py');
      await writeFile(build, (await readFile(build, 'utf8')).replace('Κάθε αντικείμενο της', 'ΝΕΑ ΕΚΔΟΣΗ της'));
      execFileSync('python3', [join(dir, 'scripts', 'build.py')]);
      server = await serve(join(dir, 'public'), port);
      await page.goto(server.origin + '/app/');
      await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
      // Poll: the new worker is ready once it has removed the old cache.
      for (let i = 0; ; i++) {
        const keys = await page.evaluate(() => caches.keys());
        if (keys.length === 1 && keys[0] !== oldCache[0]) break;
        assert.ok(i < 50, 'update did not finish: ' + keys);
        await page.waitForTimeout(100);
      }
      await server.close();
      await page.goto(server.origin + '/');
      assert.match(await page.locator('h1').textContent(), /ΝΕΑ ΕΚΔΟΣΗ/);
      await page.goto(server.origin + '/app/');
      assert.deepEqual(await names(page), ['Offline item', 'Added offline'], 'data survives the update');
    }, {serviceWorkers: 'allow'});
  } finally { await server.close(); await rm(dir, {recursive: true, force: true}); }
});

test('home: the display case switches items and every image loads', () => withPage(async page => {
  await page.goto(site.origin + '/');
  assert.equal(await page.locator('h1').textContent(), 'Κάθε αντικείμενο της συλλογής σου, σε μία θέση');
  const registry = JSON.parse(await readFile(new URL('../../config/categories.json', import.meta.url), 'utf8')).categories;
  assert.deepEqual(await page.locator('.slot span').allTextContents(), registry.map(c => c.slot_el), 'every category of the registry');
  for (const [name, file] of [['Συλλεκτική πένα', /pen\.webp$/], ['Ορυκτά & πολύτιμοι λίθοι', /gem\.webp$/]]) {
    await page.getByRole('button', {name}).click();
    assert.match(await page.locator('#cp').getAttribute('src'), file);
  }
  await page.getByRole('button', {name: 'Μπάρες'}).click();
  assert.match(await page.locator('#cp').getAttribute('src'), /bar\.webp$/);
  await page.getByRole('button', {name: 'Συλλεκτική κάρτα'}).click();
  assert.equal(await page.locator('#cn').textContent(), 'Συλλεκτική κάρτα');
  assert.match(await page.locator('#cp').getAttribute('src'), /card\.webp$/);
  const broken = await page.locator('img').evaluateAll(async imgs => {
    const bad = [];
    for (const i of imgs) { try { await i.decode(); } catch { bad.push(i.getAttribute('src')); } }
    return bad;
  });
  assert.deepEqual(broken, []);
  assert.equal(await page.getByRole('link', {name: 'Διάβασε τον οδηγό'}).count(), 3, 'journal articles stay');
}));

test('home: language and theme are switched and remembered', () => withPage(async page => {
  await page.goto(site.origin + '/');
  await page.getByRole('button', {name: 'English'}).click();
  await page.getByRole('button', {name: 'Dark theme'}).click();
  await page.reload();
  assert.equal(await page.locator('h1').textContent(), 'Every piece of your collection, in one place');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.getByRole('button', {name: 'Ελληνικά'}).click();
  assert.equal(await page.locator('h1').textContent(), 'Κάθε αντικείμενο της συλλογής σου, σε μία θέση');
  await page.goto(site.origin + '/knowledge/');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark', 'theme applies to the whole site');
}));

const CATEGORIES = JSON.parse(await readFile(join(REPO, 'config', 'categories.json'), 'utf8')).categories;
const form = page => page.locator('#item-form');

test('vault: a bar is registered with independent metal and type, valued, kept and exported', () => withPage(async page => {
  await page.goto(site.origin + '/app/');
  assert.deepEqual(await form(page).locator('[name=category] option').evaluateAll(o => o.map(x => x.value)), CATEGORIES.map(c => c.value));
  await form(page).getByLabel('Όνομα').fill('Pamp 100g');
  await form(page).getByLabel('Κατηγορία').selectOption('Μπάρες');
  assert.equal(await form(page).locator('[name=metal] option').count(), 8, 'empty choice and 7 metals');
  assert.equal(await form(page).locator('[name=bar_type] option').count(), 11, 'empty choice and 10 types');
  await form(page).locator('[name=metal]').selectOption('palladium');
  await form(page).locator('[name=bar_type]').selectOption('hand_poured');
  for (const [name, value] of Object.entries({manufacturer: 'PAMP', country: 'CH', year: '2024', weight_g: '100',
    purity: '999.5', serial: 'X1', certification: 'assay', spot: '30', premium: '10'}))
    await form(page).locator(`[name=${name}]`).fill(value);
  await form(page).locator('[name=condition]').selectOption('unc');
  await form(page).getByLabel('Κόστος αγοράς').fill('3000');
  assert.match(await page.locator('#metal-value').textContent(), /3\.298,35/);
  await page.getByRole('button', {name: 'Χρήση αξίας μετάλλου ως εκτίμηση'}).click();
  assert.equal(await form(page).locator('[name=value]').inputValue(), '3298.35');
  assert.match(await page.locator('#item-gain').textContent(), /298,35/);
  await form(page).getByRole('button', {name: 'Αποθήκευση'}).click();
  await page.reload();
  const card = page.locator('#items article');
  for (const text of ['Μπάρες', 'Παλλάδιο', 'Χυτή στο χέρι', 'PAMP', 'X1', '298,35']) assert.match(await card.textContent(), new RegExp(text), text);
  await page.locator('#filter').fill('παλλάδιο');
  assert.equal(await card.count(), 1);
  await card.getByRole('button', {name: 'Επεξεργασία'}).click();
  assert.equal(await form(page).locator('[name=bar_type]').inputValue(), 'hand_poured');
  assert.equal(await form(page).locator('[name=weight_g]').inputValue(), '100');
  const [saved] = JSON.parse(await stored(page)).items; delete saved.details.valued_on;
  assert.deepEqual(saved.details, {metal: 'palladium', bar_type: 'hand_poured', manufacturer: 'PAMP', country: 'CH', year: 2024,
    weight_g: 100, purity: 999.5, serial: 'X1', certification: 'assay', condition: 'unc', spot: 30, premium: 10});
}));

test('vault: each category shows its own fields', () => withPage(async page => {
  await page.goto(site.origin + '/app/');
  const shown = () => form(page).locator('#details [name]').evaluateAll(e => e.map(x => x.name));
  const {fields} = JSON.parse(await readFile(join(REPO, 'config', 'categories.json'), 'utf8'));
  for (const c of CATEGORIES) {
    await form(page).getByLabel('Κατηγορία').selectOption(c.value);
    assert.deepEqual(await shown(), c.fields.map(f => fields[f].key ?? f), c.id);
  }
}));

test('vault: stone value by carat and median of typed comparable sales', () => withPage(async page => {
  await page.goto(site.origin + '/app/');
  await form(page).getByLabel('Κατηγορία').selectOption('Ορυκτά & πολύτιμοι λίθοι');
  await form(page).locator('[name=carat]').fill('2.5');
  await form(page).locator('[name=price_per_carat]').fill('400');
  await page.getByRole('button', {name: 'Χρήση αξίας ανά καράτι ως εκτίμηση'}).click();
  assert.equal(await form(page).locator('[name=value]').inputValue(), '1000');
  await page.getByLabel('Τιμές ολοκληρωμένων πωλήσεων').fill('100\n300\n200,50');
  assert.match(await page.locator('#comps-value').textContent(), /200,50/);
  await page.getByRole('button', {name: 'Χρήση διάμεσης τιμής ως εκτίμηση'}).click();
  assert.equal(await form(page).locator('[name=value]').inputValue(), '200.5');
  await page.getByLabel('Τιμές ολοκληρωμένων πωλήσεων').fill('abc');
  assert.equal(await page.locator('#comps-value').textContent(), 'Μη έγκυρη εισαγωγή');
}));

test('vault: a collection saved by the previous version is kept and can be edited', () => withPage(async page => {
  await page.goto(site.origin + '/app/');
  const old = backup([rec('a', 'Παλιό'), {...rec('w', 'Seiko'), category: 'Ρολόγια'}]);
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, old]);
  await page.reload();
  assert.deepEqual(await names(page), ['Παλιό', 'Seiko']);
  assert.equal(await stored(page), old, 'opening the page does not rewrite anything');
  await page.locator('#items article').first().getByRole('button', {name: 'Επεξεργασία'}).click();
  await form(page).getByRole('button', {name: 'Αποθήκευση'}).click();
  assert.deepEqual(JSON.parse(await stored(page)).items.map(i => [i.name, i.category, i.cost, i.value]),
    [['Παλιό', 'Νομίσματα', 1, 2], ['Seiko', 'Ρολόγια', 1, 2]]);
}));

// Everything a reader or a screen reader meets, apart from the button that offers Greek.
const greekLeft = page => page.evaluate(() => {
  const parts = [document.title, document.body.innerText];
  for (const e of document.querySelectorAll('option, [placeholder], [aria-label], img[alt], meta[name=description]'))
    parts.push(e.tagName === 'OPTION' ? e.textContent : '', e.getAttribute('placeholder') ?? '', e.getAttribute('aria-label') ?? '',
      e.getAttribute('alt') ?? '', e.getAttribute('content') ?? '');
  return parts.join('\n').split('\n').filter(l => /[\u0370-\u03ff\u1f00-\u1fff]/.test(l) && l.trim() !== 'Ελληνικά');
});

test('English: no Greek text is left on any page, and Greek comes back', () => withPage(async page => {
  await page.goto(site.origin + '/app/');
  await add(page, 'Sample', {category: 'Μπάρες'});
  await page.getByRole('button', {name: 'English'}).click();
  for (const route of [...ROUTES, '/account/', '/admin/']) {
    await page.goto(site.origin + route);
    await page.waitForLoadState('networkidle');
    assert.deepEqual(await greekLeft(page), [], route);
    assert.equal(await page.locator('html').getAttribute('lang'), 'en', route);
  }
  await page.goto(site.origin + '/app/');
  for (const c of CATEGORIES) {
    await page.locator('#item-form [name=category]').selectOption(c.value);
    assert.deepEqual(await greekLeft(page), [], c.id);
  }
  await page.getByLabel('Import JSON').setInputFiles({name: 'b.json', mimeType: 'application/json', buffer: Buffer.from('{')});
  await page.locator('#status', {hasText: 'Import failed'}).waitFor();
  assert.deepEqual(await greekLeft(page), [], 'error message');
  await page.getByRole('button', {name: 'Ελληνικά'}).click();
  assert.equal(await page.locator('h1').textContent(), 'Η συλλογή μου');
  assert.match(await page.locator('#items article').textContent(), /Μπάρες/);
}));

test('every page uses the same design, with language and theme buttons', () => withPage(async page => {
  const look = () => page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.body).fontFamily,
    getComputedStyle(document.querySelector('h1')).fontFamily, document.querySelector('.brand img')?.getAttribute('src')]);
  await page.goto(site.origin + '/');
  const home = await look();
  for (const route of ROUTES) {
    await page.goto(site.origin + route);
    assert.deepEqual(await look(), home, route);
    assert.equal(await page.locator('.header #lang, .header #theme').count(), 2, route);
  }
}));

test('the encyclopedia and the marketplace list every category of the registry', () => withPage(async page => {
  for (const route of ['/knowledge/', '/marketplace/']) {
    await page.goto(site.origin + route);
    const text = await page.locator('main').textContent();
    for (const c of CATEGORIES) assert.ok(text.includes(c.el), route + ' ' + c.el);
    for (const word of ['Παλλάδιο', 'Ρόδιο', 'Αναμνηστική']) assert.ok(text.includes(word), route + ' ' + word);
  }
}));

test('vault: a purchase in another currency and the provenance are typed, shown, edited and kept', () => withPage(async page => {
  await page.goto(site.origin + '/app/'); const f = form(page), v = n => f.locator(`[name=${n}]`), card = page.locator('#items article'), save = () => f.getByRole('button', {name: 'Αποθήκευση'}).click();
  await v('name').fill('Dollar 1881'); await page.locator('#purchase-box summary').click();
  assert.equal(await v('buy_amount').isVisible(), false); assert.equal(await v('buy_rate').isVisible(), false);
  await v('buy_currency').selectOption('USD'); await v('buy_amount').fill('200'); await v('value').fill('250');
  await save(); await page.getByText('Για αγορά σε άλλο νόμισμα γράψε το νόμισμα').waitFor(); assert.equal(await stored(page), null, 'no rate and no euros: nothing is saved');
  await v('buy_rate').fill('1.09'); assert.equal(await v('cost').inputValue(), '183.49'); assert.match(await page.locator('#item-gain').textContent(), /66,51/);
  await v('cost').fill('190'); assert.equal(await v('buy_rate').inputValue(), '1.0526316');
  await v('buy_currency').selectOption('GBP'); assert.equal(await v('buy_rate').inputValue(), '', 'the rate of another currency is not kept');
  await v('buy_currency').selectOption('USD'); await v('buy_rate').fill('1.09');
  await page.locator('#provenance-box summary').click(); await v('prev_owners').fill('Συλλογή Α, 1970\nΙδιωτική συλλογή'); await v('auction').fill('Οίκος, πώληση 12'); await v('lot').fill('345'); await v('auction_on').fill('1998-11-20'); await v('documents').fill('Τιμολόγιο');
  await save(); const text = (await card.innerText()).replace(/\u00a0/g, ' ');
  for (const x of ['183,49 €', '200,00 USD', 'Ισοτιμία: 1 € = 1,09 USD', 'Συλλογή Α, 1970\nΙδιωτική συλλογή', 'Δημοπρασία: Οίκος', '20/11/1998', 'Δεν αποδεικνύει γνησιότητα']) assert.ok(text.includes(x), x + ' / ' + text);
  await page.reload(); await page.locator('#filter').fill('πώληση 12'); assert.equal(await card.count(), 1);
  await card.getByRole('button', {name: 'Επεξεργασία'}).click(); assert.equal(await v('prev_owners').inputValue(), 'Συλλογή Α, 1970\nΙδιωτική συλλογή'); assert.equal(await v('buy_rate').inputValue(), '1.09'); assert.ok(await page.locator('#provenance-box').evaluate(d => d.open));
  await v('buy_currency').selectOption(''); assert.equal(await v('buy_amount').isVisible(), false); await save();
  const [saved] = JSON.parse(await stored(page)).items; assert.equal(saved.cost, 183.49); delete saved.details.valued_on; assert.deepEqual(saved.details, {prev_owners: 'Συλλογή Α, 1970\nΙδιωτική συλλογή', auction: 'Οίκος, πώληση 12', lot: '345', auction_on: '1998-11-20', documents: 'Τιμολόγιο'});
  await page.setViewportSize({width: 375, height: 700}); await card.getByRole('button', {name: 'Επεξεργασία'}).click(); await page.locator('#purchase-box summary').click(); await v('buy_currency').selectOption('JPY'); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}));

test('unknown amounts: no invented loss, the totals say what is missing, and a typed zero is a real zero', () => withPage(async page => {
  const old = [{id: 'a', name: 'Χωρίς εκτίμηση', category: 'Νομίσματα', cost: 400, value: 0, notes: '', details: {}}, {id: 'b', name: 'Πλήρες', category: 'Νομίσματα', cost: 100, value: 150, notes: '', details: {}}, {id: 'c', name: 'Δώρο', category: 'Νομίσματα', cost: 0, value: 80, notes: '', details: {}}];
  await page.setViewportSize({width: 375, height: 700}); await page.goto(site.origin + '/app/'); await page.evaluate(items => localStorage.setItem('coinvault-alpha-v1', JSON.stringify({version: 1, items})), old); await page.reload(); const before = await stored(page);
  const f = page.locator('#item-form'), card = n => page.locator('#items article').filter({hasText: n}), text = async n => (await card(n).innerText()).replace(/\s/g, ' '), save = () => f.getByRole('button', {name: 'Αποθήκευση'}).click();
  assert.match(await text('Χωρίς εκτίμηση'), /Εκτίμηση Άγνωστο.*Κέρδος \/ ζημία Άγνωστο/); assert.doesNotMatch(await text('Χωρίς εκτίμηση'), /-400/); assert.match(await text('Δώρο'), /Κόστος Άγνωστο/);
  assert.match(await plain(page, '#gain'), /^\+50,00/); assert.equal(await plain(page, '#gain-note'), 'Από 1 με γνωστά ποσά'); assert.equal(await plain(page, '#no-value'), 'Χωρίς εκτίμηση: 1'); assert.equal(await plain(page, '#no-cost'), 'Με άγνωστο κόστος: 1'); assert.equal(await stored(page), before, 'showing changes nothing'); await shoot(page, 'u-list');
  await card('Δώρο').getByRole('button', {name: 'Επεξεργασία'}).click(); assert.equal(await f.locator('[name=cost]').inputValue(), ''); await save(); assert.match(await text('Δώρο'), /Κόστος Άγνωστο/, 'an empty field stays unknown');
  await card('Δώρο').getByRole('button', {name: 'Επεξεργασία'}).click(); await f.locator('[name=cost]').fill('0'); assert.match(await plain(page, '#item-gain'), /\+80,00/); await save();
  assert.match(await text('Δώρο'), /Κόστος 0,00 €.*\+80,00/); assert.match(await plain(page, '#gain'), /^\+130,00/); assert.equal(await plain(page, '#no-cost'), '');
  await page.reload(); await card('Δώρο').getByRole('button', {name: 'Επεξεργασία'}).click(); assert.equal(await f.locator('[name=cost]').inputValue(), '0'); await f.locator('[name=cost]').fill(''); await save(); assert.match(await text('Δώρο'), /Κόστος Άγνωστο/, 'an emptied field is unknown again');
  await f.getByLabel('Όνομα').fill('Μόνο όνομα'); await save(); assert.match(await text('Μόνο όνομα'), /Κόστος Άγνωστο · Εκτίμηση Άγνωστο/);
  await page.getByRole('button', {name: 'English'}).click(); assert.match(await text('Μόνο όνομα'), /Cost Unknown · Estimate Unknown/); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}));

test('backup reminder: states the last copy and the changes, reminds in time, and a backup or an import ends it', () => withPage(async page => {
  const box = page.locator('#backup-box'), state = () => page.locator('#backup-state').innerText(), due = () => page.locator('#backup-due').isVisible(), notes = () => page.evaluate(() => localStorage.getItem('collectvista-copies-v1'));
  const age = o => page.evaluate(o => localStorage.setItem('collectvista-copies-v1', JSON.stringify({...JSON.parse(localStorage.getItem('collectvista-copies-v1')), ...o})), o), ago = n => { const t = new Date(Date.now() - n * 864e5); return [t.getFullYear(), t.getMonth() + 1, t.getDate()].map(x => String(x).padStart(2, '0')).join('-'); };
  await page.setViewportSize({width: 375, height: 700}); await page.goto(site.origin + '/app/'); assert.equal(await box.isVisible(), false, 'nothing to copy');
  await add(page, 'Λίρα'); assert.match(await state(), /Δεν υπάρχει γνωστό αντίγραφο/); assert.equal(await due(), false, 'not on the first day');
  await age({since: ago(7)}); await page.reload(); assert.equal(await due(), true); await shoot(page, 'b-due');
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#backup-now').click()]); assert.equal(file.suggestedFilename(), 'coinvault-backup.json'); const text = await readFile(await file.path(), 'utf8'); assert.ok(!text.includes('marks'), 'the notes stay on the device');
  await page.getByText('Το αντίγραφο δημιουργήθηκε.').waitFor(); assert.match(await state(), /σήμερα\. Καμία αλλαγή/); assert.equal(await due(), false); assert.ok(!(await notes()).includes('Λίρα'), 'no names are kept');
  await age({at: ago(12)}); await page.reload(); assert.match(await state(), /πριν από 12 ημέρες\. Καμία αλλαγή/); assert.equal(await due(), false);
  await add(page, 'Δραχμή'); assert.match(await state(), /12 ημέρες\. 1 αλλαγή/); assert.equal(await due(), false); await age({since: ago(8)}); await page.reload(); assert.equal(await due(), true);
  await page.getByRole('button', {name: 'English'}).click(); assert.match(await state(), /12 days ago\. 1 change since/); assert.deepEqual(await greekLeft(page), ['Λίρα', 'Δραχμή'], 'only the names of the member'); await page.getByRole('button', {name: 'Ελληνικά'}).click();
  await page.locator('#import').setInputFiles({name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text)}); await page.getByText('Εισήχθησαν 1 εγγραφές.').waitFor(); assert.match(await state(), /Καμία αλλαγή/); assert.equal(await due(), false);
  await page.locator('#clear').click(); assert.equal(await notes(), null); assert.equal(await box.isVisible(), false);
  // many records at once are reminded at once
  await page.evaluate(() => localStorage.setItem('coinvault-alpha-v1', JSON.stringify({version: 1, items: Array.from({length: 30}, (_, i) => ({id: 'i' + i, name: 'Ν' + i, category: 'Νομίσματα', cost: 1, value: 2, notes: '', details: {}}))}))); await page.reload(); assert.equal(await due(), true);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}));

test('backup from the home screen application: the share window opens, and closing it is not a backup', () => withPage(async page => {
  await page.addInitScript(() => { navigator.standalone = true; window.shared = []; navigator.canShare = d => d.files?.length === 1; navigator.share = async d => { window.shared.push([d.files[0].name, await d.files[0].text()]); if (window.shared.length === 1) throw new DOMException('', 'AbortError'); }; });
  await page.goto(site.origin + '/app/'); await add(page, 'Λίρα'); await page.locator('#export').click(); await page.getByText('Δεν δημιουργήθηκε αντίγραφο.').waitFor(); assert.match(await page.locator('#backup-state').innerText(), /Δεν υπάρχει γνωστό/);
  await page.locator('#export').click(); await page.getByText('Το αντίγραφο δημιουργήθηκε.').waitFor(); assert.match(await page.locator('#backup-state').innerText(), /σήμερα/);
  const [, [name, text]] = await page.evaluate(() => window.shared); assert.equal(name, 'coinvault-backup.json'); assert.equal(JSON.parse(text).items[0].name, 'Λίρα');
}));

const REPORT_ITEMS = [
  {id: 'a', name: 'Λίρα 1911', category: 'Νομίσματα', cost: 400, value: 480, notes: 'ιδιωτική σημείωση', details: {bought_on: '2024-05-06', bought_from: 'Οίκος Α', buy_costs: 10, quantity: 2, prev_owners: 'Συλλογή Β'}},
  {id: 'b', name: 'Ρολόι', category: 'Ρολόγια', cost: 0, value: 900, notes: '', details: {}},
  {id: 'c', name: 'Δραχμή', category: 'Νομίσματα', cost: 50, value: 60, notes: '', details: {status: 'sold', bought_on: '2024-01-01', sold_on: '2025-02-03', sold_price: 40, sell_costs: 5}},
  {id: 'd', name: 'Στατήρας', category: 'Νομίσματα', cost: 0, value: 5000, notes: '', details: {status: 'wish'}}];
test('reports: gaps lead to the record, the CSV follows the year and the language, the inventory prints alone', () => withPage(async page => {
  const flat = async x => (await page.locator(x).innerText()).replace(/\u00a0/g, ' ');
  await page.goto(site.origin + '/report/'); await page.getByText('Η συλλογή είναι άδεια.').waitFor(); assert.ok(await page.locator('#print').isDisabled()); assert.ok(await page.locator('#ledger').isDisabled());
  await page.evaluate(items => localStorage.setItem('coinvault-alpha-v1', JSON.stringify({version: 1, items})), REPORT_ITEMS); await page.reload(); const before = await stored(page);
  assert.match(await flat('#money'), /Αγορές: 3\s+460,00 €\s+Πωλήσεις, μετά τα έξοδα: 1\s+35,00 €\s+Αποτέλεσμα πωλήσεων, πριν φόρους\s+-15,00 €/); assert.match(await flat('#money-note'), /Αγορές με άγνωστο κόστος: 1\. Δεν μετράνε στο ποσό\. Κινήσεις χωρίς ημερομηνία: 1/); assert.match(await flat('#paper'), /Ρολόι\s+1\s+Άγνωστο\s+900,00 €/); assert.match(await flat('#paper'), /Με άγνωστο κόστος: 1\./);
  await page.locator('#year').selectOption('2025'); assert.match(await flat('#money'), /Αγορές: 0/);
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#ledger').click()]); assert.equal(file.suggestedFilename(), 'collectvista-purchases-sales-2025.csv');
  const csv = await readFile(await file.path(), 'utf8'); assert.equal(csv.split('\r\n').length, 2); assert.match(csv, /"Πώληση";"03\/02\/2025";"Δραχμή";.*"-15,00"/);
  const text = await flat('#paper'); for (const x of ['Ρολόι', 'Λίρα 1911', '410,00 €', '1.380,00 €', 'Οίκος Α', 'Συλλογή Β', 'δεν είναι εκτίμηση ειδικού']) assert.ok(text.includes(x), x); assert.doesNotMatch(text, /Δραχμή|Στατήρας|ιδιωτική σημείωση/);
  await page.locator('#with-cost').uncheck(); await page.locator('#with-origin').uncheck(); await page.locator('#holder').fill('Δοκιμαστικό Όνομα'); await page.locator('#with-notes').check();
  const less = await flat('#paper'); assert.doesNotMatch(less, /410,00|Οίκος Α|Συλλογή Β|Κόστος/); assert.match(less, /Κάτοχος: Δοκιμαστικό Όνομα/); assert.match(less, /ιδιωτική σημείωση/);
  assert.ok(!JSON.stringify(await page.evaluate(() => ({...localStorage}))).includes('Δοκιμαστικό'), 'the name is not kept');
  await page.evaluate(() => { window.print = () => { document.title = 'printed'; }; }); await page.locator('#print').click(); assert.equal(await page.title(), 'printed');
  await page.emulateMedia({media: 'print'}); for (const x of ['.header', '.footer', '#gaps', '#money', '#print']) assert.equal(await page.locator(x).isVisible(), false, x); assert.ok(await page.locator('#paper').isVisible()); await page.emulateMedia({media: 'screen'});
  await page.setViewportSize({width: 375, height: 700}); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await page.setViewportSize({width: 820, height: 1180});
  await page.getByRole('button', {name: 'English'}).click(); assert.match(await flat('#paper'), /Collection inventory/); await page.getByRole('button', {name: 'Ελληνικά'}).click(); assert.equal(await stored(page), before, 'the reports never write the collection');
  await page.getByText('Χωρίς κόστος αγοράς (1)').click(); await page.locator('#gaps details[open]').getByRole('link', {name: 'Ρολόι'}).click();
  await page.waitForURL('**/app/'); assert.equal(await form(page).locator('[name=name]').inputValue(), 'Ρολόι'); await form(page).locator('[name=cost]').fill('700'); await form(page).getByRole('button', {name: 'Αποθήκευση'}).click();
  await page.locator('#export + a').click(); await page.locator('#paper').getByText('Ρολόι').waitFor(); assert.equal(await page.getByText('Χωρίς κόστος αγοράς').count(), 0);
}));

test('reports: the PDF is made on the device, and the home screen application uses the share window instead of printing', () => withPage(async page => {
  const many = [...REPORT_ITEMS, ...Array.from({length: 60}, (_, i) => ({id: 'n' + i, name: 'Γραμματόσημο ' + i, category: 'Γραμματόσημα', cost: 1, value: 2, notes: '', details: {}}))];
  await page.goto(site.origin + '/report/'); await page.evaluate(items => localStorage.setItem('coinvault-alpha-v1', JSON.stringify({version: 1, items})), many); await page.reload();
  assert.ok(await page.locator('#print').isVisible());
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#pdf').click()]); assert.match(file.suggestedFilename(), /^collectvista-inventory-\d{4}-\d\d-\d\d\.pdf$/);
  const text = (await readFile(await file.path())).toString('latin1'); assert.ok(text.startsWith('%PDF-')); assert.ok(Number(text.match(/\/Count (\d+)/)[1]) >= 2, 'more than one page');
  await page.addInitScript(() => { navigator.standalone = true; window.shared = []; navigator.canShare = d => d.files?.length === 1; navigator.share = async d => { window.shared.push([d.files[0].name, d.files[0].type, d.files[0].size]); if (window.shared.length === 3) throw new DOMException('', 'AbortError'); }; });
  await page.reload(); assert.equal(await page.locator('#print').isVisible(), false, 'printing does nothing there'); await page.locator('#pdf').click(); await page.locator('#ledger').click();
  const shared = await page.evaluate(() => window.shared); assert.deepEqual(shared.map(x => x[1].split(';')[0]), ['application/pdf', 'text/csv']); assert.ok(shared.every(x => x[2] > 100));
  await page.locator('#pdf').click(); assert.equal(await page.locator('#report-status').textContent(), '', 'closing the share window is not an error');
}));

test('calculators: auction cost, highest bid and grading scenarios, without keeping anything', () => withPage(async page => {
  const flat = async x => (await page.locator(x).innerText()).replace(/\u00a0/g, ' '), fill = async o => { for (const [k, v] of Object.entries(o)) await page.locator('#' + k).fill(v); };
  await page.goto(site.origin + '/app/'); await page.locator('a[href="/calculators/"]').click(); await page.getByText('Γράψε την τιμή σφυριού.').waitFor(); const kept = await page.evaluate(() => JSON.stringify({...localStorage}));
  await fill({hammer: '1000', premium: '20', platform: '3', vatFees: '24', shipping: '30', limit: '1315.20'});
  assert.match(await flat('#bid-table'), /Προμήθεια οίκου\s+200,00 €/); assert.match(await flat('#bid-table'), /Τελικό κόστος\s+1\.315,20 €/); assert.equal(await flat('#bid-best'), '1.000,00 €');
  await fill({rate: '0.8'}); assert.match(await flat('#bid-table'), /Τελικό κόστος\s+1\.315,20\s+Τελικό κόστος σε ευρώ\s+1\.644,00 €/); assert.equal(await flat('#bid-best'), '1.000,00');
  await fill({limit: '20'}); assert.match(await flat('#bid-best'), /δεν φτάνει/); await fill({premium: '101'}); assert.equal(await flat('#bid-total'), 'Μη έγκυρη εισαγωγή'); assert.equal(await flat('#bid-table'), '');
  await page.locator('#premium').fill(''); await page.locator('#premium').pressSequentially('e'); assert.equal(await flat('#bid-total'), 'Μη έγκυρη εισαγωγή', 'text that is not a number is not zero');
  await fill({now: '100', 'grade-fee': '45', 'grade-post': '15', 'sell-fee': '10', price1: '300', chance1: '25', price2: '150', chance2: '50'});
  assert.equal(await flat('#gain1'), '+120,00 €'); assert.equal(await flat('#gain2'), '-15,00 €'); assert.equal(await flat('#grade-even'), '166,67 €'); assert.equal(await flat('#grade-expected'), '—'); assert.match(await flat('#grade-note'), /άθροισμα 75,00%/);
  await fill({price3: '90', chance3: '25'}); assert.equal(await flat('#grade-expected'), '+5,25 €');
  await page.getByRole('button', {name: 'English'}).click(); assert.equal(await flat('#grade-expected'), '+€5.25'); assert.deepEqual(await greekLeft(page), []); await page.getByRole('button', {name: 'Ελληνικά'}).click();
  await page.setViewportSize({width: 375, height: 700}); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const after = JSON.parse(await page.evaluate(() => JSON.stringify({...localStorage}))); delete after['cv-lang']; assert.deepEqual(after, JSON.parse(kept)); await page.reload(); assert.equal(await page.locator('#hammer').inputValue(), '');
}));

test('estimates: the day is kept with a new amount, old ones show in the reports, and many are confirmed together', () => withPage(async page => {
  const D = [['α', '2020-05-05'], ['β', undefined], ['γ', '2024-01-01']].map(([name, valued_on]) => ({id: name, name, category: 'Νομίσματα', cost: 5, value: 20, notes: '', details: valued_on ? {valued_on} : {}}));
  const dates = async () => Object.fromEntries(JSON.parse(await stored(page)).items.map(x => [x.name, x.details.valued_on]));
  await page.goto(site.origin + '/app/'); const now = await page.evaluate(() => { const t = new Date(); return [t.getFullYear(), t.getMonth() + 1, t.getDate()].map(n => String(n).padStart(2, '0')).join('-'); });
  await page.evaluate(items => localStorage.setItem('coinvault-alpha-v1', JSON.stringify({version: 1, items})), D);
  await page.goto(site.origin + '/report/'); await page.getByText('Εκτίμηση παλιότερη από 12 μήνες (2)').click(); assert.match(await page.locator('#gaps details[open]').innerText(), /α\s*·\s*5\/5\/2020[\s\S]*γ\s*·\s*1\/1\/2024/); await page.getByText('Εκτίμηση χωρίς ημερομηνία (1)').waitFor();
  await page.locator('#stale').selectOption('24'); await page.getByText('Εκτίμηση παλιότερη από 24 μήνες (2)').waitFor(); await page.getByRole('link', {name: 'α', exact: true}).click(); await page.waitForURL('**/app/');
  assert.equal(await form(page).locator('[name=valued_on]').inputValue(), '2020-05-05'); await form(page).locator('[name=value]').fill('25'); await form(page).getByRole('button', {name: 'Αποθήκευση'}).click(); assert.deepEqual(await dates(), {α: now, β: undefined, γ: '2024-01-01'});
  await page.locator('#items article', {has: page.getByRole('heading', {name: 'γ', exact: true})}).getByRole('button', {name: 'Επεξεργασία'}).click(); await form(page).locator('[name=notes]').fill('x'); await form(page).getByRole('button', {name: 'Αποθήκευση'}).click(); assert.equal((await dates()).γ, '2024-01-01', 'another change does not renew the estimate');
  await page.locator('#items article', {has: page.getByRole('heading', {name: 'γ', exact: true})}).getByRole('button', {name: 'Επεξεργασία'}).click(); await form(page).getByRole('button', {name: 'Έλεγξα την αξία σήμερα'}).click(); assert.equal(await form(page).locator('[name=valued_on]').inputValue(), now); await form(page).getByRole('button', {name: 'Ακύρωση'}).click();
  await page.locator('#bulk-toggle').click(); await page.locator('#bulk-all').click(); await page.locator('#bulk-valued').click(); await page.getByText('Η ημερομηνία ελέγχου έγινε σημερινή σε 2 αντικείμενα.').waitFor(); assert.deepEqual(await dates(), {α: now, β: now, γ: now});
  await page.getByRole('button', {name: 'English'}).click(); assert.match(await form(page).innerText(), /Value checked on/);
}));

test('an Excel file is read on the device, like a CSV', () => withPage(async page => {
  await page.goto(site.origin + '/app/'); await page.locator('#csv-box summary').click(); const box = page.locator('#csv-import'), file = box.locator('input[type=file]');
  await file.setInputFiles(fileURLToPath(new URL('../fixtures/spreadsheet.xlsx', import.meta.url))); await box.getByText('3 γραμμές από το φύλλο «Νομίσματα». Τα άλλα φύλλα δεν διαβάζονται.').waitFor();
  await box.locator('select').nth(1).selectOption('unit'); await box.getByRole('button', {name: 'Προεπισκόπηση εισαγωγής'}).click(); await box.getByText(/^Γραμμή 7: /).waitFor(); await box.getByRole('button', {name: 'Προσθήκη νέων αντικειμένων'}).click(); await box.getByText('Προστέθηκαν 4 εγγραφές.').waitFor(); assert.equal(await page.locator('#count').textContent(), '4');
  await file.setInputFiles({name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0])}); await box.getByText(/Αποθήκευσέ το ως \.xlsx ή CSV/).waitFor();
}));

test('a Numista export is recognised: nothing to match or choose, and repeated rows are explained', () => withPage(async page => {
  await page.goto(site.origin + '/app/'); await page.locator('#csv-box summary').click(); const box = page.locator('#csv-import'), row = '"Testland","Testland","Diner (1977-2014)","N# 1","10 Diners","Silver (.925)","31.47","1999","1999","403","31.76","28.8"';
  await box.locator('input[type=file]').setInputFiles({name: 'n.csv', mimeType: 'text/csv', buffer: Buffer.from('"Country","Issuer","Currency","N# number (with link)","Title","Composition","Weight","Year","Gregorian year","Buying price (EUR)","Estimate (EUR)","Weight"\n' + row + '\n' + row)});
  await box.getByText('2 γραμμές CSV. Είναι εξαγωγή της Numista. Οι στήλες αντιστοιχίστηκαν.').waitFor(); await box.getByRole('button', {name: 'Προεπισκόπηση εισαγωγής'}).click(); await box.getByText('1 νέες εγγραφές · 1 πιθανές ομοιότητες · 0 γραμμές με πρόβλημα.').waitFor(); await box.getByText('Οι πιθανές ομοιότητες δεν θα προστεθούν.').waitFor();
  await box.getByLabel('Συμπερίληψη πιθανών διπλοτύπων').check(); await box.getByRole('button', {name: 'Προεπισκόπηση εισαγωγής'}).click(); await box.getByText('2 νέες εγγραφές').waitFor(); await box.getByRole('button', {name: 'Προσθήκη νέων αντικειμένων'}).click(); await box.getByText('Προστέθηκαν 2 εγγραφές.').waitFor();
  const [x] = JSON.parse(await stored(page)).items; assert.deepEqual([x.cost, x.value, x.details], [403, 31.76, {country: 'Testland', year: 1999, metal: 'silver', weight_g: 28.8, purity: 925}]);
}));
