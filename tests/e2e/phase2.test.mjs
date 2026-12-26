// Phase 2 browser tests: real Chromium against a LOCAL Supabase stack.
//   eval "$(scripts/test-env.sh)"; node --test tests/e2e/phase2.test.mjs
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile, cp, mkdtemp, rm, writeFile, readdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join, extname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {API, PUBLISHABLE, PASSWORD, DB_URL, createUser, signIn, rpc, totp, auth, withMfa} from '../helpers/stack.mjs';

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
const names = async page => (await page.locator('#items h3').allTextContents()).sort();
const stored = (page, key = 'coinvault-alpha-v1') => page.evaluate(k => localStorage.getItem(k), key);
async function add(page, name) {
  await page.locator('#item-form').getByLabel('Όνομα').fill(name);
  await page.locator('#item-form').getByRole('button', {name: 'Αποθήκευση'}).click();
}
async function login(page, user) {
  await go(page, '/account/');
  await page.getByLabel('Email').first().fill(user.email);
  await page.getByLabel('Κωδικός', {exact: true}).fill(PASSWORD);
  await button(page, 'Σύνδεση').click();
  await button(page, 'Αποσύνδεση').waitFor();
}
async function connect(page, user) {
  await login(page, user);
  const agree = button(page, 'Ενεργοποίηση συγχρονισμού');
  const linkButton = button(page, 'Σύνδεση και συγχρονισμός');
  await agree.or(linkButton).waitFor();
  if (await agree.isVisible()) await agree.click();
  await linkButton.click();
  await statusHas(page, 'Ο συγχρονισμός ολοκληρώθηκε');
}
async function syncNow(page) {
  await go(page, '/account/');
  await button(page, 'Συγχρονισμός τώρα').click();
  await statusHas(page, 'Ο συγχρονισμός ολοκληρώθηκε');
}
const cloud = async user => (await rpc(await signIn(user.email), 'export_my_data')).data.vault_items.map(i => i.name).sort();
// Waits for the server itself: the status line can still show the previous sync.
async function cloudBecomes(user, expected) {
  let got;
  for (let i = 0; i < 40; i++) { got = await cloud(user); if (String(got) === String(expected)) return; await new Promise(r => setTimeout(r, 250)); }
  assert.deepEqual(got, expected);
}
const rename = async (page, from, to) => {
  await page.locator('#items article').filter({hasText: from}).getByRole('button', {name: 'Επεξεργασία'}).click();
  await page.locator('#item-form').getByLabel('Όνομα').fill(to);
  await page.locator('#item-form').getByRole('button', {name: 'Αποθήκευση'}).click();
};

run('an existing local collection moves to the cloud without losing anything', async () => {
  const user = await createUser('mig'), page = await device();
  await go(page, '/app/'); await add(page, 'Παλιό νόμισμα'); await add(page, 'Δεύτερο');
  const beforeText = await stored(page);
  await login(page, user);
  await button(page, 'Ενεργοποίηση συγχρονισμού').click();
  await page.getByText('υπάρχουν 2 αντικείμενα').waitFor();
  assert.deepEqual(await cloud(user), [], 'nothing is uploaded before the user says so');
  await button(page, 'Σύνδεση και συγχρονισμός').click();
  await statusHas(page, 'Ο συγχρονισμός ολοκληρώθηκε');
  assert.deepEqual(await cloud(user), ['Δεύτερο', 'Παλιό νόμισμα']);
  assert.equal(JSON.parse(await stored(page, 'coinvault-premigration-v1')).items.length, 2);
  assert.equal(JSON.parse(await stored(page)).items.length, JSON.parse(beforeText).items.length);
});

run('two devices: add, edit and delete travel both ways; a cleared device downloads again', async () => {
  const user = await createUser('two'), a = await device(), b = await device();
  await go(a, '/app/'); await add(a, 'Από Α');
  await connect(a, user); await connect(b, user);
  await go(b, '/app/'); assert.deepEqual(await names(b), ['Από Α']);
  await add(b, 'Από Β'); await cloudBecomes(user, ['Από Α', 'Από Β']);
  await go(a, '/app/'); await a.locator('#items h3', {hasText: 'Από Β'}).waitFor();
  await rename(a, 'Από Α', 'Νέο όνομα'); await cloudBecomes(user, ['Από Β', 'Νέο όνομα']);
  await a.locator('#items article').filter({hasText: 'Από Β'}).getByRole('button', {name: 'Διαγραφή'}).click();
  await syncNow(a); await syncNow(b);
  await go(b, '/app/'); assert.deepEqual(await names(b), ['Νέο όνομα']);
  await b.getByRole('button', {name: 'Διαγραφή τοπικών δεδομένων'}).click();
  await syncNow(b);
  assert.deepEqual(await cloud(user), ['Νέο όνομα'], 'clearing a device never deletes the cloud copy');
  await go(b, '/app/'); assert.deepEqual(await names(b), ['Νέο όνομα']);
});

