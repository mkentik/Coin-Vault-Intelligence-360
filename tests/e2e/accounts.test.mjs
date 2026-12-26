// Preparation for public accounts: closed sign-up form, anti-robot check, sync of changes only, separate switches.
//   eval "$(scripts/test-env.sh)"; node --test tests/e2e/accounts.test.mjs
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
const KEY = '1x00000000000000000000AA'; // Cloudflare's public test key. The script itself is replaced below.
const sites = {};
let browser;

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
  [sites.plain, sites.open] = await Promise.all([site({}), site({signup: true, turnstileSiteKey: KEY})]);
  browser = await chromium.launch();
});
after(async () => { await browser.close(); for (const s of Object.values(sites)) await s.close(); });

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
const json = (route, status, body) => route.fulfill({status, contentType: 'application/json', headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}, body: JSON.stringify(body)});

// A stand-in for Cloudflare's script: gives a new answer at once, unless `silent`.
async function robotCheck(page, {silent = false, blocked = false} = {}) {
  await page.route('https://challenges.cloudflare.com/**', r => blocked ? r.abort() : r.fulfill({contentType: 'text/javascript', body: `
    let n = 0; const all = [];
    window.turnstile = {render(node, o) { node.textContent = 'check ' + o.sitekey; all.push(o); ${silent ? '' : "queueMicrotask(() => o.callback('proof-' + ++n));"} return all.length - 1; },
      reset(id) { ${silent ? '' : "all[id].callback('proof-' + ++n);"} }};`}));
}

run('the sign-up form is shown but closed, and the drafts are one tap away', async () => {
  const page = await device('plain');
  const outside = []; page.on('request', r => { if (!/^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.url())) outside.push(r.url()); });
  await page.go('/account/');
  const form = card(page, 'Νέος λογαριασμός');
  await form.getByText('Η εγγραφή είναι κλειστή.').waitFor();
  assert.ok(await form.getByRole('button', {name: 'Δημιουργία λογαριασμού'}).isDisabled());
  assert.ok(await form.getByLabel('Email').isDisabled());
  for (const path of ['/terms/', '/privacy-policy/']) {
    await page.go(path);
    await page.getByText('Σχέδιο. Δεν ισχύει ακόμα.').waitFor();
    await page.locator('#lang').click(); await page.getByText('Draft. Not in force yet.').waitFor(); await page.locator('#lang').click();
  }
  await page.go('/'); await page.getByRole('link', {name: 'Σύνδεση μελών'}).waitFor();
  assert.deepEqual(outside, []);
});

run('a build that allows sign-up still keeps the form closed while the server refuses', async () => {
  const page = await device('open'); await robotCheck(page);
  const asked = page.waitForResponse(r => r.url().endsWith('/auth/v1/settings')); // the real local server: sign-up disabled
  await page.go('/account/'); assert.equal((await (await asked).json()).disable_signup, true);
  await page.waitForTimeout(200);
  assert.ok(await button(page, 'Δημιουργία λογαριασμού').isDisabled());
});

run('an open form needs age and terms, sends the proof, and never reveals that an email exists', async () => {
  const page = await device('open'); await robotCheck(page);
  const sent = [];
  await page.route('**/auth/v1/settings', r => json(r, 200, {disable_signup: false}));
  await page.route('**/auth/v1/signup*', r => { if (r.request().method() === 'OPTIONS') return json(r, 200, {}); sent.push(r.request().postDataJSON());
    return sent.length === 1 ? json(r, 200, {id: 'x'}) : json(r, 422, {code: 422, error_code: 'user_already_exists', msg: 'User already registered'}); });
  await page.go('/account/');
  const form = card(page, 'Νέος λογαριασμός'), submit = button(page, 'Δημιουργία λογαριασμού');
  await form.getByText('check ' + KEY).waitFor();
  assert.equal(await form.getByText('Η εγγραφή είναι κλειστή.').count(), 0);
  const replies = [];
  for (const email of ['new@example.test', 'old@example.test']) {
    await form.getByLabel('Email').fill(email); await form.getByLabel(/^Κωδικός/).fill(PASSWORD);
    await submit.click(); assert.equal(sent.length, replies.length, 'nothing leaves without the two boxes');
    await form.getByLabel(/τουλάχιστον 18 ετών/).check(); await form.getByRole('checkbox').nth(1).check();
    const answer = page.waitForResponse(r => r.url().includes('/signup') && r.request().method() === 'POST');
    await submit.click(); await answer; await says(page, 'Έλεγξε το email σου');
    replies.push(await page.locator('#account-status').textContent());
  }
  assert.equal(replies[0], replies[1]);
  assert.deepEqual(sent.map(b => [b.email, b.data.terms_version]), [['new@example.test', 'terms-draft-2'], ['old@example.test', 'terms-draft-2']]);
  const proofs = sent.map(b => b.gotrue_meta_security.captcha_token);
  assert.ok(proofs.every(p => /^proof-\d+$/.test(p)) && proofs[0] !== proofs[1], String(proofs));
  assert.equal(await page.evaluate(() => localStorage.getItem('coinvault-auth-v1')), null);
});

