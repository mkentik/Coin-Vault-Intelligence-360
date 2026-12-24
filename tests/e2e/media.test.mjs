// Phase 5A.1 browser tests: photographs, storage and synchronisation in real Chromium against a LOCAL Supabase stack.
import test, {before, after, beforeEach} from 'node:test';
import {randomUUID} from 'node:crypto';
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
  await writeFile(join(dir, 'config.json'), JSON.stringify({url: API, publishableKey: PUBLISHABLE, ai: true, market: true, media: true}));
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
// The list is drawn again after a synchronisation, so scrolling is tried until it stays.
const look = page => until(() => page.getByRole('heading', {name: 'Λίρα', exact: true}).scrollIntoViewIfNeeded({timeout: 2000}).then(() => true, () => false), 'the list stays drawn');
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
beforeEach(() => sql(`delete from media.settings; insert into media.settings (uploads_open, sync_open) values (true, true); delete from media.totals; delete from media.assets; delete from market.sellers; update market.settings set is_open = true`));

// A real photograph made by the browser: 4000 x 3000 points, turned by the camera (orientation 6), with a location inside.
let taken;
async function photograph(kind = 'image/jpeg', w = 4000, h = 3000) {
  const key = kind + w + 'x' + h; taken ??= new Map(); if (taken.has(key)) return taken.get(key);
  const page = await browser.newPage();
  const b64 = await page.evaluate(async ([kind, w, h]) => {
    const c = Object.assign(document.createElement('canvas'), {width: w, height: h}), x = c.getContext('2d');
    x.fillStyle = '#345'; x.fillRect(0, 0, w, h); x.fillStyle = '#e02020'; x.fillRect(0, 0, w / 4, h);
    for (let i = 0; i < 6000; i++) { x.fillStyle = `hsl(${i * 37 % 360} 40% ${30 + i % 50}%)`; x.fillRect(w / 4 + (i * 7919) % (w * 3 / 4), (i * 104729) % h, w / 90, h / 90); }
    const b = await new Promise(r => c.toBlob(r, kind, 0.95)), d = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768)); return btoa(s);
  }, [kind, w, h]);
  await page.close(); let b = Buffer.from(b64, 'base64');
  if (kind === 'image/jpeg') { const exif = Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0', 'latin1'), Buffer.from('GPS-37.97-23.72')]); b = Buffer.concat([b.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, exif.length + 2]), exif, b.subarray(2)]); }
  taken.set(key, b); return b;
}
const jpeg = async (name = 'IMG_0001.JPG', ...a) => ({name, mimeType: 'image/jpeg', buffer: await photograph('image/jpeg', ...a)});
const card = (page, name) => page.locator('#records article, article').filter({has: page.getByRole('heading', {name, exact: true})}).first();
async function item(page, name) { await page.locator('[name=name]').fill(name); await button(page, 'Αποθήκευση').click(); await page.getByRole('heading', {name, exact: true}).waitFor(); }
async function openPhotos(page, name) { const b = card(page, name).getByRole('button', {name: /^Φωτογραφίες/}); if (await b.getAttribute('aria-expanded') !== 'true') await b.click(); const p = card(page, name).locator('.photo-panel'); await p.waitFor(); if (!await p.locator('input[type=file]').isVisible()) await p.getByText('Προσθήκη φωτογραφίας').click(); return p; }
async function addPhoto(page, panel, file, {role = 'front', quality, high, keep, local} = {}) {
  if (role !== 'front') await panel.getByLabel('Τι δείχνει').selectOption(role);
  if (quality) await panel.getByLabel('Ποιότητα').selectOption(quality);
  if (high) await panel.getByLabel('Ανέβασμα και αντιγράφου').check(); if (keep) await panel.getByLabel('Κράτησε και το αρχικό').check(); if (local) await panel.getByLabel('Μόνο σε αυτή τη συσκευή').check();
  await panel.getByLabel('Νέα φωτογραφία').setInputFiles(file);
  await panel.locator('.preview').filter({hasText: 'αφαιρέθηκαν'}).waitFor({timeout: 30000});
  const text = await panel.locator('.preview').innerText();
  await button(page, 'Αποθήκευση φωτογραφίας').click(); await panel.locator('.photo-status').filter({hasText: 'αποθηκεύτηκε'}).waitFor(); return text;
}
// What this device keeps: every photograph with its state and the real bytes of its files.
const kept = page => page.evaluate(() => new Promise((ok, no) => { const r = indexedDB.open('collectvista-media-v1'); r.onerror = no; r.onsuccess = () => {
  const d = r.result; if (!d.objectStoreNames.contains('assets')) { d.close(); return ok([]); }
  const t = d.transaction(['assets', 'blobs']), a = t.objectStore('assets').getAll(), k = t.objectStore('blobs').getAllKeys(), b = t.objectStore('blobs').getAll();
  t.oncomplete = async () => { d.close(); const files = await Promise.all(b.result.map(async (x, i) => ({key: k.result[i], type: x.type, size: x.size, text: new TextDecoder('latin1').decode(await x.arrayBuffer())})));
    const size = async f => { const i = await createImageBitmap(b.result[k.result.indexOf(f.key)]); return [i.width, i.height]; };
    ok(await Promise.all(a.result.map(async x => ({...x, blobs: Object.fromEntries(await Promise.all(files.filter(f => f.key.startsWith(x.id)).map(async f => [f.key.slice(37), {type: f.type, size: f.size, dims: f.key.endsWith('original') ? null : await size(f), gps: /GPS|Exif/.test(f.text)}])))})))); };
}; }));
async function until(fn, what, ms = 20000) { const end = Date.now() + ms; let v; do { v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 150)); } while (Date.now() < end); assert.fail('timeout: ' + what); }
const count = (user, status = 'stored') => Number(sql(`select count(*) from media.assets where user_id = '${user.id}' and status = '${status}'`));
async function member(plan = null) { const u = await createUser('media'); if (plan) sql(`insert into public.subscriptions (user_id, plan_id, status) values ('${u.id}', '${plan}', 'test')`); return u; }
async function linked(user, options = ipad) { return linked2(await device(options), user); }
async function linked2(page, user) {
  await login(page, user);
  const agree = button(page, 'Ενεργοποίηση συγχρονισμού'), link = button(page, 'Σύνδεση και συγχρονισμός');
  await agree.or(link).waitFor(); if (await agree.isVisible()) await agree.click(); await link.click(); await button(page, 'Συγχρονισμός τώρα').waitFor(); return page;
}