run('offline work is kept and sent when the connection returns', async () => {
  const user = await createUser('off'), page = await device({serviceWorkers: 'allow'});
  await connect(page, user);
  await go(page, '/app/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.context().setOffline(true);
  await page.reload();
  await add(page, 'Χωρίς δίκτυο');
  await statusHas(page, 'Χωρίς σύνδεση', '#cloud-status');
  await go(page, '/account/');
  await page.getByText('Η συλλογή δουλεύει κανονικά στη συσκευή').waitFor();
  await go(page, '/app/');
  assert.deepEqual(await names(page), ['Χωρίς δίκτυο']);
  assert.deepEqual(await cloud(user), []);
  await page.context().setOffline(false);
  await statusHas(page, 'Ο συγχρονισμός ολοκληρώθηκε', '#cloud-status');
  assert.deepEqual(await cloud(user), ['Χωρίς δίκτυο']);
});

run('a conflict is shown and the user can keep both versions', async () => {
  const user = await createUser('conf'), a = await device(), b = await device();
  await go(a, '/app/'); await add(a, 'Λίρα');
  await connect(a, user); await connect(b, user);
  await go(a, '/app/'); await go(b, '/app/');
  await a.context().setOffline(true); await b.context().setOffline(true);
  await rename(a, 'Λίρα', 'Λίρα Α'); await rename(b, 'Λίρα', 'Λίρα Β');
  await a.context().setOffline(false);
  await statusHas(a, 'Ο συγχρονισμός ολοκληρώθηκε', '#cloud-status');
  await b.context().setOffline(false);
  await statusHas(b, 'συγκρούσεις περιμένουν', '#cloud-status');
  assert.deepEqual(await names(b), ['Λίρα Β'], 'nothing is overwritten before the choice');
  await go(b, '/account/');
  await button(b, 'Κράτα και τα δύο').click();
  await statusHas(b, 'Ο συγχρονισμός ολοκληρώθηκε');
  await b.getByText('Συγκρούσεις', {exact: true}).waitFor({state: 'detached'});
  assert.deepEqual(await cloud(user), ['Λίρα Α', 'Λίρα Β']);
});

run('a second account on the same device cannot see or receive the first account data', async () => {
  const first = await createUser('first'), second = await createUser('second'), page = await device();
  await go(page, '/app/'); await add(page, 'Ιδιωτικό του πρώτου');
  await connect(page, first);
  page.removeAllListeners('dialog'); page.on('dialog', d => d.dismiss()); // keep the local copy on sign-out
  await button(page, 'Αποσύνδεση').click();
  await button(page, 'Σύνδεση').waitFor();
  page.removeAllListeners('dialog'); page.on('dialog', d => d.accept());
  await login(page, second);
  await button(page, 'Ενεργοποίηση συγχρονισμού').or(page.getByText('συλλογή άλλου λογαριασμού')).first().waitFor();
  await page.getByText('συλλογή άλλου λογαριασμού').waitFor();
  await go(page, '/app/'); await statusHas(page, 'άλλου λογαριασμού', '#cloud-status');
  assert.deepEqual(await cloud(second), []);
  const other = await device();
  await login(other, second);
  await go(other, '/app/'); assert.deepEqual(await names(other), []);
});

run('sign out can remove the local copy; export and account deletion work', async () => {
  const user = await createUser('exp'), page = await device();
  await go(page, '/app/'); await page.locator('#item-form [name=value]').fill('5'); await add(page, 'Για εξαγωγή');
  assert.ok(await stored(page, 'collectvista-history-v1'), 'the value history started');
  await connect(page, user);
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Εξαγωγή όλων των δεδομένων λογαριασμού').click()]);
  const data = JSON.parse(await readFile(await file.path(), 'utf8'));
  assert.equal(data.vault_items[0].name, 'Για εξαγωγή'); assert.equal(data.account.email, user.email);
  await button(page, 'Αποσύνδεση').click();
  await button(page, 'Σύνδεση').waitFor();
  assert.equal(await stored(page), null);
  assert.equal(await stored(page, 'collectvista-history-v1'), null, 'the next person on this device does not see it');
  assert.equal(await stored(page, 'coinvault-auth-v1'), null);
  await connect(page, user);
  await go(page, '/app/'); assert.deepEqual(await names(page), ['Για εξαγωγή'], 'restored from the cloud');
  await go(page, '/account/');
  await page.getByLabel('Για διαγραφή λογαριασμού').fill('DELETE');
  await button(page, 'Διαγραφή λογαριασμού').click();
  await statusHas(page, 'Ο λογαριασμός διαγράφηκε');
  await assert.rejects(signIn(user.email));
  assert.ok(await stored(page), 'the device keeps its copy');
});

run('the account is free: no plan, credit, trial, price or payment control', async () => {
  const user = await createUser('free'), page = await device();
  await login(page, user);
  await page.getByText('Όλοι οι λογαριασμοί έχουν τα ίδια δωρεάν εργαλεία.').waitFor();
  assert.doesNotMatch(await page.locator('main').innerText(), /credits|Discovery|Starter|Dealer|τον μήνα|€/i);
  if (process.env.SHOTS) await page.screenshot({path: process.env.SHOTS + '/community-account.png', fullPage: true});
  assert.equal(await page.getByRole('button', {name: /αγορά|πληρωμ|συνδρομή|ενεργοποίηση Disc/i}).count(), 0);
});

run('admin page: refused to a normal user, works for an admin after TOTP', async () => {
  const normal = await createUser('plain'), boss = await createUser('boss'), page = await device(), admin = await device();
  await login(page, normal);
  await go(page, '/admin/'); await page.getByText('Η σελίδα είναι μόνο για διαχειριστή').waitFor();
  assert.equal(await page.getByText(boss.email).count(), 0);

  sql(`insert into public.user_roles(user_id, role) values ('${boss.id}', 'admin')`);
  await login(admin, boss);
  await button(admin, 'Ενεργοποίηση δεύτερου παράγοντα').click();
  const secret = (await admin.getByText('Κλειδί: ').textContent()).replace('Κλειδί: ', '');
  await admin.getByLabel('Κωδικός 6 ψηφίων').fill(totp(secret));
  await button(admin, 'Επιβεβαίωση').click();
  await admin.getByText('Ο δεύτερος παράγοντας (κωδικός από εφαρμογή) είναι ενεργός.').waitFor();
  await go(admin, '/admin/');
  await admin.getByText('Η δημόσια εγγραφή είναι κλειστή.').waitFor();
  const row = admin.locator('article').filter({hasText: normal.email});
  await row.getByRole('button', {name: 'Αναστολή'}).waitFor();
  assert.doesNotMatch(await admin.locator('main').innerText(), /credits|Discovery|Starter|πλάνο/i);
});

run('iPad: account, app and admin pages fit and every control has a name', async () => {
  const user = await createUser('ipad'), ipad = devices['iPad (gen 7)'];
  for (const viewport of [ipad.viewport, {width: ipad.viewport.height, height: ipad.viewport.width}, {width: 375, height: 700}]) {
    const page = await device({...ipad, viewport, serviceWorkers: 'block'});
    await login(page, user);
    await page.getByRole('heading', {name: 'Ασφάλεια'}).waitFor();
    for (const path of ['/account/', '/app/', '/admin/']) {
      await go(page, path); await page.waitForLoadState('networkidle');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path + ' overflows at ' + viewport.width);
      const unnamed = await page.evaluate(() => [...document.querySelectorAll('input,select,textarea,button')]
        .filter(n => !(n.labels?.length || n.getAttribute('aria-label') || n.textContent.trim())).map(n => n.outerHTML));
      assert.deepEqual(unnamed, [], path);
    }
  }
});

