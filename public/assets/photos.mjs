// Photographs: resize in the browser, keep in IndexedDB, send and fetch only what changed. No third-party code.
import {SUPABASE_URL, SUPABASE_KEY, FEATURES} from './config.mjs';
import {configured, session, needsMfa, meta, rpc, token, CloudError} from './cloud.mjs';
import {clean, kindOf, sizeOf} from './image.mjs';

// ---------- resizing ----------
// edge: longest side in points. max: bytes. The three numbers of edge and max are for economy, standard and high quality.
export const PRESETS = {
  thumb: {edge: [320, 320, 320], max: [30000, 30000, 30000]},
  profile: {edge: [256, 256, 256], max: [25000, 25000, 25000]},
  market: {edge: [1600, 1600, 1600], max: [150000, 220000, 300000]},
  blog: {edge: [1200, 1200, 1200], max: [100000, 150000, 200000]},
  vault: {edge: [1600, 1800, 2048], max: [200000, 300000, 400000]},
  certificate: {edge: [2000, 2400, 2400], max: [500000, 700000, 850000]},
  high: {edge: [4096, 4096, 4096], max: [5900000, 5900000, 5900000]},
};
export const QUALITY = {economy: 0, standard: 1, high: 2};
const START = [0.74, 0.82, 0.9];
const problem = code => new CloudError(code, 0);
export const presetFor = (module, role) => module === 'profile' ? 'profile' : role === 'certificate' ? 'certificate' : module === 'market' || module === 'blog' ? module : 'vault';
// Never larger than the photograph itself.
export function fit(width, height, edge) { const k = Math.min(1, edge / Math.max(width, height)); return {width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k))}; }

async function decode(file) {
  if (file.size > 40e6) throw problem('photo_too_large');
  const bytes = new Uint8Array(await file.arrayBuffer()), kind = kindOf(bytes);
  if (!kind) throw problem('photo_type');
  let size; try { size = sizeOf(bytes); } catch { throw problem('photo_damaged'); }
  if (size && (size.width * size.height > 80e6 || Math.max(size.width, size.height) > 16000)) throw problem('photo_dimensions');
  const url = URL.createObjectURL(new Blob([bytes], {type: kind})), img = new Image();
  try { img.src = url; await img.decode(); } catch { throw problem(kind === 'image/heic' ? 'heic_unsupported' : 'photo_damaged'); } finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
  if (img.naturalWidth * img.naturalHeight > 80e6) throw problem('photo_dimensions');
  return img; // the browser applies the camera orientation
}
const canvas = (w, h) => Object.assign(document.createElement('canvas'), {width: w, height: h});
const blobOf = (c, type, q) => new Promise(r => c.toBlob(r, type, q));
let format;
// Safari shows WebP but does not write it: there the result is JPEG.
const writes = async () => format ??= (await blobOf(canvas(1, 1), 'image/webp', 0.8))?.type === 'image/webp' ? 'image/webp' : 'image/jpeg';

function draw(img, w, h, type) {
  let from = img, fw = img.naturalWidth, fh = img.naturalHeight;
  for (;;) { // halving step by step keeps fine lines, such as letters on a coin
    const nw = Math.max(w, Math.ceil(fw / 2)), nh = Math.max(h, Math.ceil(fh / 2)), c = canvas(nw, nh), x = c.getContext('2d');
    if (!x) throw problem('photo_dimensions');
    if (type === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, nw, nh); }
    x.imageSmoothingQuality = 'high'; x.drawImage(from, 0, 0, nw, nh);
    if (nw === w && nh === h) return c;
    from = c; fw = nw; fh = nh;
  }
}
async function render(img, preset, level) {
  const type = await writes(), max = PRESETS[preset].max[level];
  for (let edge = PRESETS[preset].edge[level]; edge >= 64; edge = Math.round(edge * 0.85)) {
    const {width, height} = fit(img.naturalWidth, img.naturalHeight, edge), c = draw(img, width, height, type);
    for (let q = START[level]; q >= 0.55; q -= 0.07) {
      const b = await blobOf(c, type, q); if (!b) throw problem('photo_dimensions');
      if (b.size <= max) return {blob: new Blob([clean(new Uint8Array(await b.arrayBuffer())).bytes], {type}), width, height};
    }
  }
  throw problem('photo_too_large');
}
// {files: {thumb, hd, high?}, width, height, from: {width, height, bytes}}
export async function prepare(file, {module, role, quality = 'standard', high = false}) {
  const img = await decode(file), level = QUALITY[quality], files = {}, from = {width: img.naturalWidth, height: img.naturalHeight, bytes: file.size};
  const main = await render(img, presetFor(module, role), level);
  files.hd = main.blob; files.thumb = (await render(img, module === 'profile' ? 'profile' : 'thumb', level)).blob;
  if (high && Math.max(from.width, from.height) > Math.max(main.width, main.height)) files.high = (await render(img, 'high', 2)).blob;
  return {files, width: main.width, height: main.height, from};
}

