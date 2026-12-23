// Phase 4 browser tests: real Chromium against a LOCAL Supabase stack.
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile, cp, mkdtemp, rm, writeFile, readdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join, extname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {API, PUBLISHABLE, PASSWORD, DB_URL, createUser, rpc, totp, withMfa} from '../helpers/stack.mjs';

const {chromium, devices} = createRequire(import.meta.url)('playwright');
const REPO = resolve(fileURLToPath(import.meta.url), '../../..');
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain'};
const sql = q => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atc', q], {encoding: 'utf8'}).trim();

let browser, server, origin, dir;
before(async () => {
  // A copy of the site, built with the local stack's public values.
  dir = await mkdtemp(join(tmpdir(), 'cv-'));
  await cp(join(REPO, 'public'), join(dir, 'public'), {recursive: true});
  await writeFile(join(dir, 'config.json'), JSON.stringify({url: API, publishableKey: PUBLISHABLE, ai: true, market: true}));
  execFileSync('python3', [join(REPO, 'scripts/build.py')], {env: {...process.env, COINVAULT_OUT: join(dir, 'public'), COINVAULT_CONFIG: join(dir, 'config.json')}});
  const root = join(dir, 'public');
  const headers = Object.fromEntries((await readFile(join(root, '_headers'), 'utf8')).split('\n').slice(1)
    .filter(l => l.includes(':')).map(l => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
  server = createServer(async (req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    try { const body = await readFile(join(root, path)); res.writeHead(200, {...headers, 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream'}); res.end(body); }
    catch { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser.close(); server.closeAllConnections(); server.close(); await rm(dir, {recursive: true, force: true}); });

const contexts = [];
async function device(options = {serviceWorkers: 'block'}) {
  const context = await browser.newContext({locale: 'el-GR', acceptDownloads: true, ...options});
  const problems = [];
  context.on('weberror', e => problems.push(String(e.error())));
  context.on('request', r => { const u = r.url(); if (/^https?:/.test(u) && !u.startsWith('http://127.0.0.1')) problems.push('external ' + u); });
  context.on('console', m => { if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  contexts.push({context, problems});
  return page;
}
function run(name, fn) {
  test(name, {timeout: 120000}, async () => {
    try { await fn(); for (const c of contexts) assert.deepEqual(c.problems, []); }
    finally { while (contexts.length) await contexts.pop().context.close(); }
  });
}

const go = (page, path) => page.goto(origin + path);
const statusHas = (page, text, id = '#account-status') => page.locator(id).filter({hasText: text}).waitFor({timeout: 15000});
const button = (page, name) => page.getByRole('button', {name, exact: true});

// Phase 4: prices typed by the user, the estimate, saved valuations and the source registry.
async function login(page, user) {
  await go(page, '/account/');
  await page.getByLabel('Email').first().fill(user.email);
  await page.getByLabel('Κωδικός', {exact: true}).fill(PASSWORD);
  await button(page, 'Σύνδεση').click();
  await button(page, 'Αποσύνδεση').waitFor();
}
const shot = (page, name) => process.env.SHOTS && page.screenshot({path: join(process.env.SHOTS, name + '.png'), fullPage: true});
const ipad = {serviceWorkers: 'block', ...devices['iPad (gen 7)']};
const daysAgo = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const change = (o = {}) => ({id: 'coin-1', base: 0, deleted: false, name: 'Δραχμή 1901', category: 'Νομίσματα', cost_cents: 1000, value_cents: 2000, notes: '', ...o});
async function member(items = [change()]) {
  const u = await createUser('p4');
  await rpc(u, 'set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: 'test'});
  if (items.length) assert.ok((await rpc(u, 'sync_vault', {p_changes: items})).ok);
  return u;
}
async function price(page, {kind = 'sold', amount, source, date = daysAgo(20), currency = 'EUR'}) {
  await page.getByLabel('Είδος τιμής').selectOption(kind);
  await page.getByLabel('Ποσό', {exact: true}).fill(String(amount));
  await page.getByLabel('Νόμισμα συναλλαγής').selectOption(currency);
  await page.getByLabel('Ημερομηνία πώλησης ή ελέγχου').fill(date);
  await page.getByLabel('Όνομα πηγής').fill(source);
  await page.getByLabel('Κατάσταση σε σχέση με το δικό σου').selectOption('same');
  await button(page, 'Αποθήκευση τιμής').click();
  await page.locator('#prices').filter({hasText: source}).waitFor();
}
const noSideScroll = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');

run('a visitor sees no prices, and a member without synced items gets directions', async () => {
  const page = await device(ipad);
  await go(page, '/valuation/');
  await page.locator('#valuation').filter({hasText: 'Συνδέσου πρώτα'}).waitFor();
  await login(page, await member([]));
  await go(page, '/valuation/');
  await page.locator('#valuation').filter({hasText: 'Δεν υπάρχουν αντικείμενα στο cloud'}).waitFor();
});

run('three sales give an estimate, asking prices stay apart, and the user may use the middle price', async () => {
  const user = await member();
  const page = await device(ipad);
  await login(page, user);
  await go(page, '/valuation/');
  await page.locator('#estimate').filter({hasText: 'Δεν υπάρχουν αρκετά στοιχεία'}).waitFor();
  await price(page, {amount: 100, source: 'Οίκος Α'});
  await price(page, {amount: '120.50', source: 'Οίκος Β'});
  await page.locator('#estimate').filter({hasText: '2 από 3'}).waitFor();
  await price(page, {amount: 140, source: 'Οίκος Γ'});
  await price(page, {kind: 'asking', amount: 900, source: 'Αγγελία Δ'});
  await page.locator('#estimate').filter({hasText: '120,50'}).waitFor();
  assert.ok(!(await page.locator('#estimate').innerText()).includes('900'));
  assert.match(await page.locator('#asking').innerText(), /900,00/);
  await noSideScroll(page);
  await button(page, 'Αποθήκευση αποτίμησης').click();
  await page.locator('#revisions').filter({hasText: '120,50'}).waitFor();
  await shot(page, 'phase4-valuation');
  // This device has not linked the collection, so nothing local is written.
  await button(page, 'Χρήση ως εκτίμηση στη συλλογή').click();
  await statusHas(page, 'δεν έχει συνδεθεί ακόμα', '#valuation-status');
  assert.equal(await page.evaluate(() => localStorage.getItem('coinvault-alpha-v1')), null);
  await go(page, '/account/');
  await button(page, 'Σύνδεση και συγχρονισμός').click();
  await page.waitForFunction(() => (localStorage.getItem('coinvault-alpha-v1') ?? '').includes('Δραχμή'));
  await go(page, '/valuation/');
  await button(page, 'Χρήση ως εκτίμηση στη συλλογή').click();
  await statusHas(page, 'Η εκτίμηση της συλλογής άλλαξε', '#valuation-status');
  assert.equal(sql(`select value_cents from public.vault_items where user_id = '${user.id}'`), '12050');
});

run('a hammer price in dollars shows what is missing, can be corrected and deleted', async () => {
  const page = await device(ipad);
  await login(page, await member());
  await go(page, '/valuation/');
  await page.getByLabel('Τι περιλαμβάνει η τιμή').selectOption('hammer');
  await price(page, {amount: 110, source: 'US Auction', currency: 'USD'});
  await page.locator('#prices').filter({hasText: 'Λείπει η προμήθεια αγοραστή'}).waitFor();
  await page.locator('#prices').getByRole('button', {name: 'Διόρθωση'}).click();
  await page.getByLabel('Προμήθεια αγοραστή (%)').fill('20');
  await page.getByLabel('Ισοτιμία: πόσες μονάδες δίνει 1 €').fill('1.1');
  await page.getByLabel('Ημερομηνία ισοτιμίας').fill(daysAgo(20));
  await button(page, 'Αποθήκευση τιμής').click();
  await page.locator('#prices').filter({hasText: '120,00'}).waitFor();
  assert.equal(await page.locator('#prices article').count(), 1);
  await page.locator('#prices').getByRole('button', {name: 'Διαγραφή'}).click();
  await page.locator('#prices').filter({hasText: 'Δεν έχεις γράψει τιμές'}).waitFor();
});

run('typed text is shown as text, and the page works in English on a phone', async () => {
  const page = await device({serviceWorkers: 'block', ...devices['Pixel 7']});
  await login(page, await member([change({name: '<img src=x onerror=alert(1)>'})]));
  await go(page, '/valuation/');
  await price(page, {amount: 10, source: '<script>alert(1)</script>'});
  assert.equal(await page.locator('#valuation img, #valuation script').count(), 0);
  await page.evaluate(() => localStorage.setItem('cv-lang', 'en'));
  await go(page, '/valuation/');
  await page.locator('#estimate').filter({hasText: 'Not enough evidence'}).waitFor();
  assert.doesNotMatch(await page.locator('#valuation').innerText(), /[Α-Ωα-ω]{3}/);
  await noSideScroll(page);
});

run('only the administrator sees the source registry and an unlicensed source stays blocked', async () => {
  const boss = await createUser('boss4');
  sql(`insert into public.user_roles(user_id, role) values ('${boss.id}', 'admin')`);
  const {secret} = await withMfa(boss);
  const page = await device(ipad);
  await login(page, boss);
  await page.getByLabel('Κωδικός 6 ψηφίων').fill(totp(secret, Date.now() + 30000));
  await button(page, 'Επιβεβαίωση').click();
  await statusHas(page, 'Ο κωδικός έγινε δεκτός');
  await go(page, '/admin/');
  const box = page.locator('#admin-sources');
  await box.getByLabel('Όνομα πηγής').fill('Δοκιμή πηγής');
  await box.getByLabel('Διεύθυνση (https)').fill('https://example.org/');
  await box.getByLabel('Άδεια χρήσης').fill('Δεν έχει δοθεί');
  await box.getByRole('button', {name: 'Αποθήκευση πηγής'}).click();
  await box.filter({hasText: 'Δοκιμή πηγής'}).filter({hasText: 'Δεν επιτρέπεται η χρήση'}).waitFor();
  await noSideScroll(page);
  await shot(page, 'phase4-sources');
  sql("delete from valuation.sources where name = 'Δοκιμή πηγής'");
});
