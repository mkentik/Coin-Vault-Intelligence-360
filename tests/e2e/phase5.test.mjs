// Phase 5, part A browser tests: real Chromium against a LOCAL Supabase stack.
import test, {before, after, beforeEach} from 'node:test';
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

async function login(page, user) {
  await go(page, '/account/');
  await page.getByLabel('Email').first().fill(user.email);
  await page.getByLabel('Κωδικός', {exact: true}).fill(PASSWORD);
  await button(page, 'Σύνδεση').click();
  await button(page, 'Αποσύνδεση').waitFor();
}
const shot = (page, name) => process.env.SHOTS && page.screenshot({path: join(process.env.SHOTS, name + '.png'), fullPage: true});
const ipad = {serviceWorkers: 'block', ...devices['iPad (gen 7)']};
const noSideScroll = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
const said = (page, text) => statusHas(page, text, '#market-status');
async function market(user, options = ipad) { const page = await device(options); await login(page, user); await go(page, '/market/'); return page; }
async function enter(page, name) {
  await page.getByLabel('Δημόσιο όνομα').fill(name);
  await page.getByLabel('Συμφωνώ').check();
  await button(page, 'Συμμετοχή στη δοκιμή').click();
  await said(page, 'Το προφίλ αποθηκεύτηκε');
}
async function enterAdmin(a, secret) {
  const admin = await device(ipad);
  await go(admin, '/account/');
  await admin.getByLabel('Email').first().fill(a.email);
  await admin.getByLabel('Κωδικός', {exact: true}).fill(PASSWORD);
  await button(admin, 'Σύνδεση').click();
  await admin.getByLabel('Κωδικός 6 ψηφίων').fill(totp(secret, Date.now() + 30000));
  await button(admin, 'Επιβεβαίωση').click();
  await statusHas(admin, 'Ο κωδικός έγινε δεκτός');
  return admin;
}
beforeEach(() => sql('delete from market.sellers; update market.settings set is_open = true'));

run('closed or signed out, the page only explains', async () => {
  const page = await device(ipad);
  await go(page, '/market/');
  await page.locator('#market').filter({hasText: 'Συνδέσου πρώτα'}).waitFor();
  sql('update market.settings set is_open = false');
  await login(page, await createUser('p5'));
  await go(page, '/marketplace/');
  await page.getByRole('link', {name: 'Κλειστή δοκιμή για μέλη'}).click();
  await page.locator('#closed').waitFor();
  assert.equal(await page.locator('#market form').count(), 0);
});