// ---------- on this device ----------
const NAME = 'collectvista-media-v1';
let opened;
const db = () => opened ??= new Promise((ok, no) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('assets', {keyPath: 'id'}); r.result.createObjectStore('blobs'); r.result.createObjectStore('state'); };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opened = null; }; ok(r.result); };
  r.onerror = () => { opened = null; no(problem('device_storage')); };
});
async function tx(stores, mode, work) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction(stores, mode); let out;
    const r = work(...stores.map(s => t.objectStore(s))); if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => ok(out); t.onerror = t.onabort = () => no(problem('device_storage'));
  });
}
const changed = () => window.dispatchEvent(new Event('photos:changed'));
const mine = a => a.owner === null || a.owner === session()?.user.id;
const all = () => tx(['assets'], 'readonly', s => s.getAll());
const save = a => tx(['assets'], 'readwrite', s => { s.put(a); });
const kinds = ['thumb', 'hd', 'high', 'original'];
// What the cloud holds of a photograph. Records of earlier versions kept only one list.
export const inCloud = a => a.cloud ?? (a.state === 'stored' ? a.files : {});
const FULL = ['hd', 'high', 'original'];
const localKeys = async () => new Set(await tx(['blobs'], 'readonly', b => b.getAllKeys()));
// A larger file that exists on this device and nowhere else.
const onlyCopy = (a, keys) => a.state !== 'removing' && (FULL.some(k => keys.has(a.id + ':' + k) && !inCloud(a)[k]) || (a.state !== 'stored' && keys.has(a.id + ':thumb')));
const erase = ids => ids.length ? tx(['assets', 'blobs'], 'readwrite', (s, b) => { for (const id of ids) { s.delete(id); for (const k of kinds) b.delete(id + ':' + k); } }) : null;