const greekLeft = page => page.evaluate(() => [document.title, document.body.innerText,
  ...[...document.querySelectorAll('[aria-label], option')].map(e => e.getAttribute('aria-label') ?? e.textContent)]
  .join('\n').split('\n').filter(l => /[\u0370-\u03ff\u1f00-\u1fff]/.test(l) && l.trim() !== 'Ελληνικά'));

run('a bar with its details reaches a second device; a difference only in details is a visible conflict', async () => {
  const user = await createUser('bar'), a = await device(), b = await device();
  const bar = page => page.locator('#item-form');
  await go(a, '/app/');
  await bar(a).getByLabel('Κατηγορία').selectOption('Μπάρες');
  await bar(a).locator('[name=metal]').selectOption('rhodium');
  await bar(a).locator('[name=bar_type]').selectOption('art');
  await bar(a).locator('[name=serial]').fill('R-1');
  await add(a, 'Bar one');
  await connect(a, user); await connect(b, user);
  await go(b, '/app/');
  await b.locator('#items article', {hasText: 'Ρόδιο'}).getByText('R-1').waitFor();
  await go(a, '/app/');
  await a.context().setOffline(true); await b.context().setOffline(true);
  const serial = async (page, value) => {
    await page.locator('#items article').getByRole('button', {name: 'Επεξεργασία'}).click();
    await bar(page).locator('[name=serial]').fill(value);
    await bar(page).getByRole('button', {name: 'Αποθήκευση'}).click();
  };
  await serial(a, 'FROM-A'); await serial(b, 'FROM-B');
  await a.context().setOffline(false);
  await statusHas(a, 'Ο συγχρονισμός ολοκληρώθηκε', '#cloud-status');
  await b.context().setOffline(false);
  await statusHas(b, 'συγκρούσεις περιμένουν', '#cloud-status');
  await go(b, '/account/');
  await b.getByText(/Σε αυτή τη συσκευή: .*FROM-B/).waitFor();
  await b.getByText(/Στο cloud: .*FROM-A/).waitFor();
  await button(b, 'English').click();
  await b.getByText(/In the cloud: .*Rhodium.*FROM-A/).waitFor();
  assert.deepEqual(await greekLeft(b), [], 'account page with a conflict');
  await button(b, 'Keep the device copy').click();
  await b.getByRole('status').filter({hasText: 'Sync complete'}).first().waitFor();
  const [item] = (await rpc(await signIn(user.email), 'export_my_data')).data.vault_items;
  assert.deepEqual(item.details, {metal: 'rhodium', serial: 'FROM-B', bar_type: 'art'});
});

