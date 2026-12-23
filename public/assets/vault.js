import {MAX_ITEMS, item, decode, encode, totals, profit} from './model.mjs';
import {mountImporter} from './import-ui.mjs';
import {category, fieldsFor} from './categories.mjs';
import {metalValue, caratValue, comparables, gain} from './valuation.mjs';
import {L, put} from './i18n.mjs';
import {FEATURES} from './config.mjs';
import {configured, session, meta, MESSAGES} from './cloud.mjs';
import * as photos from './photos.mjs';
import {photoPanel, picture, ROLES} from './photos-ui.js';
const key = 'coinvault-alpha-v1';
const $ = id => document.getElementById(id);
const form = $('item-form');
const fmt = x => new Intl.NumberFormat(L('el-GR', 'en-IE'), {style: 'currency', currency: 'EUR'}).format(x);
const signed = x => (x > 0 ? '+' : '') + fmt(x);
let rows = [], edit = null, available = true;
const say = (el, en) => put($('status'), en === undefined ? el : [el, en]);
const report = e => e.code && MESSAGES[e.code] ? say(...MESSAGES[e.code]) : e.en ? say(e.message, e.en) : say(e.message);
function node(tag, text) { const n = document.createElement(tag); if (text !== undefined) put(n, text); return n; }

function load() {
  try { const saved = localStorage.getItem(key); rows = saved ? decode(saved) : []; available = true; }
  catch { available = false; say('Η τοπική αποθήκευση δεν είναι διαθέσιμη ή περιέχει μη έγκυρα δεδομένα. Δεν θα αντικατασταθεί αυτόματα.', 'Local storage is unavailable or holds invalid data. It will not be overwritten automatically.'); }
}
load();
function save(next) {
  if (!available) throw Object.assign(new Error('Αποθήκευση μη διαθέσιμη.'), {en: 'Storage is unavailable.'});
  localStorage.setItem(key, encode(next)); rows = next; render(); changed();
}
// Tells the optional cloud sync (autosync.js) that this tab wrote the vault.
function changed() { window.dispatchEvent(new Event('vault:changed')); }

// The registration fields of the chosen category, from the shared registry.
function showFields(values = {}) {
  $('details').replaceChildren(...fieldsFor(form.elements.category.value).map(f => {
    const label = node('label'), input = node(f.type === 'select' ? 'select' : 'input');
    input.name = f.key;
    if (f.type === 'select') input.append(...[['', '—', '—'], ...f.options].map(([value, el, en]) => { const o = node('option', [el, en]); o.value = value; return o; }));
    else if (f.type === 'number') Object.assign(input, {type: 'number', min: f.min, max: f.max, step: f.step});
    else input.maxLength = 120;
    input.value = values[f.key] ?? '';
    label.append(node('span', [f.el, f.en]), input);
    return label;
  }));
  update();
}
const number = name => { const v = form.elements[name]?.value; return v === undefined || v === '' ? undefined : Number(v); };
const inputs = names => Object.fromEntries(names.map(n => [n, number(n)]));
const metal = () => metalValue(inputs(['weight_g', 'purity', 'spot', 'premium']));
const stone = () => caratValue(inputs(['carat', 'price_per_carat']));
const median = () => { try { return comparables($('comps').value); } catch { return NaN; } };
// Live results of the calculators and profit or loss of the values in the form.
function update() {
  const has = name => !!form.elements[name];
  $('metal-tool').hidden = !has('spot'); $('carat-tool').hidden = !has('price_per_carat');
  const show = (id, v) => put($(id), v === null ? '—' : Number.isNaN(v) ? ['Μη έγκυρη εισαγωγή', 'Invalid input'] : fmt(v));
  show('metal-value', metal()); show('carat-value', stone()); show('comps-value', median());
  const cost = number('cost'), value = number('value');
  show('item-gain', null);
  if (Number.isFinite(cost) && Number.isFinite(value)) put($('item-gain'), signed(gain({cost, value})));
}
function reset() {
  edit = null; form.reset(); $('comps').value = ''; showFields();
  put($('form-heading'), ['Νέο αντικείμενο', 'New item']); $('cancel-edit').hidden = true;
}
function start(r) {
  edit = r.id;
  for (const k of ['name', 'category', 'cost', 'value', 'notes']) form.elements[k].value = r[k];
  showFields(r.details);
  put($('form-heading'), ['Επεξεργασία αντικειμένου', 'Edit item']); $('cancel-edit').hidden = false; form.elements.name.focus();
}

