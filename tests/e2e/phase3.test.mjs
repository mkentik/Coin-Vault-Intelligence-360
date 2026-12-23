// Phase 3 browser tests: real Chromium against a LOCAL Supabase stack.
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
const names = async page => (await page.locator('#items h3').allTextContents()).sort();

// Phase 3: AI tools page and the admin money dashboard, with the router running as a local Edge Function.
before(() => sql(`set session_replication_role = replica; delete from ai.spend_ledger; delete from ai.reservations; delete from ai.cache; delete from ai.trial_claims;
  update ai.settings set kill_switch = true, trial_pool_monthly_micro = 1500000, trial_starts_per_day = 100 where id = 1`));

async function login(page, user) {
  await go(page, '/account/');
  await page.getByLabel('Email').first().fill(user.email);
  await page.getByLabel('Κωδικός', {exact: true}).fill(PASSWORD);
  await button(page, 'Σύνδεση').click();
  await button(page, 'Αποσύνδεση').waitFor();
}
// SHOTS=<folder> also saves screenshots for the owner.
const shot = (page, name) => process.env.SHOTS && page.screenshot({path: join(process.env.SHOTS, name + '.png'), fullPage: true});
const submit = async (page, text) => {
  await page.getByLabel('Περιγραφή του αντικειμένου').fill(text);
  await button(page, 'Αποστολή δοκιμής').click();
};

run('a user starts the pass; with the kill switch on only a labelled example appears', async () => {
  const user = await createUser('ai');
  const page = await device({serviceWorkers: 'block', ...devices['iPad (gen 7)']});
  await login(page, user);
  await go(page, '/ai/');
  await button(page, 'Έναρξη Discovery Pass').click();
  await page.locator('#ai').filter({hasText: 'Credits: 3'}).waitFor();
  await submit(page, 'ασημένιο νόμισμα 1967');
  await page.locator('#ai-result').filter({hasText: 'ΔΟΚΙΜΑΣΤΙΚΟ ΠΑΡΑΔΕΙΓΜΑ'}).waitFor();
  await page.locator('#ai').filter({hasText: 'Credits: 3'}).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
});

run('the admin turns spending on, the user gets a simulated answer and the dashboard shows it', async () => {
  const boss = await createUser('boss');
  sql(`insert into public.user_roles(user_id, role) values ('${boss.id}', 'admin')`);
  const {secret} = await withMfa(boss);
  const admin = await device({serviceWorkers: 'block', ...devices['iPad (gen 7)']});
  await login(admin, boss);
  await admin.getByLabel('Κωδικός 6 ψηφίων').fill(totp(secret, Date.now() + 30000));
  await button(admin, 'Επιβεβαίωση').click();
  await statusHas(admin, 'Ο κωδικός έγινε δεκτός');
  await go(admin, '/admin/');
  await button(admin, 'Ενεργοποίηση της AI δαπάνης').click();
  await admin.locator('#admin-status').filter({hasText: 'Η AI δαπάνη είναι ενεργή'}).waitFor();

  const user = await createUser('ai2');
  const page = await device({serviceWorkers: 'block', ...devices['iPad (gen 7)']});
  await login(page, user);
  await go(page, '/ai/');
  await button(page, 'Έναρξη Discovery Pass').click();
  await page.locator('#ai').filter({hasText: 'Credits: 3'}).waitFor();
  await submit(page, 'χρυσή λίρα');
  await page.locator('#ai-result').filter({hasText: 'ΠΡΟΣΟΜΟΙΩΣΗ'}).waitFor();
  await page.locator('#ai').filter({hasText: 'Credits: 2'}).waitFor();
  await shot(page, 'phase3-ai-tools');

  await go(admin, '/admin/');
  const spend = admin.locator('#admin-spend');
  await spend.filter({hasText: 'Εξωτερική δαπάνη: 0,0000 €'}).waitFor();
  await admin.locator('#admin-margin').filter({hasText: 'Starter'}).waitFor();
  await shot(admin, 'phase3-admin');
  const starter = admin.locator('#admin-plans form').first();
  await starter.getByLabel('Credits τον μήνα').fill('16');
  await starter.getByRole('button', {name: 'Αποθήκευση'}).click();
  await admin.locator('#admin-status').filter({hasText: 'αποθηκεύτηκε'}).waitFor();
  assert.equal(sql("select monthly_credits from public.plans where id = 'starter'"), '16');
  sql("update public.plans set monthly_credits = 15 where id = 'starter'; update ai.settings set kill_switch = true where id = 1");
});