run('a sale with its purchase details reaches a second device, a backup and the conflict page', async () => {
  const user = await createUser('sale'), a = await device(), b = await device(), f = page => page.locator('#item-form');
  const details = {tags: 'δώρο', status: 'sold', quantity: 2, bought_on: '2024-05-06', buy_costs: 5, sold_price: 180.5};
  await go(a, '/app/'); await f(a).getByText('Αγορά, ποσότητα και ετικέτες').click(); await f(a).getByLabel('Λίστα').selectOption('sold');
  for (const k of ['tags', 'quantity', 'bought_on', 'buy_costs', 'sold_price']) await f(a).locator(`[name=${k}]`).fill(String(details[k]));
  await f(a).getByLabel('Πόσα πουλήθηκαν').fill('2'); await add(a, 'Λίρα'); await connect(a, user); await connect(b, user);
  await go(b, '/app/'); await b.locator('#filter-state').selectOption('sold'); await b.locator('#items article', {hasText: '180,50'}).getByText('6/5/2024').waitFor(); assert.deepEqual(JSON.parse(await stored(b)).items[0].details, details);
  const file = b.waitForEvent('download'); await button(b, 'Εξαγωγή JSON').click(); assert.deepEqual(JSON.parse(await readFile(await (await file).path(), 'utf8')).items[0].details, details);
  await go(a, '/app/'); await a.context().setOffline(true); await b.context().setOffline(true);
  for (const [page, price] of [[a, '190'], [b, '200']]) { await page.locator('#filter-state').selectOption('sold'); await page.locator('#items article').getByRole('button', {name: 'Επεξεργασία'}).click(); await f(page).locator('[name=sold_price]').fill(price); await f(page).getByRole('button', {name: 'Αποθήκευση'}).click(); }
  await a.context().setOffline(false); await statusHas(a, 'Ο συγχρονισμός ολοκληρώθηκε', '#cloud-status'); await b.context().setOffline(false); await statusHas(b, 'συγκρούσεις περιμένουν', '#cloud-status');
  await go(b, '/account/'); await b.getByText(/Σε αυτή τη συσκευή: .*Πουλήθηκε για \(€\): 200/).waitFor(); await b.getByText(/Στο cloud: .*Πουλήθηκε για \(€\): 190/).waitFor();
});