// What a card shows for one detail: the label and the value, both translatable.
const described = r => fieldsFor(r.category).filter(f => r.details[f.key] !== undefined).map(f => {
  const option = f.options?.find(o => o[0] === r.details[f.key]);
  return {label: [f.el + ': ', f.en + ': '], value: option ? [option[1], option[2]] : String(r.details[f.key])};
});
const searchable = r => {
  const c = category(r.category);
  return [r.name, c.el, c.en, ...described(r).flatMap(d => [d.value].flat())].join(' ').toLocaleLowerCase('el');
};
// Photographs live outside the item: the first one shows on the card, the panel opens on request.
const open = new Set(), firsts = new Map(), panels = new Map();
const linked = () => configured && !!session() && meta().userId === session()?.user.id;
async function loadFirsts() {
  if (!FEATURES.media) return;
  try { const all = await photos.list('vault'); firsts.clear(); for (const a of all) { const f = firsts.get(a.ref) ?? {first: a, n: 0}; f.n++; if (a.role === 'front' && f.first.role !== 'front') f.first = a; firsts.set(a.ref, f); } } catch { return; }
  for (const n of document.querySelectorAll('[data-photos]')) summary(n);
}
function summary(n) {
  const f = firsts.get(n.dataset.photos), [image, button] = n.children;
  put(button, [`Φωτογραφίες (${f?.n ?? 0})`, `Photos (${f?.n ?? 0})`]); button.setAttribute('aria-expanded', String(open.has(n.dataset.photos)));
  if (image.dataset.id !== (f?.first.id ?? '')) { image.dataset.id = f?.first.id ?? ''; image.replaceChildren(...(f ? [picture(() => photos.blob(f.first, 'thumb'), ROLES[f.first.role], f.first.width, f.first.height)] : [])); }
}
function photoRow(r) {
  const box = node('div'), image = node('span'), button = node('button'), place = node('div');
  box.dataset.photos = r.id; box.className = 'photo-row'; button.type = 'button'; box.append(image, button);
  // The panel survives a new drawing of the list: a photograph that is being chosen must not be lost when a sync ends.
  const panel = () => {
    const cloud = linked(), old = panels.get(r.id); if (old?.cloud === cloud) return old.panel;
    const made = photoPanel({module: 'vault', ref: r.id, roles: ['front', 'reverse', 'edge', 'certificate', 'detail'], cloud, open: !firsts.has(r.id)}); panels.set(r.id, {cloud, panel: made}); return made;
  };
  const fill = () => place.replaceChildren(...(open.has(r.id) ? [panel()] : []));
  button.addEventListener('click', () => { if (open.delete(r.id)) panels.delete(r.id); else open.add(r.id); summary(box); fill(); });
  summary(box); fill(); return [box, place];
}
function card(r) {
  const c = category(r.category), a = node('article'), actions = node('div'), list = node('ul');
  a.className = 'card'; list.className = 'details';
  list.append(...described(r).map(d => { const li = node('li'); li.append(node('span', d.label), node('span', d.value)); return li; }));
  const money = node('p'), result = node('p');
  money.append(node('span', ['Κόστος ', 'Cost ']), fmt(r.cost) + ' · ', node('span', ['Εκτίμηση ', 'Estimate ']), fmt(r.value));
  result.append(node('span', ['Κέρδος / ζημία ', 'Profit / loss ']), signed(gain(r)));
  a.append(node('small', [c.el, c.en]), node('h3', r.name), money, result, list);
  if (r.notes) a.append(node('p', r.notes));
  const [photo, panel] = FEATURES.media ? photoRow(r) : [];
  if (photo) a.append(photo);
  const change = node('button', ['Επεξεργασία', 'Edit']); change.addEventListener('click', () => start(r));
  const del = node('button', ['Διαγραφή', 'Delete']);
  del.addEventListener('click', () => {
    if (!confirm(firsts.has(r.id) ? L('Διαγραφή αυτού του αντικειμένου και των φωτογραφιών του;', 'Delete this item and its photos?') : L('Διαγραφή αυτού του αντικειμένου;', 'Delete this item?'))) return;
    try { save(rows.filter(x => x.id !== r.id)); if (FEATURES.media) photos.prune([r.id]).catch(report); if (edit === r.id) reset(); say('Διαγράφηκε.', 'Deleted.'); } catch (e) { report(e); }
  });
  actions.className = 'actions'; actions.append(change, del); a.append(actions);
  if (panel) a.append(panel); // last, so that its buttons are not mistaken for those of the item
  return a;
}
function render() {
  const t = totals(rows);
  $('count').textContent = t.count; $('cost').textContent = fmt(t.cost); $('value').textContent = fmt(t.value);
  const q = $('filter').value.toLocaleLowerCase('el');
  const filtered = rows.filter(r => searchable(r).includes(q));
  $('items').replaceChildren(...(filtered.length ? filtered.map(card) : [node('p', ['Δεν βρέθηκαν αντικείμενα.', 'No items found.'])]));
}