run('sign-in and forgotten password send the proof too, and sign-in works', async () => {
  const user = await createUser('cap'), page = await device('open'); await robotCheck(page);
  const bodies = []; page.on('request', r => { if (/\/auth\/v1\/(token|recover)/.test(r.url()) && r.method() === 'POST') bodies.push(r.postDataJSON()); });
  await page.route('**/auth/v1/recover*', r => json(r, 200, {}));
  await page.go('/account/');
  const form = card(page, 'Σύνδεση'); await form.getByText('check ').waitFor();
  await form.getByLabel('Email').fill(user.email);
  await button(page, 'Ξέχασα τον κωδικό').click(); await says(page, 'θα λάβεις σύνδεσμο');
  await form.getByLabel('Κωδικός', {exact: true}).fill(PASSWORD);
  await button(page, 'Σύνδεση').click(); await button(page, 'Αποσύνδεση').waitFor();
  assert.equal(new Set(bodies.map(b => b.gotrue_meta_security.captcha_token)).size, 2);
});

run('too many sign-ups from one place give a clear message', async () => {
  const page = await device('open'); await robotCheck(page);
  await page.route('**/auth/v1/settings', r => json(r, 200, {disable_signup: false}));
  // The exact answer of the server when before_user_created refuses.
  await page.route('**/auth/v1/signup*', r => r.request().method() === 'OPTIONS' ? json(r, 200, {}) : json(r, 429, {code: 429, error_code: 'unknown', msg: 'over_request_rate_limit'}));
  await page.go('/account/');
  const form = card(page, 'Νέος λογαριασμός'); await form.getByText('check ' + KEY).waitFor();
  await form.getByLabel('Email').fill('a@example.test'); await form.getByLabel(/^Κωδικός/).fill(PASSWORD);
  for (const i of [0, 1]) await form.getByRole('checkbox').nth(i).check();
  await button(page, 'Δημιουργία λογαριασμού').click(); await says(page, 'Πολλές προσπάθειες');
});

for (const [how, text] of [['silent', 'δεν ολοκληρώθηκε'], ['blocked', 'δεν φορτώθηκε']]) run(`without an answer (${how}) nothing is sent and the reason is shown`, async () => {
  const page = await device('open'); await robotCheck(page, {[how]: true});
  let sent = 0; page.on('request', r => { if (r.url().includes('/auth/v1/token')) sent++; });
  await page.go('/account/');
  const form = card(page, 'Σύνδεση');
  await form.getByLabel('Email').fill('a@example.test'); await form.getByLabel('Κωδικός', {exact: true}).fill(PASSWORD);
  await button(page, 'Σύνδεση').click(); await says(page, text);
  assert.equal(sent, 0);
});

run('the link of the confirmation email leaves no token in the address bar', async () => {
  const page = await device('plain');
  await page.go('/account/#access_token=abc&refresh_token=def&type=signup');
  await says(page, 'Το email επιβεβαιώθηκε');
  assert.equal(new URL(page.url()).hash, '');
  assert.equal(await page.evaluate(() => localStorage.getItem('coinvault-auth-v1')), null);
});