export async function list(module, ref) { return (await all()).filter(a => mine(a) && a.state !== 'removing' && (!module || a.module === module) && (ref === undefined || a.ref === ref)).sort((a, b) => a.at < b.at ? -1 : 1); }
export async function add(done, {module, ref, role, original = null, local = false}) {
  const id = crypto.randomUUID();
  const a = {id, owner: null, module, ref, role, state: local ? 'local' : 'pending', tries: 0, next: 0, error: null, version: 0, width: done.width, height: done.height, at: new Date().toISOString(),
    files: Object.fromEntries(Object.entries(done.files).map(([k, b]) => [k, b.size])), original: !!original};
  if (meta().userId && meta().userId === session()?.user.id) a.owner = meta().userId;
  await tx(['assets', 'blobs'], 'readwrite', (s, b) => { s.put(a); for (const [k, x] of Object.entries(done.files)) b.put(x, id + ':' + k); if (original) b.put(original, id + ':original'); });
  navigator.storage?.persist?.().catch(() => {}); changed(); return a;
}
export async function remove(ids) {
  const list = (await all()).filter(a => ids.includes(a.id) && mine(a)), known = list.filter(a => a.state === 'stored');
  await erase(list.map(a => a.id));
  for (const a of known) await save({id: a.id, owner: a.owner, module: a.module, ref: a.ref, role: a.role, state: 'removing', at: a.at, files: {}, tries: 0, next: 0});
  changed();
}
// Photographs of items that the person removed from the collection.
export async function prune(refs) { await remove((await list('vault')).filter(a => refs.includes(a.ref)).map(a => a.id)); }
export async function send(ids) { for (const a of await all()) if (ids.includes(a.id) && ['local', 'pending', 'failed'].includes(a.state)) await save({...a, state: 'pending', tries: 0, next: 0, error: null}); changed(); }
export async function waiting() { return (await all()).filter(a => mine(a) && ['pending', 'failed', 'local'].includes(a.state)); }
export async function onlyHere() { const keys = await localKeys(); return (await all()).filter(a => mine(a) && onlyCopy(a, keys)); }
// Something new that the cloud has not heard of: a photograph that was never tried, or a deletion.
export async function unsent() { return (await all()).some(a => mine(a) && ['removing', 'pending'].includes(a.state) && !a.tries); }
// Signing out: what the cloud also has leaves the device. The only copies stay, hidden, until the same member signs in again.
export async function hide(user) {
  const keys = await localKeys(), list = await all(), stay = list.filter(a => onlyCopy(a, keys));
  await erase(list.filter(a => !stay.includes(a)).map(a => a.id));
  for (const a of stay) if (a.owner === null) await save({...a, owner: user});
  await tx(['state'], 'readwrite', s => { s.clear(); }); changed();
}
// The cloud copy is gone: the files of this device become new, local photographs. A deleted id is never used again.
async function detach(list, owner) {
  const keys = await localKeys();
  for (const a of list) {
    const have = kinds.filter(k => keys.has(a.id + ':' + k)); if (a.state === 'removing' || !have.length) { await erase([a.id]); continue; }
    const id = crypto.randomUUID();
    await tx(['assets', 'blobs'], 'readwrite', (s, b) => {
      for (const k of have) { const r = b.get(a.id + ':' + k); r.onsuccess = () => b.put(r.result, id + ':' + k); b.delete(a.id + ':' + k); }
      s.delete(a.id); s.put({...a, id, owner, cloud: {}, state: a.state === 'local' ? 'local' : 'pending', version: 0, tries: 0, next: 0, error: null, files: Object.fromEntries(Object.entries(a.files).filter(([k]) => have.includes(k)))});
    });
  }
}
// Files of another account that signed out on this device: only their number is told.
const ofOthers = a => a.owner !== null && a.owner !== session()?.user.id;
export async function hidden() { return (await all()).filter(ofOthers).length; }
export async function dropHidden() { await erase((await all()).filter(ofOthers).map(a => a.id)); changed(); }
// everything: the account is gone too, so its profile and listing photographs leave the device. Those of the collection stay.
export async function unlink(everything = false) {
  const list = (await all()).filter(mine); if (everything) await erase(list.filter(a => a.module !== 'vault').map(a => a.id));
  await detach(list.filter(a => a.module === 'vault'), null);
  await tx(['state'], 'readwrite', s => { s.clear(); }); // no event: nothing is to be sent, and the page draws itself again
}
// Removes every photograph of this device, for everyone who used it.
export async function forget() { await tx(['assets', 'blobs', 'state'], 'readwrite', (a, b, s) => { a.clear(); b.clear(); s.clear(); }); changed(); }
// Copies that the cloud also has. They are fetched again when they are opened.
export async function freeDevice() { const stored = (await list()).filter(a => a.state === 'stored'); await tx(['blobs'], 'readwrite', b => { for (const a of stored) for (const k of ['hd', 'high']) if (inCloud(a)[k]) b.delete(a.id + ':' + k); }); changed(); }

const FN = SUPABASE_URL + '/functions/v1/media';
async function call(url, options = {}) {
  let r; const t = await token();
  try { r = await fetch(url, {...options, cache: 'no-store', headers: {apikey: SUPABASE_KEY, Authorization: 'Bearer ' + t}}); } catch { throw new CloudError('offline', 0); }
  if (!r.ok) { let d = null; try { d = await r.json(); } catch { /* not JSON */ } throw new CloudError(typeof d?.message === 'string' ? d.message : 'engine_unavailable', r.status); }
  return r;
}
export const remote = async (id, kind) => (await call(`${FN}?id=${id}&kind=${kind}`)).blob();
export const sweep = () => call(FN + '?op=sweep', {method: 'POST'});
export async function blob(a, kind) {
  const here = await tx(['blobs'], 'readonly', b => b.get(a.id + ':' + kind));
  if (here) return here;
  if (!inCloud(a)[kind]) return null;
  const b = await remote(a.id, kind), user = session()?.user.id;
  if (a.owner === user) await tx(['assets', 'blobs'], 'readwrite', (s, x) => { const r = s.get(a.id); r.onsuccess = () => { if (r.result) x.put(b, a.id + ':' + kind); }; });
  return b;
}