form.addEventListener('submit', e => {
  e.preventDefault();
  try {
    if (!edit && rows.length >= MAX_ITEMS) throw Object.assign(new Error('Συμπληρώθηκε το τοπικό όριο 1000 αντικειμένων.'), {en: 'The local limit of 1000 items is reached.'});
    const data = Object.fromEntries(new FormData(form));
    data.details = Object.fromEntries(fieldsFor(data.category).map(f => [f.key, data[f.key]]));
    const r = item(data, edit || crypto.randomUUID());
    save(edit ? rows.map(x => x.id === edit ? r : x) : [...rows, r]); reset(); say('Αποθηκεύτηκε σε αυτόν τον browser.', 'Saved in this browser.');
  } catch (err) { report(err); }
});
form.elements.category.addEventListener('change', () => showFields());
form.addEventListener('input', update);
$('comps').addEventListener('input', update);
for (const [id, result] of [['use-metal', metal], ['use-carat', stone], ['use-comps', median]]) $(id).addEventListener('click', () => {
  const v = result();
  if (!Number.isFinite(v)) return say('Συμπλήρωσε πρώτα τα πεδία του υπολογισμού.', 'Fill in the fields of the calculation first.');
  form.elements.value.value = v; update();
});
$('cancel-edit').addEventListener('click', reset);
$('filter').addEventListener('input', render);
$('export').addEventListener('click', () => {
  const u = URL.createObjectURL(new Blob([encode(rows)], {type: 'application/json'}));
  const a = document.createElement('a'); a.href = u; a.download = 'coinvault-backup.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000); say('Το αντίγραφο δημιουργήθηκε.', 'The backup was created.');
});
$('import').addEventListener('change', async e => {
  try {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 2 * 1024 * 1024) throw Object.assign(new Error('Μέγιστο μέγεθος 2MB.'), {en: 'Maximum size is 2MB.'});
    const next = decode(await f.text());
    if (!confirm(L(`Η εισαγωγή θα αντικαταστήσει ${rows.length} εγγραφές. Έχεις κρατήσει αντίγραφο;`, `The import will replace ${rows.length} records. Have you kept a backup?`))) return;
    const gone = rows.filter(r => !next.some(x => x.id === r.id)).map(r => r.id);
    localStorage.setItem(key, encode(next)); available = true; rows = next; reset(); render(); if (FEATURES.media) await photos.prune(gone); changed();
    say(`Εισήχθησαν ${rows.length} εγγραφές.`, `${rows.length} records imported.`);
  } catch (err) {
    say('Η εισαγωγή απέτυχε: ' + err.message, 'Import failed: ' + (err.en ?? err.message));
  } finally { e.target.value = ''; }
});
$('clear').addEventListener('click', () => {
  if (!confirm(L(FEATURES.media ? 'Να διαγραφούν οριστικά όλα τα τοπικά αντικείμενα και οι φωτογραφίες τους; Οι κανονικές φωτογραφίες που υπάρχουν μόνο εδώ χάνονται.' : 'Να διαγραφούν οριστικά όλα τα τοπικά αντικείμενα;', FEATURES.media ? 'Permanently delete all local items and their photos? Normal photos that exist only here are lost.' : 'Permanently delete all local items?'))) return;
  try { localStorage.removeItem(key); if (FEATURES.media) photos.forget().catch(report); rows = []; available = true; reset(); render(); say('Διαγράφηκαν τα τοπικά δεδομένα.', 'Local data deleted.'); }
  catch (e) { report(e); }
});
function calc() {
  try { put($('profit'), fmt(profit(Object.fromEntries(['sale', 'buy', 'fee', 'other'].map(id => [id, $(id).value]))))); }
  catch { put($('profit'), ['Μη έγκυρη εισαγωγή', 'Invalid input']); }
}
// Another tab wrote the vault: reload it, so the next save here does not drop that change.
window.addEventListener('storage', e => {
  if (e.key !== key && e.key !== null) return;
  load();
  if (edit && !rows.some(r => r.id === edit)) { reset(); say('Το αντικείμενο που επεξεργαζόσουν διαγράφηκε σε άλλη καρτέλα.', 'The item you were editing was deleted in another tab.'); }
  render();
});
// Amounts are formatted for the chosen language.
window.addEventListener('cv:lang', () => { render(); calc(); update(); });
for (const id of ['sale', 'buy', 'fee', 'other']) $(id).addEventListener('input', calc);
window.addEventListener('photos:changed', loadFirsts);
showFields(); render(); calc(); loadFirsts();
const canImportCSV=()=>available && !(configured && (session() || meta().userId));
mountImporter($('csv-import'),{
 getRows:()=>rows,
 readSnapshot:()=>localStorage.getItem(key),
 canImport:canImportCSV,
 append:items=>{
  if(!canImportCSV())throw Object.assign(Error('Η εισαγωγή δεν είναι διαθέσιμη.'),{en:'Import is unavailable.'});
  // Re-read the stored vault before appending, and validate the full proposed backup.
  const current=localStorage.getItem(key), prior=current?decode(current):[];
  if(encode(prior)!==encode(rows))throw Object.assign(Error('Η συλλογή άλλαξε. Κάνε νέα προεπισκόπηση.'),{en:'Collection changed. Preview again.'});
  save(decode(encode([...prior,...items])));
 }
});