async function linked(page, user) {
  await page.go('/account/');
  await card(page, 'Σύνδεση').getByLabel('Email').fill(user.email);
  await card(page, 'Σύνδεση').getByLabel('Κωδικός', {exact: true}).fill(PASSWORD);
  await button(page, 'Σύνδεση').click();
  await button(page, 'Σύνδεση και συγχρονισμός').click(); await says(page, 'Ο συγχρονισμός ολοκληρώθηκε');
}
const reply = async (page, act) => { const p = page.waitForResponse(r => r.url().endsWith('/rpc/sync_vault_changes') && r.request().method() === 'POST'); await act(); const r = await p; return {body: await r.json(), size: (await r.body()).length}; };
const names = page => page.evaluate(() => { const v = JSON.parse(localStorage.getItem('coinvault-alpha-v1')); return (v.items ?? v).map(i => i.name).sort(); });

run('a sync downloads only what changed, and a cleared device downloads everything again', async () => {
  const user = await createUser('delta');
  assert.ok((await rpc(user, 'set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: 't'})).ok);
  const row = (n, extra) => ({id: 'i' + n, base: 0, deleted: false, name: 'Item ' + n, category: 'Νομίσματα', cost_cents: 100, value_cents: 200, notes: 'x'.repeat(100), details: {}, ...extra});
  const elsewhere = p_changes => rpc(user, 'sync_vault', {p_changes});
  assert.ok((await elsewhere([1, 2, 3, 4].map(n => row(n)))).ok);
  const page = await device('plain'); await linked(page, user);
  assert.deepEqual(await names(page), ['Item 1', 'Item 2', 'Item 3', 'Item 4']);

  const now = () => button(page, 'Συγχρονισμός τώρα').click();
  const quiet = await reply(page, now);
  assert.deepEqual(quiet.body, {conflicts: [], items: [], gone: []});
  await says(page, 'Ο συγχρονισμός ολοκληρώθηκε');
  assert.equal((await names(page)).length, 4);

  assert.ok((await elsewhere([row(1, {base: 1, name: 'Renamed'}), row(2, {base: 1, deleted: true}), row(5)])).ok);
  const some = await reply(page, now);
  assert.deepEqual(some.body.items.map(i => i.id), ['i1', 'i2', 'i5']);
  await page.waitForFunction(() => localStorage.getItem('coinvault-alpha-v1').includes('Renamed'));
  assert.deepEqual(await names(page), ['Item 3', 'Item 4', 'Item 5', 'Renamed']);
  assert.deepEqual((await reply(page, now)).body.items, []);

  await page.evaluate(() => localStorage.removeItem('coinvault-alpha-v1'));
  const again = await reply(page, () => page.go('/app/'));
  assert.equal(again.body.items.length, 4);
  await page.waitForFunction(() => localStorage.getItem('coinvault-alpha-v1')?.includes('Item 5'));
  assert.equal((await names(page)).length, 4);
});

run('without the AI and marketplace switches the administrator page still works', async () => {
  let user = await createUser('adm');
  execFileSync('psql', [DB_URL, '-qc', `insert into public.user_roles(user_id, role) values ('${user.id}', 'admin')`]);
  user = await withMfa(user);
  const page = await device('plain'); await page.go('/account/');
  assert.equal(await page.locator('nav a[href="/ai/"], nav a[href="/market/"]').count(), 0);
  await card(page, 'Σύνδεση').getByLabel('Email').fill(user.email);
  await card(page, 'Σύνδεση').getByLabel('Κωδικός', {exact: true}).fill(PASSWORD);
  await button(page, 'Σύνδεση').click();
  await page.getByLabel('Κωδικός 6 ψηφίων').fill(totp(user.secret)); await button(page, 'Επιβεβαίωση').click();
  await card(page, 'Ασφάλεια').waitFor();
  const calls = []; page.on('request', r => { if (r.url().includes('/rpc/')) calls.push(r.url().split('/rpc/')[1]); });
  await page.go('/admin/');
  await page.getByText('Η δημόσια εγγραφή είναι κλειστή.').waitFor();
  assert.ok(!calls.some(c => ['admin_market', 'admin_ai_dashboard'].includes(c)), String(calls));
});
