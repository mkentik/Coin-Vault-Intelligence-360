// Personal links in a real browser: invitation, acceptance, new password.
//   eval "$(scripts/test-env.sh)"; node --test tests/e2e/invites.test.mjs
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile, cp, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join, extname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {API, PUBLISHABLE, PASSWORD, DB_URL, createUser, signIn, rpc, withMfa, totp} from '../helpers/stack.mjs';

const {chromium} = createRequire(import.meta.url)('playwright');
const REPO = resolve(fileURLToPath(import.meta.url), '../../..');
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json'};
const sites = {};
let browser, room;

async function site(config) {
  const dir = await mkdtemp(join(tmpdir(), 'cv-')), root = join(dir, 'public');
  await cp(join(REPO, 'public'), root, {recursive: true});
  await writeFile(join(dir, 'config.json'), JSON.stringify({url: API, publishableKey: PUBLISHABLE, ...config}));
  execFileSync('python3', [join(REPO, 'scripts/build.py')], {env: {...process.env, COINVAULT_OUT: root, COINVAULT_CONFIG: join(dir, 'config.json')}});
  const headers = Object.fromEntries((await readFile(join(root, '_headers'), 'utf8')).split('\n').slice(1)
    .filter(l => l.includes(':')).map(l => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
  const server = createServer(async (req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    try { const body = await readFile(join(root, path)); res.writeHead(200, {...headers, 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream'}); res.end(body); }
    catch { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {origin: `http://127.0.0.1:${server.address().port}`, close: async () => { server.closeAllConnections(); server.close(); await rm(dir, {recursive: true, force: true}); }};
}
before(async () => {
  [sites.plain, sites.open] = await Promise.all([site({}), site({invites: true, media: true})]);
  room = sql('select target_accounts || \',\' || community_accounts from media.settings').split(',');
  execFileSync('psql', [DB_URL, '-qc', 'update media.settings set target_accounts = 1000, community_accounts = 1000']);
  browser = await chromium.launch();
});
after(async () => { sql(`update media.settings set target_accounts = ${room[0]}, community_accounts = ${room[1]}`); await browser.close(); for (const s of Object.values(sites)) await s.close(); });

const open = [];
async function device(which) {
  const context = await browser.newContext({locale: 'el-GR', serviceWorkers: 'block'}), problems = [];
  context.on('weberror', e => problems.push(String(e.error())));
  context.on('console', m => { if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  open.push({context, problems});
  page.go = path => page.goto(sites[which].origin + path);
  return page;
}
const run = (name, fn) => test(name, {timeout: 90000}, async () => {
  try { await fn(); for (const c of open) assert.deepEqual(c.problems, []); } finally { while (open.length) await open.pop().context.close(); }
});
const button = (page, name) => page.getByRole('button', {name, exact: true});
const says = (page, text) => page.locator('#account-status').filter({hasText: text}).waitFor({timeout: 15000});
const card = (page, title) => page.locator('section.card').filter({has: page.getByRole('heading', {name: title, exact: true})});


const sql = q => execFileSync('psql', [DB_URL, '-XAtqc', q], {encoding: 'utf8'}).trim();
const signInOn = async (page, email, password = PASSWORD) => { const c = card(page, 'Σύνδεση'); await c.getByLabel('Email').fill(email); await c.getByLabel('Κωδικός', {exact: true}).fill(password); await button(page, 'Σύνδεση').click(); };
async function adminPage() {
  const admin = await createUser('admin'); sql(`insert into public.user_roles values ('${admin.id}', 'admin')`); const {secret} = await withMfa(admin);
  const page = await device('open'); await page.go('/account/'); await signInOn(page, admin.email);
  await page.getByLabel('Κωδικός 6 ψηφίων').waitFor();
  const code = async () => { await page.getByLabel('Κωδικός 6 ψηφίων').fill(totp(secret)); await button(page, 'Επιβεβαίωση').click(); };
  await code(); await card(page, 'Ασφάλεια').waitFor(); await page.go('/admin/'); await card(page, 'Προσκλήσεις').waitFor();
  return page;
}

run('invite, accept on another device, sign in; a new password by link', async () => {
  const owner = await adminPage(), email = `Guest-${Date.now()}@example.test`, invites = card(owner, 'Προσκλήσεις');
  await invites.getByText('Οι όροι είναι ακόμα σχέδιο.').waitFor();
  await invites.getByLabel('Email του μέλους').fill(email); await button(owner, 'Δημιουργία πρόσκλησης').click();
  const link = await invites.getByLabel('Προσωπικός σύνδεσμος').inputValue();
  await invites.getByRole('listitem').filter({hasText: email.toLowerCase()}).waitFor();
  const path = new URL(link).pathname + new URL(link).hash;

  const guest = await device('open'), urls = []; guest.on('request', r => urls.push(r.url()));
  await guest.go(path); const c = card(guest, 'Πρόσκληση στο CollectVista 360'); await c.waitFor();
  await guest.reload(); await c.waitFor(); // looking does not use it up
  assert.equal(await c.getByLabel('Email').inputValue(), email.toLowerCase());
  await c.getByLabel(/^Κωδικός/).fill(PASSWORD); await button(guest, 'Αποδοχή και δημιουργία λογαριασμού').click();
  assert.equal(sql(`select count(*) from auth.users where email = '${email.toLowerCase()}'`), '0', 'nothing without age and terms');
  await c.getByLabel(/τουλάχιστον 18/).check(); await c.getByRole('checkbox').nth(1).check();
  await button(guest, 'Αποδοχή και δημιουργία λογαριασμού').click(); await says(guest, 'Ο λογαριασμός δημιουργήθηκε.');
  assert.equal(new URL(guest.url()).hash, '');
  assert.ok(!urls.some(u => u.includes(path.split('=')[1])), 'the link never travels in an address');
  assert.equal(await card(guest, 'Σύνδεση').getByLabel('Email').inputValue(), email.toLowerCase());
  await signInOn(guest, email); await card(guest, 'Ασφάλεια').waitFor();

  // The same link again: kept closed while signed in, refused after signing out.
  await guest.go('/'); await guest.go(path); await says(guest, 'Αποσυνδέσου για να συνεχίσεις.');
  await button(guest, 'Αποσύνδεση').click(); await says(guest, 'Ο σύνδεσμος δεν ισχύει');

  await owner.reload(); const row = owner.locator('article.card').filter({hasText: email.toLowerCase()});
  await row.getByRole('button', {name: 'Σύνδεσμος για νέο κωδικό'}).click();
  const reset = new URL(await row.getByLabel('Προσωπικός σύνδεσμος').inputValue());
  const other = await device('open'); await other.go(reset.pathname + reset.hash); await button(other, 'Συνέχεια').click();
  await other.getByLabel(/^Νέος κωδικός/).fill('another-long-pass-7'); await button(other, 'Αποθήκευση νέου κωδικού').click();
  await says(other, 'Ο κωδικός άλλαξε.'); await signInOn(other, email, 'another-long-pass-7'); await card(other, 'Ασφάλεια').waitFor();
});

run('cancelling makes the link useless, and the page fits a phone', async () => {
  const owner = await adminPage(), email = `cancel-${Date.now()}@example.test`; await owner.setViewportSize({width: 375, height: 740});
  const c = card(owner, 'Προσκλήσεις'); await c.getByLabel('Email του μέλους').fill(email); await button(owner, 'Δημιουργία πρόσκλησης').click();
  const link = new URL(await c.getByLabel('Προσωπικός σύνδεσμος').inputValue());
  await c.getByRole('listitem').filter({hasText: email}).waitFor();
  assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
  if (process.env.SHOTS) await c.screenshot({path: process.env.SHOTS + '/admin.png'});
  const guest = await device('open'); await guest.setViewportSize({width: 375, height: 740}); await guest.go(link.pathname + link.hash);
  const g = card(guest, 'Πρόσκληση στο CollectVista 360'); await g.waitFor(); if (process.env.SHOTS) await g.screenshot({path: process.env.SHOTS + '/guest.png'});
  await c.getByRole('listitem').filter({hasText: email}).getByRole('button').click(); await owner.getByText('Η πρόσκληση ακυρώθηκε.').waitFor();
  await g.getByLabel(/^Κωδικός/).fill(PASSWORD); for (const i of [0, 1]) await g.getByRole('checkbox').nth(i).check();
  await button(guest, 'Αποδοχή και δημιουργία λογαριασμού').click(); await says(guest, 'Ο σύνδεσμος δεν ισχύει');
});

run('a build without invitations ignores the links', async () => {
  const page = await device('plain'); await page.go('/account/#invite=' + 'a'.repeat(64)); await card(page, 'Σύνδεση').waitFor();
  assert.equal(await page.getByText('προσωπική πρόσκληση').count(), 0);
});

// ---------- what the terms promise ----------
const noScroll = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
const shot = async (node, name) => { if (process.env.SHOTS) await node.screenshot({path: `${process.env.SHOTS}/${name}.png`}); };
const statusOf = email => sql(`select suspended from public.profiles p join auth.users u using (id) where email = '${email}'`);

run('the details of the person responsible and a notice: typed once, shown on the legal pages and to the members', async () => {
  sql('delete from access.service');
  try {
    const owner = await adminPage(), reader = await device('open'); await owner.setViewportSize({width: 375, height: 740}); await reader.setViewportSize({width: 375, height: 740});
    await reader.go('/terms/'); await reader.getByText('[ονοματεπώνυμο]').waitFor();
    const c = card(owner, 'Στοιχεία υπευθύνου και ανακοίνωση'); await c.getByText('Μην προσκαλέσεις πραγματικά μέλη.').waitFor();
    const typed = {'Ονοματεπώνυμο': '<b>Δοκιμή</b> $& Όνομα', 'Ταχυδρομική διεύθυνση': 'Οδός Δοκιμής 1', 'Email επικοινωνίας': 'help@example.test', 'Email για θέματα δεδομένων': 'data@example.test',
      'Ανακοίνωση στα μέλη, ελληνικά (προαιρετικό)': 'Δοκιμαστική ανακοίνωση', 'Ανακοίνωση στα μέλη, αγγλικά (προαιρετικό)': 'Test notice'};
    for (const [label, value] of Object.entries(typed)) await c.getByLabel(label, {exact: true}).fill(value);
    await c.getByRole('button', {name: 'Αποθήκευση και δημοσίευση'}).click(); await owner.getByText('Φαίνεται ήδη στις σελίδες.').waitFor();
    await c.getByText('Μην προσκαλέσεις πραγματικά μέλη.').waitFor({state: 'detached'}); await noScroll(owner); await shot(card(owner, 'Στοιχεία υπευθύνου και ανακοίνωση'), 'service');
    for (const [path, mail] of [['/terms/', 'help@example.test'], ['/privacy-policy/', 'data@example.test']]) {
      await reader.go(path); await reader.getByText('<b>Δοκιμή</b> $& Όνομα, Οδός Δοκιμής 1, ' + mail).waitFor(); await noScroll(reader);
      await shot(reader, path.replaceAll('/', ''));
      assert.doesNotMatch(await reader.locator('main').innerText(), /\[/, 'no bracket is left');
      await reader.evaluate(() => localStorage.setItem('cv-lang', 'en')); await reader.reload(); await reader.getByText('Οδός Δοκιμής 1, ' + mail).waitFor();
      assert.doesNotMatch(await reader.locator('main').innerText(), /\[/); await reader.evaluate(() => localStorage.removeItem('cv-lang'));
    }
    const user = await createUser('reader'), member = await device('open'); await member.go('/account/'); await signInOn(member, user.email);
    await card(member, 'Ανακοίνωση').getByText('Δοκιμαστική ανακοίνωση').waitFor();
  } finally { sql('delete from access.service'); }
});

run('a suspension needs a reason and the member reads it', async () => {
  const user = await createUser('stopped'), owner = await adminPage(), row = owner.locator('article.card').filter({hasText: user.email});
  await row.getByRole('button', {name: 'Αναστολή', exact: true}).click(); await row.getByRole('button', {name: 'Επιβεβαίωση αναστολής'}).click();
  assert.equal(statusOf(user.email), 'f', 'nothing happens without a reason');
  await row.getByLabel(/^Λόγος αναστολής/).fill('Δοκιμαστικός λόγος'); await row.getByRole('button', {name: 'Επιβεβαίωση αναστολής'}).click();
  await row.getByRole('button', {name: 'Άρση αναστολής'}).waitFor();
  const member = await device('open'); await member.setViewportSize({width: 375, height: 740}); await member.go('/account/'); await signInOn(member, user.email);
  const c = card(member, 'Ο λογαριασμός είναι σε αναστολή'); await c.getByText('Δοκιμαστικός λόγος').waitFor(); await shot(c, 'suspended');
  await button(member, 'Εξαγωγή όλων των δεδομένων λογαριασμού').waitFor();
  await row.getByRole('button', {name: 'Άρση αναστολής'}).click(); await row.getByRole('button', {name: 'Αναστολή', exact: true}).waitFor();
  await member.reload(); await card(member, 'Ασφάλεια').waitFor(); assert.equal(await c.count(), 0);
});

run('new terms: the member accepts them again before the rest of the page opens', async () => {
  const user = await createUser('terms'); sql(`insert into public.consents (user_id, purpose, granted, policy_version) values ('${user.id}', 'terms', true, 'older')`);
  const page = await device('open'); await page.setViewportSize({width: 375, height: 740}); await page.go('/account/'); await signInOn(page, user.email);
  const c = card(page, 'Οι όροι άλλαξαν'); await c.waitFor(); await shot(c, 'new-terms');
  assert.equal(await card(page, 'Συγχρονισμός').count(), 0); await button(page, 'Διαγραφή λογαριασμού').waitFor();
  await button(page, 'Αποδοχή των νέων όρων').click();
  const versions = () => sql(`select string_agg(policy_version, ',' order by id) from public.consents where user_id = '${user.id}' and purpose = 'terms'`);
  assert.equal(versions(), 'older', 'nothing without the two ticks');
  for (const i of [0, 1]) await c.getByRole('checkbox').nth(i).check(); await button(page, 'Αποδοχή των νέων όρων').click();
  await button(page, 'Ενεργοποίηση συγχρονισμού').waitFor(); assert.match(versions(), /^older,terms-/);
  await page.reload(); await card(page, 'Ασφάλεια').waitFor(); assert.equal(await c.count(), 0);
});

run('stopping sync: the member chooses what happens to the cloud copy, the device keeps its items', async () => {
  const user = await createUser('stopsync'), page = await device('open'); await page.setViewportSize({width: 375, height: 740});
  await page.go('/app/'); const form = page.locator('#item-form'); await form.getByLabel('Όνομα').fill('Νόμισμα δοκιμής'); await form.getByRole('button', {name: 'Αποθήκευση'}).click();
  await page.getByText('Νόμισμα δοκιμής').first().waitFor();
  await page.go('/account/'); await signInOn(page, user.email); await button(page, 'Ενεργοποίηση συγχρονισμού').click();
  assert.equal(await page.getByText('ενημερώσεις με email').count(), 0);
  await button(page, 'Σύνδεση και συγχρονισμός').click(); await says(page, 'Ο συγχρονισμός ολοκληρώθηκε');
  const inCloud = () => sql(`select count(*) from public.vault_items where user_id = '${user.id}'`), onDevice = () => page.evaluate(() => Object.values(localStorage).filter(v => v.includes('Νόμισμα δοκιμής')).length);
  assert.equal(inCloud(), '1');
  await button(page, 'Διακοπή συγχρονισμού').click(); const c = card(page, 'Τι θα γίνει με το αντίγραφο στο cloud;'); await c.waitFor(); await shot(c, 'stop');
  await button(page, 'Να μείνει στο cloud').click(); await button(page, 'Ενεργοποίηση συγχρονισμού').click(); assert.equal(inCloud(), '1');
  await button(page, 'Διακοπή συγχρονισμού').click(); await button(page, 'Να διαγραφεί από το cloud').click(); await says(page, 'Το αντίγραφο στο cloud διαγράφηκε.');
  assert.equal(inCloud(), '0'); assert.ok(await onDevice() > 0, 'the device keeps the item');
});

run('the invitation warns about backups before the acceptance', async () => {
  const owner = await adminPage(), email = `warn-${Date.now()}@example.test`, c = card(owner, 'Προσκλήσεις'); await c.getByLabel('Email του μέλους').fill(email); await button(owner, 'Δημιουργία πρόσκλησης').click();
  const link = new URL(await c.getByLabel('Προσωπικός σύνδεσμος').inputValue()), guest = await device('open'); await guest.setViewportSize({width: 375, height: 740}); await guest.go(link.pathname + link.hash);
  const g = card(guest, 'Πρόσκληση στο CollectVista 360'); await g.getByText('δεν έχει καθημερινά αντίγραφα ασφαλείας').waitFor(); await shot(g, 'guest-warning');
});

run('another account signs in on a second tab: the open administration tab closes at once', async () => {
  const owner = await adminPage(), user = await createUser('second'); await card(owner, 'Ιστορικό ενεργειών').waitFor();
  const tab = await owner.context().newPage(); tab.on('dialog', d => d.dismiss()); await tab.goto(new URL('/account/', owner.url()).href);
  await button(tab, 'Αποσύνδεση').click(); await card(tab, 'Σύνδεση').waitFor();
  await owner.getByText('Συνδέσου πρώτα').waitFor({timeout: 5000}); assert.equal(await owner.locator('article.card').count(), 0);
  await signInOn(tab, user.email); await card(tab, 'Ασφάλεια').waitFor();
  await owner.getByText('Η σελίδα είναι μόνο για διαχειριστή').waitFor({timeout: 5000}); assert.equal(await owner.locator('article.card').count(), 0);
});