// The best copy that can be opened from here. small: only the thumbnail was found; the normal photograph is on another device.
export async function best(a, high = false) {
  let problem = null;
  for (const k of high ? ['high', 'hd'] : ['hd']) try { const b = await blob(a, k); if (b) return {blob: b, small: false}; } catch (e) { problem = e; }
  const b = await blob(a, 'thumb').catch(e => { problem ??= e; }); if (b) return {blob: b, small: true, problem};
  throw problem ?? new CloudError('photo_missing', 0);
}
// The same for a photograph of a listing.
export async function remoteBest(id) { try { return {blob: await remote(id, 'hd'), small: false}; } catch (e) { if (e.code !== 'unknown_photo') throw e; return {blob: await remote(id, 'thumb'), small: false}; } }

// ---------- synchronisation ----------
const OPTIONS = 'collectvista-media-options';
export const options = () => { try { return {mode: 'auto', full: false, ...JSON.parse(localStorage.getItem(OPTIONS))}; } catch { return {mode: 'auto', full: false}; } };
export const setOptions = o => localStorage.setItem(OPTIONS, JSON.stringify(o));
export const knowsWifi = () => typeof navigator.connection?.type === 'string';
export const pause = (tries, random = Math.random()) => Math.min(3600000, 5000 * 2 ** tries) * (0.75 + random / 2);
export const lastSync = async () => (await tx(['state'], 'readonly', s => s.get('last'))) ?? null;
// The rest of the queue would fail for the same reason.
const STOP = ['offline', 'storage_full', 'no_storage', 'uploads_closed', 'platform_limit', 'upload_limit', 'engine_unavailable', 'consent_required', 'not_signed_in', 'mfa_required', 'account_suspended'];