run('listing, approval by the administrator, offer, message and acceptance work on iPad and phone', async () => {
  const [s, b, a] = [await createUser('p5'), await createUser('p5'), await createUser('p5')];
  await rpc(s, 'set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: 'test'});
  sql(`insert into public.user_roles (user_id, role) values ('${a.id}', 'admin')`);
  const {secret} = await withMfa(a);
  const seller = await market(s);
  await enter(seller, 'Πωλητής Α');
  await seller.getByLabel('Τίτλος').fill('Αρχαίο <img src=x onerror=alert(1)>');
  await seller.getByLabel('Έτος κατασκευής').fill('1973');
  await seller.getByLabel('Τιμή που ζητάς').fill('50');
  await seller.getByLabel('Δηλώνω ότι').check();
  await noSideScroll(seller);
  await button(seller, 'Αποστολή για έλεγχο').click();
  await said(seller, 'στάλθηκε για έλεγχο');
  await seller.locator('#mine').filter({hasText: 'Περιμένει έλεγχο'}).waitFor();

  const buyer = await market(b, {serviceWorkers: 'block', ...devices['Pixel 7']});
  await enter(buyer, 'Αγοραστής Β');
  await buyer.locator('#listings').filter({hasText: 'Δεν υπάρχουν ακόμη'}).waitFor();

  const admin = await enterAdmin(a, secret);
  await go(admin, '/admin/');
  const box = admin.locator('#admin-market');
  await box.filter({hasText: 'Λέξεις που θυμίζουν αρχαίο'}).waitFor();
  await box.getByRole('button', {name: 'Έγκριση', exact: true}).click();
  await admin.getByText('Έλεγξε τις σημάνσεις και τσέκαρε').waitFor();
  await box.getByLabel('Έλεγξα τις σημάνσεις').check();
  await noSideScroll(admin); await shot(admin, 'phase5-admin');
  await box.getByRole('button', {name: 'Έγκριση', exact: true}).click();
  await admin.getByText('Η αγγελία εγκρίθηκε').waitFor();

  await buyer.reload();
  const listing = buyer.locator('#listings article');
  await listing.filter({hasText: 'ΔΟΚΙΜΑΣΤΙΚΗ ΑΓΓΕΛΙΑ'}).waitFor();
  assert.equal(await listing.locator('img').count(), 0); // typed text stays text
  assert.match(await listing.innerText(), /Ταυτότητα: δεν ελέγχθηκε[\s\S]*Κατοχή: δεν αποδείχθηκε[\s\S]*Γνησιότητα: δεν ελέγχθηκε/);
  await noSideScroll(buyer); await shot(buyer, 'phase5-buyer');
  await listing.getByText('Κάνε δοκιμαστική προσφορά').click();
  await listing.getByLabel('Προσφορά (€)').fill('45.50');
  await button(buyer, 'Αποστολή προσφοράς').click();
  await buyer.locator('#conversation').filter({hasText: '45,50'}).waitFor();
  await buyer.getByLabel('Μήνυμα').fill('Καλησπέρα <b>x</b>');
  await button(buyer, 'Αποστολή μηνύματος').click();
  await buyer.locator('.talk').filter({hasText: 'Καλησπέρα <b>x</b>'}).waitFor();

  await seller.reload();
  await seller.locator('#conversations button').click();
  await seller.locator('.talk').filter({hasText: 'Καλησπέρα <b>x</b>'}).waitFor();
  await noSideScroll(seller); await shot(seller, 'phase5-conversation');
  await button(seller, 'Αποδοχή').click();
  await seller.locator('#conversation').filter({hasText: 'Δεκτή'}).waitFor();
  await button(seller, '← Πίσω').click();
  await seller.locator('#mine').filter({hasText: 'Έκλεισε με δεκτή προσφορά'}).waitFor();
  await shot(seller, 'phase5-seller');
  await button(seller, 'Αποχώρηση και διαγραφή των στοιχείων μου').click();
  await said(seller, 'διαγράφηκαν');
  assert.equal(sql('select count(*) from market.listings'), '0');
});

run('an antiquity shows a warning, takes a permit file and is published after the administrator opens it', async () => {
  const [s, b, a] = [await createUser('p5'), await createUser('p5'), await createUser('p5')];
  sql(`insert into public.user_roles (user_id, role) values ('${a.id}', 'admin')`);
  const {secret} = await withMfa(a);
  const seller = await market(s);
  await enter(seller, 'Πωλητής Α');
  await seller.getByLabel('Τίτλος').fill('Δραχμή');
  assert.equal(await seller.locator('#cultural').isVisible(), false);
  await seller.getByLabel('Έτος κατασκευής').fill('-300');
  await seller.locator('#cultural').filter({hasText: 'ΠΡΟΣΟΧΗ'}).waitFor();
  assert.equal(await seller.getByLabel('Ποια χώρα').isVisible(), false);
  await seller.getByLabel('Χώρα προέλευσης').selectOption('greece');
  await seller.getByLabel('Τιμή που ζητάς').fill('50');
  await seller.getByLabel('Δηλώνω ότι').check();
  await noSideScroll(seller); await shot(seller, 'phase5-antiquity-form');
  await button(seller, 'Αποστολή για έλεγχο').click();
  await seller.locator('#mine').filter({hasText: 'ζητά άδεια'}).waitFor();
  const photo = await seller.screenshot();
  await seller.getByLabel('Άδεια κατοχής').setInputFiles({name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a picture')});
  await button(seller, 'Αποστολή εγγράφου').click();
  await said(seller, 'PDF, JPEG ή PNG');
  await seller.getByLabel('Άδεια κατοχής').setInputFiles({name: 'x.png', mimeType: 'image/png', buffer: photo});
  await button(seller, 'Αποστολή εγγράφου').click();
  await seller.locator('#mine').filter({hasText: 'Το έγγραφο στάλθηκε και'}).waitFor();
  await shot(seller, 'phase5-antiquity-mine');

  const admin = await enterAdmin(a, secret);
  await go(admin, '/admin/');
  const box = admin.locator('#admin-market');
  await box.filter({hasText: 'Θέλει άδεια από το ελληνικό κράτος'}).waitFor();
  const [file] = await Promise.all([admin.waitForEvent('download'), box.getByRole('button', {name: 'Άνοιγμα εγγράφου'}).click()]);
  assert.equal(file.suggestedFilename(), 'permit.jpg');
  assert.deepEqual([...(await readFile(await file.path())).subarray(0, 3)], [0xff, 0xd8, 0xff]);
  await box.getByLabel('Έλεγξα τις σημάνσεις').check();
  await box.getByRole('button', {name: 'Έγκριση', exact: true}).click();
  await admin.getByText('Η αγγελία εγκρίθηκε').waitFor();
  const buyer = await market(b, {serviceWorkers: 'block', ...devices['Pixel 7']});
  await enter(buyer, 'Αγοραστής Β');
  await buyer.locator('#listings').filter({hasText: 'ΠΡΟΣΟΧΗ: αρχαίο ή πολιτιστικό αντικείμενο. Προέλευση: Ελλάδα. Ο διαχειριστής είδε έγγραφο'}).waitFor();
  await noSideScroll(buyer);
  assert.equal(sql('select count(*) from market.documents'), '0');
});

run('a foreign antiquity needs the country, and the page works in English', async () => {
  const page = await market(await createUser('p5'));
  await enter(page, 'Γ');
  await page.getByLabel('Τίτλος').fill('Νόμισμα');
  await page.getByLabel('Είναι αρχαίο ή προστατευόμενο').check();
  await page.getByLabel('Χώρα προέλευσης').selectOption('foreign');
  await page.getByLabel('Ποια χώρα').fill('Ιταλία');
  await page.getByLabel('Τιμή που ζητάς').fill('50');
  await page.getByLabel('Δηλώνω ότι').check();
  await button(page, 'Αποστολή για έλεγχο').click();
  await page.locator('#mine').filter({hasText: 'Προέλευση: Ιταλία'}).waitFor();
  assert.equal(await page.getByLabel('Άδεια κατοχής').count(), 0); // only when the administrator asks
  await page.evaluate(() => localStorage.setItem('cv-lang', 'en'));
  await page.reload();
  await page.getByRole('heading', {name: 'New test listing'}).waitFor();
  assert.ok(!/[Α-Ωα-ω]{3,}/.test((await page.locator('#sell').innerText())), 'no Greek left');
});