run('without an account: resized, turned upright, no location, kept on the device; the original only if asked', async () => {
  const page = await device(ipad); await go(page, '/app/'); await item(page, 'Λίρα');
  const text = await addPhoto(page, await openPhotos(page, 'Λίρα'), await jpeg(), {keep: true});
  assert.match(text, /1350 × 1800 σημεία/);
  const [a] = await kept(page);
  assert.deepEqual(Object.keys(a.blobs).sort(), ['hd', 'original', 'thumb']); assert.equal(a.owner, null);
  assert.deepEqual([a.blobs.hd.dims, a.blobs.thumb.dims], [[1350, 1800], [240, 320]]);
  assert.ok(a.blobs.hd.size <= 300000 && a.blobs.thumb.size <= 30000, `${a.blobs.hd.size} ${a.blobs.thumb.size}`); assert.equal(a.blobs.hd.type, 'image/webp');
  assert.deepEqual([a.blobs.hd.gps, a.blobs.thumb.gps, a.blobs.original.gps], [false, false, true]); assert.equal(a.blobs.original.size, (await photograph()).length);
  // The red side of the photograph was on the left; the camera orientation turns it to the top.
  const colour = await page.evaluate(async () => { const i = document.querySelector('.photo-panel .photo'); await i.decode(); const c = Object.assign(document.createElement('canvas'), {width: 24, height: 32}), x = c.getContext('2d'); x.drawImage(i, 0, 0, 24, 32); return [...x.getImageData(12, 3, 1, 1).data]; });
  assert.ok(colour[0] > 180 && colour[1] < 90, String(colour));
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify({...localStorage})), /data:image|base64/);
  await noSideScroll(page); await shot(page, 'media-vault');
  await page.reload(); const row = card(page, 'Λίρα'); await row.getByRole('button', {name: 'Φωτογραφίες (1)'}).waitFor(); await until(() => row.locator('.photo-row img').evaluate(i => i.naturalWidth === 240), 'thumbnail on the card');
  await button(page, 'Διαγραφή').first().click(); await until(async () => !(await kept(page)).length, 'photos go with their item');
});