run('signed in, the account and admin pages have no Greek left in English', async () => {
  const boss = await createUser('boss-en'), page = await device();
  sql(`insert into public.user_roles(user_id, role) values ('${boss.id}', 'admin')`);
  await login(page, boss);
  await button(page, 'English').click();
  await page.getByText('All accounts have the same free tools.').waitFor();
  assert.deepEqual(await greekLeft(page), [], 'account');
  await button(page, 'Turn on the second factor').click();
  const secret = (await page.getByText('Key: ').textContent()).replace('Key: ', '');
  await page.getByLabel('6 digit code').fill(totp(secret));
  await button(page, 'Confirm').click();
  await page.getByText('The second factor (a code from an app) is active.').waitFor();
  await go(page, '/admin/');
  await page.getByText('Public sign-up is closed.').waitFor();
  assert.deepEqual(await greekLeft(page), [], 'admin');
});

run('no secret key is present in any published file', async () => {
  for (const root of [join(dir, 'public'), join(REPO, 'public')])
    for (const f of await readdir(root, {recursive: true, withFileTypes: true})) {
      if (!f.isFile()) continue;
      const text = await readFile(join(f.parentPath, f.name), 'latin1');
      assert.ok(!/sb_secret_[A-Za-z0-9_]{8}|service_role"|eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZS/.test(text), f.name);
    }
});

run('a session ended by a second factor elsewhere returns to the sign-in form', async () => {
  const user = await withMfa(await createUser('mfa-two-devices'));
  const page = await device();
  await login(page, user);                       // this device has only the password so far
  await page.getByLabel('Κωδικός 6 ψηφίων').waitFor();
  // Another device signs in and passes the second factor. Auth then ends the password-only sessions.
  const other = await signIn(user.email);
  const factor = (await auth('user', {token: other.token})).data.factors[0].id;
  const challenge = await auth(`factors/${factor}/challenge`, {method: 'POST', token: other.token});
  const verified = await auth(`factors/${factor}/verify`, {method: 'POST', token: other.token,
    body: {challenge_id: challenge.data.id, code: totp(user.secret)}});
  assert.equal(verified.status, 200);

  await page.getByLabel('Κωδικός 6 ψηφίων').fill(totp(user.secret));
  await button(page, 'Επιβεβαίωση').click();
  await statusHas(page, 'Η σύνδεση έληξε. Συνδέσου ξανά.');
  await button(page, 'Σύνδεση').waitFor();
});

// ---------- password reset, with the local mail catcher ----------
async function resetLink(email) {
  const MAIL = 'http://127.0.0.1:54324/api/v1';
  for (let i = 0; i < 50; i++) {
    const found = await (await fetch(`${MAIL}/search?query=${encodeURIComponent('to:' + email)}`)).json();
    if (found.messages?.length) {
      const mail = await (await fetch(`${MAIL}/message/${found.messages[0].ID}`)).json();
      return mail.Text.match(/https?:\/\/[^\s)]+\/auth\/v1\/verify[^\s)]+/)[0];
    }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('no reset email');
}
async function askReset(page, email) {
  await go(page, '/account/');
  await page.getByLabel('Email').first().fill(email);
  await button(page, 'Ξέχασα τον κωδικό').click();
  await statusHas(page, 'θα λάβεις σύνδεσμο');
  return resetLink(email);
}
const NEW_PASSWORD = 'another-long-password-42';

run('forgotten password: the email link sets a new one and does not sign the browser in', async () => {
  const user = await createUser('reset');
  const link = await askReset(await device(), user.email);
  const page = await device();                              // the mail app can open another browser
  await page.goto(link);
  await page.getByText(user.email).waitFor();
  assert.equal(new URL(page.url()).hash, '', 'tokens are removed from the address bar');
  assert.equal(await stored(page, 'coinvault-auth-v1'), null);
  await page.getByLabel('Νέος κωδικός (τουλάχιστον 12 χαρακτήρες)').fill(NEW_PASSWORD);
  await button(page, 'Αποθήκευση νέου κωδικού').click();
  await statusHas(page, 'Ο κωδικός άλλαξε');
  await assert.rejects(signIn(user.email));
  await signIn(user.email, NEW_PASSWORD);
  await page.goto(link);                                    // a link works once
  await statusHas(page, 'Ο σύνδεσμος έληξε ή χρησιμοποιήθηκε ήδη');
});