async function pull(user) {
  for (;;) {
    const since = (await tx(['state'], 'readonly', s => s.get('seq:' + user))) ?? 0, r = await rpc('media_changes', {p_since: since});
    if (session()?.user.id !== user) throw problem('interrupted');
    const have = new Map((await all()).map(a => [a.id, a]));
    const keys = await localKeys(), gone = r.assets.filter(a => a.deleted && have.has(a.id));
    await erase(gone.filter(a => !a.wiped).map(a => a.id));
    await detach(gone.filter(a => a.wiped).map(a => have.get(a.id)), user);
    for (const a of r.assets) {
      const old = have.get(a.id);
      if (a.deleted || old?.state === 'removing') continue;
      await save({id: a.id, owner: user, module: a.module, ref: a.ref, role: a.role, state: 'stored', tries: 0, next: 0, error: null, version: a.version, width: a.width, height: a.height, at: a.at, sha256: a.sha256, cloud: a.files, original: old?.original ?? false,
        files: {...Object.fromEntries(Object.entries(old?.files ?? {}).filter(([k]) => keys.has(a.id + ':' + k))), ...a.files},
        lean: a.files.high ? false : !!(old?.lean || (old && inCloud(old).high))}); // lean: the member removed the high-detail copy from the cloud, so it is not sent again
    }
    await tx(['state'], 'readwrite', s => { s.put(r.seq, 'seq:' + user); });
    if (!r.more) return;
  }
}
// The thumbnail always goes. A listing needs its photograph; for the collection the member chooses.
export const wanted = (a, full) => ['thumb', ...(a.files.hd && (full || a.module === 'market' || (a.files.high && !a.lean)) ? ['hd'] : []), ...(a.files.high && !a.lean ? ['high'] : [])];
async function push(a, list) {
  const form = new FormData(); form.set('meta', JSON.stringify({id: a.id, module: a.module, ref: a.ref, role: a.role}));
  for (const k of list) { const b = await tx(['blobs'], 'readonly', s => s.get(a.id + ':' + k)); if (b) form.set(k, b); }
  return (await (await call(FN, {method: 'POST', body: form})).json()).id;
}
// Another record of the same photograph: this device's larger files move to it.
async function merge(a, id) {
  await tx(['assets', 'blobs'], 'readwrite', (s, b) => {
    const t = s.get(id);
    t.onsuccess = () => {
      for (const k of FULL) { const r = b.get(a.id + ':' + k); r.onsuccess = () => { if (r.result) { const h = b.count(id + ':' + k); h.onsuccess = () => { if (!h.result) b.put(r.result, id + ':' + k); }; } b.delete(a.id + ':' + k); }; }
      b.delete(a.id + ':thumb'); s.delete(a.id);
      s.put(t.result ? {...t.result, files: {...a.files, ...t.result.files}, original: t.result.original || a.original} : {...a, id, state: 'stored', error: null, cloud: {}});
    };
  });
}
// Larger copies of photographs that the cloud already knows. They never fail a synchronisation: without room they simply stay on the device.
async function larger(user, full, manual) {
  const keys = await localKeys(), list = (await all()).filter(a => a.owner === user && a.state === 'stored').map(a => ({a, kinds: wanted(a, full).filter(k => !inCloud(a)[k] && keys.has(a.id + ':' + k))})).filter(x => x.kinds.length);
  const wait = await tx(['state'], 'readonly', s => s.get('larger')); if (!list.length || (!manual && wait > Date.now())) return 0;
  let n = 0, room = (await rpc('community_space')).available_full;
  try {
    for (const {a, kinds: list_} of list) {
      const bytes = list_.reduce((t, k) => t + a.files[k], 0); if (bytes > room) continue;
      await push(a, list_); room -= bytes; n++;
      if (session()?.user.id !== user) break;
    }
  } catch { /* tried again later */ }
  if (n < list.length) await tx(['state'], 'readwrite', s => { s.put(Date.now() + 3600000, 'larger'); });
  return n;
}
let again = false;
// manual: asked by the person, so it ignores "manual only", Wi-Fi and waiting times. Returns {state, sent}.
export function syncPhotos({manual = false} = {}) {
  const work = async () => {
    const s = session();
    if (!configured || !FEATURES.media || !s || needsMfa(s)) return {state: 'signed-out'};
    if (meta().userId !== s.user.id) return {state: meta().userId ? 'other-account' : 'not-linked'};
    const user = s.user.id, o = options();
    if (!manual && (o.mode === 'manual' || (o.mode === 'wifi' && knowsWifi() && navigator.connection.type !== 'wifi'))) return {state: 'waiting'};
    let sent = 0, state = 'ok';
    try {
      const every = await all();
      const keys = await localKeys();
      await erase(every.filter(a => a.owner && a.owner !== user && !onlyCopy(a, keys)).map(a => a.id)); // another account used this device: its only copies stay hidden
      for (const a of every) if (a.owner === null) await save({...a, owner: user});
      const gone = every.filter(a => a.state === 'removing' && a.owner === user).slice(0, 500).map(a => a.id);
      if (gone.length) {
        for (const a of every) if (gone.includes(a.id)) await save({...a, tries: a.tries + 1}); // tried: a failure waits for the next synchronisation
        await rpc('media_remove', {p_ids: gone});
        await erase(gone); sweep().catch(() => {});
      }
      await pull(user);
      for (const a of (await all()).filter(a => a.owner === user && a.state === 'pending' && (manual || a.next <= Date.now())).sort((x, y) => x.at < y.at ? -1 : 1)) {
        try {
          let list = wanted(a, o.full), id;
          try { id = await push(a, list); }
          catch (e) { if (list.length === 1 || !['full_closed', 'storage_full'].includes(e.code)) throw e; list = ['thumb']; id = await push(a, list); } // the larger copy waits for room
          sent++;
          if (session()?.user.id !== user) return {state: 'interrupted', sent};
          if (id !== a.id) await merge(a, id); // the same photograph is already there
          else await save({...a, state: 'stored', error: null, cloud: Object.fromEntries(list.map(k => [k, a.files[k]]))});
        } catch (e) {
          if (e.code === 'photo_deleted') { await erase([a.id]); continue; } // deleted on another device
          const tries = a.tries + 1; state = e.code ?? 'engine_unavailable';
          await save({...a, tries, error: state, next: Date.now() + pause(tries), state: tries >= 8 && !['offline', 'uploads_closed'].includes(state) ? 'failed' : 'pending'});
          if (STOP.includes(state)) break;
        }
      }
      if (sent) await pull(user);
      if (state === 'ok') { const n = await larger(user, o.full, manual); sent += n; if (n) await pull(user); }
      if (state === 'ok') await tx(['state'], 'readwrite', x => { x.put(new Date().toISOString(), 'last'); });
    } catch (e) { state = e.code ?? 'engine_unavailable'; }
    changed(); return {state, sent};
  };
  const run = async () => { again = false; const r = await work(); return again ? run() : r; };
  return navigator.locks ? navigator.locks.request('coinvault-photos', {ifAvailable: !manual}, l => { if (l) return run(); again = true; return {state: 'waiting'}; }) : run();
}