run('quality choice, small photographs, PNG and the high-detail copy follow the targets', async () => {
  const page = await device(ipad); await go(page, '/app/'); await item(page, 'Α'); const panel = await openPhotos(page, 'Α');
  assert.match(await addPhoto(page, panel, await jpeg('small.jpg', 400, 300)), /300 × 400[\s\S]*μικρή ανάλυση/);
  await addPhoto(page, panel, await jpeg(), {quality: 'economy', role: 'reverse'});
  await addPhoto(page, panel, await jpeg(), {quality: 'high', role: 'certificate', high: true});
  await addPhoto(page, panel, {name: 'x.png', mimeType: 'image/png', buffer: await photograph('image/png', 900, 700)}, {quality: 'standard', role: 'edge'});
  const by = Object.fromEntries((await kept(page)).map(a => [a.role, a.blobs]));
  assert.deepEqual([by.front.hd.dims, by.reverse.hd.dims, by.certificate.hd.dims, by.certificate.high.dims, by.edge.hd.dims], [[300, 400], [1200, 1600], [1800, 2400], [3000, 4000], [900, 700]]);
  assert.ok(by.reverse.hd.size <= 200000 && by.certificate.hd.size <= 850000 && by.certificate.high.size <= 6000000);
});

run('HEIC that the browser cannot open, SVG, programs and damaged files give a clear message and store nothing', async () => {
  const page = await device(ipad); await go(page, '/app/'); await item(page, 'Α'); const panel = await openPhotos(page, 'Α');
  const good = await photograph('image/jpeg', 400, 300);
  for (const [name, buffer, words] of [['a.heic', Buffer.from('\0\0\0\x18ftypheic\0\0\0\0mif1heic' + 'x'.repeat(200), 'latin1'), 'Πιο συμβατή'], ['a.jpg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'δεν είναι φωτογραφία'],
    ['b.jpg', Buffer.from('MZ' + '\0'.repeat(300)), 'δεν είναι φωτογραφία'], ['c.jpg', good.subarray(0, 60), 'δεν διαβάζεται'], ['d.jpg', Buffer.concat([good, Buffer.alloc(41e6)]), 'όριο 40 MB']]) {
    await panel.getByLabel('Νέα φωτογραφία').setInputFiles({name, mimeType: 'image/jpeg', buffer});
    await panel.locator('.photo-status').filter({hasText: words}).waitFor(); assert.equal(await button(page, 'Αποθήκευση φωτογραφίας').isVisible(), false, name);
  }
  assert.deepEqual(await kept(page), []);
});

run('two devices: one upload, thumbnails first, no repeated downloads, deletion everywhere', async () => {
  const u = await member(), one = await linked(u); await go(one, '/app/'); await item(one, 'Λίρα'); const panel = await openPhotos(one, 'Λίρα');
  await addPhoto(one, panel, await jpeg()); await until(() => count(u) === 1, 'uploaded'); await until(async () => (await kept(one))[0].state === 'stored', 'marked as stored');
  await addPhoto(one, panel, await jpeg()); await until(async () => (await kept(one)).length === 1, 'the same photograph is kept once'); assert.equal(count(u), 1);
  const two = await linked(u, {serviceWorkers: 'block', ...devices['Pixel 7']}), asked = []; two.on('request', r => { if (/functions\/v1\/media\?id/.test(r.url())) asked.push(new URL(r.url()).searchParams.get('kind')); });
  await go(two, '/app/'); await look(two); await until(() => card(two, 'Λίρα').locator('.photo-row img').evaluate(i => i.naturalWidth === 240).catch(() => false), 'thumbnail on the second device'); assert.deepEqual(asked, ['thumb']);
  await two.reload(); await look(two); await until(() => card(two, 'Λίρα').locator('.photo-row img').evaluate(i => i.naturalWidth === 240).catch(() => false), 'thumbnail again'); assert.deepEqual(asked, ['thumb'], 'kept on the device');
  const kindsIn = () => sql(`select string_agg(f.kind, ',' order by f.kind) from media.files f where f.user_id = '${u.id}'`); assert.equal(kindsIn(), 'thumb', 'only the thumbnail went to the cloud'); assert.deepEqual(Object.keys((await kept(one))[0].blobs).sort(), ['hd', 'thumb']);
  const p2 = await openPhotos(two, 'Λίρα'); await p2.locator('.tile').click(); await two.locator('.viewer').filter({hasText: 'βρίσκεται στη συσκευή όπου την πρόσθεσες'}).waitFor(); assert.equal(await two.locator('.viewer .full').evaluate(i => i.naturalWidth), 240); assert.deepEqual(asked, ['thumb'], 'nothing is asked in vain'); await button(two, 'Κλείσιμο').click();
  // The member chooses to upload the normal photographs too: the photograph that is already there gets its larger copy.
  await go(one, '/storage/'); await one.locator('#storage').filter({hasText: '1 φωτογραφίες υπάρχουν σε κανονική ποιότητα μόνο'}).waitFor(); await one.getByLabel('Ανέβασμα και των κανονικών').check(); await until(() => kindsIn() === 'hd,thumb', 'the normal photograph in the cloud'); assert.equal(count(u), 1); await go(one, '/app/');
  await go(two, '/app/'); await until(async () => (await kept(two))[0].cloud.hd > 0, 'the second device learns it'); await openPhotos(two, 'Λίρα'); await p2.locator('.tile').click(); await until(() => two.locator('.viewer .full').evaluate(i => i.naturalWidth === 1350).catch(() => false), 'full photograph'); assert.deepEqual(asked, ['thumb', 'hd']);
  await shot(two, 'media-viewer'); await button(two, 'Κλείσιμο').click(); await noSideScroll(two);
  await p2.getByRole('button', {name: 'Διαγραφή'}).click(); await until(() => count(u, 'deleted') === 1, 'deleted in the cloud');
  await until(() => sql(`select count(*) from media.trash`) === '0', 'erased at the provider');
  await one.reload(); await until(async () => !(await kept(one)).length, 'deleted on the first device');
});

run('offline photographs wait on the device and are sent later; a closed platform keeps them too', async () => {
  const u = await member(), page = await linked(u); await go(page, '/app/'); await item(page, 'Λίρα'); await until(() => sql(`select count(*) from public.vault_items where user_id = '${u.id}'`) === '1', 'item in the cloud');
  const panel = await openPhotos(page, 'Λίρα'), file = await jpeg(); await page.context().setOffline(true); await addPhoto(page, panel, file);
  await panel.getByText('Περιμένει ανέβασμα').waitFor(); assert.equal(count(u), 0);
  await page.context().setOffline(false); await until(() => count(u) === 1, 'sent when the connection returns');
  sql('update media.settings set uploads_open = false'); await addPhoto(page, panel, await jpeg('b.jpg', 1200, 900), {role: 'reverse'});
  await panel.getByText('Τα ανεβάσματα φωτογραφιών είναι κλειστά').waitFor(); assert.equal(count(u), 1); assert.equal((await kept(page)).filter(a => a.blobs.hd).length, 2);
  sql('update media.settings set uploads_open = true'); await go(page, '/storage/'); await button(page, 'Συγχρονισμός τώρα').click(); await until(() => count(u) === 2, 'sent on request');
});

run('signing out and another account: the only copy stays hidden, returns to its owner, and never moves to the other account', async () => {
  const a = await member(), b = await member(), page = await linked(a); await go(page, '/app/'); await item(page, 'Λίρα'); await addPhoto(page, await openPhotos(page, 'Λίρα'), await jpeg()); await until(async () => (await kept(page))[0].state === 'stored', 'uploaded and noted on the device');
  await go(page, '/account/'); await button(page, 'Αποσύνδεση').click(); await button(page, 'Σύνδεση').waitFor(); await until(async () => (await kept(page))[0]?.owner === a.id, 'the only copy stays'); await go(page, '/storage/'); await page.locator('#storage').filter({hasText: '1 κρυφές φωτογραφίες άλλου λογαριασμού'}).waitFor();
  await login(page, b); await go(page, '/app/'); await go(page, '/storage/'); await page.locator('#storage').filter({hasText: 'Χωρίς σύνδεση με το cloud'}).waitFor(); assert.equal(count(b), 0); assert.equal((await kept(page)).length, 1); assert.match(await page.locator('#storage').innerText(), /κρυφές φωτογραφίες άλλου/); { const zipped = button(page, 'Λήψη όλων σε ZIP'); await zipped.click(); await statusHas(page, 'Δεν υπάρχουν φωτογραφίες', '#storage-status'); }
  assert.equal(count(a), 1);
  await go(page, '/account/'); await button(page, 'Αποσύνδεση').click(); await button(page, 'Σύνδεση').waitFor();
  const back = await linked2(page, a); await until(async () => { const k = await kept(back); return k.length === 1 && k[0].state === 'stored' && k[0].blobs.hd && k[0].blobs.thumb; }, 'the photograph is back with its normal copy');
});

run('the page closes before the answer to an upload: the photograph stays and is settled on the next visit of the collection', async () => {
  const a = await member(), page = await linked(a), one = async () => { const [k, ...more] = await kept(page); assert.equal(more.length, 0); return k; };
  await page.route('**/functions/v1/media', async r => { if (r.request().method() !== 'POST') return r.continue(); await r.fetch(); /* the answer never arrives */ });
  await go(page, '/app/'); await item(page, 'Λίρα'); await addPhoto(page, await openPhotos(page, 'Λίρα'), await jpeg()); await until(() => count(a) === 1, 'stored by the server'); assert.equal((await one()).state, 'pending');
  await page.unroute('**/functions/v1/media'); await go(page, '/account/'); await button(page, 'Αποσύνδεση').click(); await button(page, 'Σύνδεση').waitFor();
  assert.ok((await one()).blobs.hd, 'signing out keeps the only normal copy'); await linked2(page, a); await go(page, '/app/');
  await until(async () => (await one()).state === 'stored', 'settled'); assert.deepEqual(Object.keys((await one()).blobs).sort(), ['hd', 'thumb']); assert.equal(count(a), 1);
});

run('signing out can also delete; what the cloud has leaves the device', async () => {
  const u = await member(), page = await linked(u); await go(page, '/storage/'); await page.getByLabel('Ανέβασμα και των κανονικών').check(); await go(page, '/app/'); await item(page, 'Λίρα'); await addPhoto(page, await openPhotos(page, 'Λίρα'), await jpeg()); await until(() => sql(`select count(*) from media.files where user_id = '${u.id}' and reserved_until is null`) === '2', 'both copies');
  await until(async () => (await kept(page))[0].cloud?.hd, 'known'); await go(page, '/account/'); await button(page, 'Αποσύνδεση').click(); await button(page, 'Σύνδεση').waitFor(); await until(async () => !(await kept(page)).length, 'nothing stays');
});

run('deleting the cloud copy keeps the photographs of this device and of a second device', async () => {
  const u = await member(), page = await linked(u); await go(page, '/app/'); await item(page, 'Λίρα'); await addPhoto(page, await openPhotos(page, 'Λίρα'), await jpeg()); await until(async () => (await kept(page))[0].state === 'stored', 'uploaded'); const id = (await kept(page))[0].id;
  await rpc(u, 'media_changes', {p_since: 0}); { const pid = randomUUID(); sql(`insert into media.assets (id, user_id, module, ref, role, status, sha256) values ('${pid}', '${u.id}', 'profile', '', 'profile', 'stored', 'p'); insert into media.files (asset_id, kind, mime, bytes) values ('${pid}', 'thumb', 'image/webp', 5)`); }
  // The same device state twice: here the other device is played by calling the server directly.
  await rpc(u, 'delete_my_cloud_vault'); await go(page, '/storage/'); await until(async () => { const k = (await kept(page)).filter(x => x.module === 'vault'); return k.length === 1 && k[0].id !== id && k[0].blobs.hd; }, 'the second device keeps its files as new photographs');
  await go(page, '/account/'); await button(page, 'Διαγραφή του αντιγράφου στο cloud').click(); await statusHas(page, 'Το αντίγραφο στο cloud διαγράφηκε'); const k = await kept(page); const v = k.filter(x => x.module === 'vault'); assert.deepEqual([v.length, v[0].owner, Object.keys(v[0].blobs).sort()], [1, null, ['hd', 'thumb']]);
  assert.equal(sql(`select count(*) from media.assets where user_id = '${u.id}' and module = 'profile' and status = 'stored'`), '1'); // the profile photograph is not part of the collection
});

run('a restricted platform: the thumbnail goes, the normal photograph stays, nothing is marked as failed', async () => {
  const u = await member(), page = await linked(u); await go(page, '/storage/'); await page.getByLabel('Ανέβασμα και των κανονικών').check(); sql('update media.settings set restrict_bytes = 0'); await go(page, '/app/'); await item(page, 'Λίρα'); const panel = await openPhotos(page, 'Λίρα'); await addPhoto(page, panel, await jpeg()); await until(() => count(u) === 1, 'thumbnail'); await until(async () => (await kept(page))[0].state === 'stored', 'stored'); assert.equal(sql(`select string_agg(kind, ',') from media.files where user_id = '${u.id}'`), 'thumb');
  await panel.getByText('Κανονική φωτογραφία: σε αυτή τη συσκευή').waitFor(); await go(page, '/storage/'); await page.locator('#storage').filter({hasText: 'Ο κοινός χώρος για κανονικές φωτογραφίες είναι γεμάτος'}).waitFor(); await shot(page, 'hybrid-restricted');
  sql('update media.settings set restrict_bytes = 900000000'); await button(page, 'Συγχρονισμός τώρα').click(); await until(() => sql(`select count(*) from media.files where user_id = '${u.id}' and reserved_until is null`) === '2', 'sent when there is room');
});

run('storage page: numbers, warnings, full space, optimisation and the ZIP file', async () => {
  const u = await member(), page = await linked(u); await go(page, '/app/'); await item(page, 'Λίρα'); const panel = await openPhotos(page, 'Λίρα'); await addPhoto(page, panel, await jpeg(), {high: true}); await until(() => count(u) === 1, 'uploaded');
  await go(page, '/storage/'); const s = page.locator('#storage'); await s.filter({hasText: '12,5 MB'}).filter({hasText: 'Νομίσματα'}).filter({hasText: 'Λίρα · Μπροστινή όψη'}).waitFor(); await noSideScroll(page); await shot(page, 'media-storage');
  const file = page.waitForEvent('download'); await button(page, 'Λήψη όλων σε ZIP').click(); const z = await readFile(await (await file).path()); assert.equal(z.subarray(0, 4).toString('latin1'), 'PK\x03\x04'); assert.ok(z.includes('photos.json') && z.includes('Λίρα') && !z.includes('GPS'));
  const before = Number(sql(`select sum(bytes) from media.files f join media.assets a on a.id = f.asset_id where a.user_id = '${u.id}'`)); await page.getByRole('button', {name: /Διαγραφή αντιγράφων υψηλής/}).click(); await statusHas(page, 'Ελευθερώθηκαν', '#storage-status');
  const after = Number(sql(`select sum(bytes) from media.files f join media.assets a on a.id = f.asset_id where a.user_id = '${u.id}'`)); assert.ok(after < before / 2);
  sql(`with a as (insert into media.assets (id, user_id, module, ref, status, sha256) select gen_random_uuid(), '${u.id}', 'vault', ref, 'stored', 'fill' from media.assets where user_id = '${u.id}' limit 1 returning id) insert into media.files (asset_id, kind, mime, bytes) select id, 'hd', 'image/webp', 8750000 from a`);
  const fill = n => sql(`update media.files set bytes = ${n} where asset_id = (select id from media.assets where sha256 = 'fill' and user_id = '${u.id}')`);
  for (const [n, words] of [[8750000, 'πάνω από το 70%'], [10625000, 'πάνω από το 85%'], [11875000, 'πάνω από το 95%'], [12500000 - after, 'Ο χώρος γέμισε']]) { fill(n); await page.reload(); await s.filter({hasText: words}).waitFor(); }
  await go(page, '/app/'); const again = await openPhotos(page, 'Λίρα'); await addPhoto(page, again, await jpeg('b.jpg', 1200, 900), {role: 'reverse'}); await again.getByText('Ο χώρος σου στο cloud γέμισε').waitFor(); assert.equal(count(u), 2);
  await go(page, '/storage/'); await s.filter({hasText: 'Ο χώρος γέμισε'}).waitFor(); assert.doesNotMatch(await s.innerText(), /πακέτ|συνδρομ|€|Discovery/i); fill(1000000);
  await button(page, 'Συγχρονισμός τώρα').click(); await until(() => count(u) === 3, 'sent after space was freed');
  sql(`update media.settings set global_cap_bytes = 1000`); await page.reload(); await s.filter({hasText: 'Ο κοινός χώρος είναι γεμάτος'}).waitFor(); await shot(page, 'community-storage-full'); assert.equal((await kept(page)).length, 3, 'two photographs and the filler above'); sql(`update media.settings set global_cap_bytes = 950000000`);
  await page.getByRole('button', {name: 'English'}).click(); await s.filter({hasText: 'The space is free and shared by all members.'}).waitFor(); assert.doesNotMatch((await s.innerText()).replaceAll('Λίρα', ''), /[Α-Ωα-ω]{4,}/);
});

run('manual synchronisation sends nothing by itself; "only this device" is never sent', async () => {
  const u = await member(), page = await linked(u); await go(page, '/storage/'); await page.getByLabel('Πότε συγχρονίζονται').selectOption('manual'); await go(page, '/app/'); await item(page, 'Λίρα'); const panel = await openPhotos(page, 'Λίρα');
  await addPhoto(page, panel, await jpeg()); await addPhoto(page, panel, await jpeg('b.jpg', 1200, 900), {role: 'reverse', local: true}); await until(() => sql(`select count(*) from public.vault_items where user_id = '${u.id}'`) === '1', 'item in the cloud'); await page.waitForTimeout(2500); assert.equal(count(u), 0);
  await go(page, '/storage/'); await button(page, 'Συγχρονισμός τώρα').click(); await until(() => count(u) === 1, 'sent on request'); assert.deepEqual((await kept(page)).map(a => a.state).sort(), ['local', 'stored']);
});

run('listing photographs: a separate copy, seen by others only after approval, gone after withdrawal', async () => {
  const s = await member(), b = await member(), a = await createUser('media'); sql(`insert into public.user_roles (user_id, role) values ('${a.id}', 'admin')`); const {secret} = await withMfa(a);
  const seller = await linked(s); await go(seller, '/app/'); await item(seller, 'Λίρα'); await addPhoto(seller, await openPhotos(seller, 'Λίρα'), await jpeg()); await until(() => count(s) === 1, 'private photograph');
  await go(seller, '/market/'); await enter(seller, 'Πωλητής Α'); await seller.getByLabel('Τίτλος').fill('Νόμισμα δοκιμής'); await seller.getByLabel('Έτος κατασκευής').fill('1973'); await seller.getByLabel('Τιμή που ζητάς').fill('50'); await seller.getByLabel('Δηλώνω ότι').check(); await button(seller, 'Αποστολή για έλεγχο').click(); await said(seller, 'στάλθηκε για έλεγχο');
  const mine = seller.locator('#mine'); await mine.getByText('Φωτογραφίες αγγελίας').click(); await mine.getByText('Προσθήκη φωτογραφίας').click(); await mine.getByLabel('Ή διάλεξε από τη συλλογή μου').selectOption({index: 1}); await mine.locator('.preview').filter({hasText: 'αφαιρέθηκαν'}).waitFor(); await button(seller, 'Αποθήκευση φωτογραφίας').click();
  await until(() => sql(`select count(*) from media.assets where user_id = '${s.id}' and module = 'market' and status = 'stored'`) === '1', 'listing copy'); await said(seller, 'περιμένει έγκριση');
  const buyer = await device(ipad); await login(buyer, b); await go(buyer, '/market/'); await enter(buyer, 'Αγοραστής Β'); await buyer.locator('#listings').filter({hasText: 'Δεν υπάρχουν ακόμη'}).waitFor(); assert.equal(await buyer.locator('#listings img').count(), 0);
  const admin = await enterAdmin(a, secret); await go(admin, '/admin/'); const box = admin.locator('#admin-market'); await until(() => box.locator('article img').evaluate(i => i.naturalWidth > 100).catch(() => false), 'the administrator sees the listing copy');
  await box.getByRole('button', {name: 'Έγκριση', exact: true}).click(); await admin.getByText('Η αγγελία εγκρίθηκε').waitFor();
  await buyer.reload(); const pic = buyer.locator('#listings article img'); await until(() => pic.evaluate(i => i.naturalWidth > 100).catch(() => false), 'visible after approval'); assert.equal(await pic.count(), 1); await noSideScroll(buyer); await shot(buyer, 'media-market'); assert.deepEqual(await kept(buyer), [], 'photographs of others are not kept');
  await mine.getByRole('button', {name: 'Απόσυρση'}).click(); await seller.waitForTimeout(500); await buyer.reload(); await buyer.locator('#listings').filter({hasText: 'Δεν υπάρχουν ακόμη'}).waitFor();
});

run('the administrator controls storage without seeing photographs or item names; members have no access', async () => {
  const u = await member('dealer'), a = await createUser('media'); sql(`insert into public.user_roles (user_id, role) values ('${a.id}', 'admin')`); const {secret} = await withMfa(a);
  const page = await linked(u); await go(page, '/app/'); await item(page, 'Μυστικό αντικείμενο'); await addPhoto(page, await openPhotos(page, 'Μυστικό αντικείμενο'), await jpeg()); await until(() => count(u) === 1, 'uploaded');
  const admin = await enterAdmin(a, secret); await go(admin, '/admin/'); const box = admin.locator('#admin-media'); await box.filter({hasText: 'Χωρητικότητα και πραγματική χρήση'}).waitFor(); assert.equal(await box.locator('img').count(), 0); assert.doesNotMatch(await box.innerText(), /Μυστικό|Συνδρομ|πακέτ/i);
  await box.getByText('Όρια', {exact: true}).click(); await box.getByText('Ανά λογαριασμό', {exact: true}).click(); await noSideScroll(admin); await shot(admin, 'media-admin');
  await box.getByRole('button', {name: 'ΔΙΑΚΟΠΗ ανεβασμάτων'}).click(); await statusHas(admin, 'Η ρύθμιση άλλαξε', '#admin-status'); assert.equal(sql('select uploads_open from media.settings'), 'f'); await box.getByRole('button', {name: 'Άνοιγμα ανεβασμάτων'}).waitFor();
  await box.getByText('Όρια', {exact: true}).click(); await box.getByLabel('Ανεβάσματα μέλους την ημέρα (MB)').fill('10'); await box.getByRole('button', {name: 'Αποθήκευση ορίων'}).click(); await statusHas(admin, 'Τα όρια αποθηκεύτηκαν', '#admin-status'); assert.equal(sql('select user_day_upload_bytes from media.settings'), '10000000');
  await box.getByRole('button', {name: 'Καθαρισμός και συμφωνία'}).click(); await statusHas(admin, 'Ο καθαρισμός έγινε', '#admin-status');
  await go(page, '/admin/'); await page.waitForTimeout(800); assert.equal(await page.locator('#admin-media').count(), 0);
});

run('profile photograph: private and replaced by a new one; account deletion erases everything', async () => {
  const u = await member(), page = await linked(u); await go(page, '/account/'); const panel = page.locator('.photo-panel'); await panel.waitFor(); if (!await panel.locator('input[type=file]').isVisible()) await panel.getByText('Προσθήκη φωτογραφίας').click();
  for (const f of [await jpeg(), await jpeg('b.jpg', 1200, 900)]) { await panel.getByLabel('Νέα φωτογραφία').setInputFiles(f); await panel.locator('.preview').filter({hasText: 'αφαιρέθηκαν'}).waitFor(); await button(page, 'Αποθήκευση φωτογραφίας').click(); const n = f.name; await until(() => sql(`select count(*) from media.assets where user_id = '${u.id}' and status in ('stored', 'deleted')`) === (n === 'b.jpg' ? '2' : '1'), 'profile ' + n); }
  assert.equal(count(u), 1); assert.equal(Number(sql(`select max(greatest(width, height)) from media.assets where user_id = '${u.id}'`)), 256);
  await page.getByLabel('Για διαγραφή λογαριασμού').fill('DELETE'); await button(page, 'Διαγραφή λογαριασμού').click();
  await until(() => sql(`select count(*) from auth.users where id = '${u.id}'`) === '0', 'account deleted'); await until(() => sql(`select count(*) from storage.objects where bucket_id = 'media'`) === '0' || sql(`select count(*) from media.trash`) === '0', 'erased'); await until(async () => !(await kept(page)).length, 'nothing on the device');
});