run('forgotten password with a second factor needs the code as well', async () => {
  const user = await withMfa(await createUser('reset-mfa'));
  const page = await device();
  await page.goto(await askReset(page, user.email));
  await page.getByLabel('Νέος κωδικός (τουλάχιστον 12 χαρακτήρες)').fill(NEW_PASSWORD);
  await page.getByLabel('Κωδικός 6 ψηφίων').fill(totp(user.secret));
  await button(page, 'Αποθήκευση νέου κωδικού').click();
  await statusHas(page, 'Ο κωδικός άλλαξε');
  await signIn(user.email, NEW_PASSWORD);
});

run('a device signed in before the second factor was added returns to the sign-in form', async () => {
  const user = await createUser('mfa-later');
  const page = await device();
  await login(page, user);
  await withMfa(await signIn(user.email).then(s => ({...user, ...s})));
  await page.reload();
  await button(page, 'Σύνδεση').waitFor({timeout: 15000});
  await statusHas(page, 'Η σύνδεση έληξε. Συνδέσου ξανά.');
});

run('a CSV import into a linked collection: the cloud is read first, a backup is required, everything reaches the account', async () => {
  const user = await createUser('csv'), a = await device(), b = await device(), box = a.locator('#csv-import'), addNew = box.getByRole('button', {name: 'Προσθήκη νέων αντικειμένων'}), copy = box.getByRole('button', {name: 'Λήψη αντιγράφου JSON πριν την προσθήκη'});
  await go(a, '/app/'); await add(a, 'Υπάρχει'); await connect(a, user); await connect(b, user);
  const choose = async () => {
    if (!await box.isVisible()) await a.locator('#csv-box summary').click();
    await box.locator('input[type=file]').setInputFiles({name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('Title,Cost,Value\nΑπό Β,1,2\nΝέο 1,3,4\nΝέο 2,5,6')}); await box.getByText('3 γραμμές CSV.').waitFor();
    await box.locator('select').nth(1).selectOption('unit'); await box.getByRole('button', {name: 'Προεπισκόπηση εισαγωγής'}).click();
  };
  await go(a, '/app/'); await statusHas(a, 'Ο συγχρονισμός ολοκληρώθηκε', '#cloud-status');
  await go(b, '/app/'); await add(b, 'Από Β'); await cloudBecomes(user, ['Από Β', 'Υπάρχει']); // this device has not seen it yet
  await a.context().setOffline(true); await choose(); await box.getByText('Πρώτα πρέπει να ολοκληρωθεί ο συγχρονισμός.').waitFor(); assert.ok(await addNew.isDisabled());
  await a.context().setOffline(false); await choose(); await box.getByText('2 νέες εγγραφές · 1 πιθανές ομοιότητες').waitFor();
  assert.ok(await addNew.isDisabled(), 'closed until the backup is downloaded');
  const [file] = await Promise.all([a.waitForEvent('download'), copy.click()]); assert.equal(JSON.parse(await readFile(await file.path(), 'utf8')).items.length, 2);
  await addNew.click(); await box.getByText('Προστέθηκαν 2 εγγραφές.').waitFor();
  await cloudBecomes(user, ['Από Β', 'Νέο 1', 'Νέο 2', 'Υπάρχει']); await syncNow(b); await go(b, '/app/'); assert.equal((await names(b)).length, 4);
  // Signed out, with the collection kept on the device: the import does not mix accounts.
  await go(a, '/account/'); a.removeAllListeners('dialog'); a.on('dialog', d => d.dismiss()); await button(a, 'Αποσύνδεση').click(); await button(a, 'Σύνδεση').waitFor();
  const before = await stored(a); await go(a, '/app/'); await choose(); await box.getByText('Η σύνδεση έληξε. Συνδέσου ξανά.').waitFor(); assert.ok(await addNew.isDisabled()); assert.equal(await stored(a), before);
});
