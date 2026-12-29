import {MAX_ITEMS, item, decode, encode, profit} from './model.mjs';
import {COMMON, stateOf, tagsOf, paid, result, collection, byCategory, splitSale, withTags, withoutTags, toEuro, rateFor, check, dated, knows, withZeros, UNKNOWN} from './records.mjs';
import {duplicates} from './import-csv.mjs';
import * as past from './history.mjs';
import * as copies from './copies.mjs';
import {download} from './ui.mjs';
import {mountImporter} from './import-ui.mjs';
import {category, fieldsFor} from './categories.mjs';
import {described, fmt, signed, day} from './describe.mjs';
import {metalValue, caratValue, comparables} from './valuation.mjs';
import {L, put} from './i18n.mjs';
import {FEATURES} from './config.mjs';
import {configured, session, meta, sync, message, MESSAGES} from './cloud.mjs';
import * as photos from './photos.mjs';
import {photoPanel, picture, ROLES} from './photos-ui.js';
const key = 'coinvault-alpha-v1';
const $ = id => document.getElementById(id);
const form = $('item-form');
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

// One labelled input for a field of the registry or a shared one.
function control(f, value) {
  const label = node('label'), input = node(f.type === 'select' ? 'select' : f.long ? 'textarea' : 'input');
  input.name = f.key;
  if (f.type === 'select') input.append(...[['', ...(f.empty ?? ['—', '—'])], ...f.options].map(o => option(...o)));
  else if (f.type === 'number' || f.type === 'money') Object.assign(input, {type: 'number', min: f.min, max: f.max, step: f.step});
  else if (f.type === 'date') input.type = 'date';
  else input.maxLength = f.chars ?? 120;
  if (f.long) input.rows = 2;
  input.value = value ?? '';
  label.append(node('span', [f.el, f.en]), input);
  return label;
}
function option(value, el, en) { const o = node('option', [el, en]); o.value = value; return o; }
// The registration fields of the chosen category, from the shared registry.
function showFields(values = {}) {
  $('details').replaceChildren(...fieldsFor(form.elements.category.value).map(f => control(f, values[f.key])));
  update();
}
// The fields that every category shares: which list, purchase, sale.
function showCommon(values = {}) {
  for (const [group, box] of [['list', 'list-fields'], ['estimate', 'estimate-fields'], ['purchase', 'purchase-fields'], ['currency', 'currency-fields'], ['provenance', 'provenance-fields'], ['sale', 'sale-fields']]) $(box).replaceChildren(...COMMON.filter(f => f.group === group).map(f => control(f, values[f.key])));
  form.elements.valued_on.max = past.today(); form.elements.sold_price.required = true; for (const [box, groups] of [['purchase-box', ['purchase', 'currency']], ['provenance-box', ['provenance']]]) $(box).open = COMMON.some(f => groups.includes(f.group) && values[f.key] !== undefined);
  showCurrency(); showSale();
}
// Hidden sale fields are disabled: they are neither required nor saved.
function showSale() { const box = $('sale-box'); box.hidden = box.disabled = form.elements.status.value !== 'sold'; showPart(); }
// The amount and the rate exist only for a currency other than the euro.
function showCurrency() {
  const on = !!form.elements.buy_currency.value;
  for (const k of ['buy_amount', 'buy_rate']) { const x = form.elements[k]; x.disabled = !on; x.closest('label').hidden = !on; }
  form.elements.buy_amount.required = on; $('currency-note').hidden = !on;
}
// The rate gives the euros. Euros that the person types give the rate.
function convert(changed) {
  if (!form.elements.buy_currency.value) return;
  const amount = number('buy_amount'), fill = (name, v) => { if (Number.isFinite(v)) form.elements[name].value = v; };
  if (changed === 'cost') fill('buy_rate', rateFor(amount, number('cost'))); else if (['buy_amount', 'buy_rate'].includes(changed)) fill('cost', toEuro(amount, number('buy_rate')));
}
// Several pieces are being sold now: the person says how many. A sale that is already recorded is not split again.
function showPart() {
  const q = number('quantity'), was = rows.find(r => r.id === edit), part = $('part'), on = form.elements.status.value === 'sold' && Number.isInteger(q) && q > 1 && !(was && stateOf(was) === 'sold');
  $('part-box').hidden = !on; part.disabled = !on; part.required = on; part.max = on ? q : ''; if (!on) part.value = '';
}
// The number of sold pieces, when it is fewer than all of them.
const partial = () => { const n = Number($('part').value); return !$('part').disabled && $('part').value && n < number('quantity') ? n : null; };
const number = name => { const v = form.elements[name]?.value; return v === undefined || v === '' ? undefined : Number(v); };
const inputs = names => Object.fromEntries(names.map(n => [n, number(n)]));
const metal = () => metalValue(inputs(['weight_g', 'purity', 'spot', 'premium']));
const stone = () => caratValue(inputs(['carat', 'price_per_carat']));
const median = () => { try { return comparables($('comps').value); } catch { return NaN; } };
const written = () => ({cost: number('cost') !== undefined, value: number('value') !== undefined});
// Live results of the calculators and profit or loss of the values in the form.
function update() {
  const has = name => !!form.elements[name];
  $('metal-tool').hidden = !has('spot'); $('carat-tool').hidden = !has('price_per_carat');
  const show = (id, v) => put($(id), v === null ? '—' : Number.isNaN(v) ? ['Μη έγκυρη εισαγωγή', 'Invalid input'] : fmt(v));
  show('metal-value', metal()); show('carat-value', stone()); show('comps-value', median());
  const r = withZeros({cost: number('cost') ?? 0, value: number('value') ?? 0, details: {status: form.elements.status.value || undefined, ...inputs(['buy_costs', 'sold_price', 'sell_costs'])}}, written());
  let net = null;
  try { r.details.quantity = number('quantity'); net = result(partial() === null ? r : splitSale(r, partial(), '')[1]); } catch { /* a number that is still being typed */ }
  put($('item-gain'), r.details.status === 'wish' ? '—' : Number.isFinite(net) ? signed(net) : UNKNOWN); // null or a number that is still being typed
}
function reset() {
  edit = null; form.reset(); $('comps').value = ''; showCommon(); showFields();
  put($('form-heading'), ['Νέο αντικείμενο', 'New item']); $('cancel-edit').hidden = true;
}
function start(r) {
  bulk(false); edit = r.id;
  for (const k of ['name', 'category', 'notes']) form.elements[k].value = r[k]; for (const k of ['cost', 'value']) form.elements[k].value = knows(r, k) ? r[k] : '';
  showCommon(r.details); showFields(r.details);
  put($('form-heading'), ['Επεξεργασία αντικειμένου', 'Edit item']); $('cancel-edit').hidden = false; form.elements.name.focus();
}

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
  if (chosen) { const pick = node('label'), box = node('input'); pick.className = 'pick'; box.type = 'checkbox'; box.checked = chosen.has(r.id); box.addEventListener('change', () => { if (box.checked) chosen.add(r.id); else chosen.delete(r.id); counted(); }); pick.append(box, node('span', ['Επιλογή', 'Select']), node('span', ' ' + r.name)); a.append(pick); }
  list.append(...described(r).map(d => { const li = node('li'); li.append(node('span', d.label), node('span', d.value)); return li; }));
  const amount = (k, x) => node('span', knows(r, k) ? fmt(x) : UNKNOWN), money = node('p'), outcome = node('p'), state = stateOf(r), net = result(r), price = r.details.sold_price;
  if (state === 'wish') money.append(node('span', ['Εκτίμηση ', 'Estimate ']), amount('value', r.value));
  else money.append(node('span', ['Κόστος ', 'Cost ']), amount('cost', paid(r)), ' · ', ...(state === 'sold' ? [node('span', ['Πουλήθηκε για ', 'Sold for ']), price === undefined ? '—' : fmt(price)] : [node('span', ['Εκτίμηση ', 'Estimate ']), amount('value', r.value)]));
  if (state !== 'wish') outcome.append(node('span', ['Κέρδος / ζημία ', 'Profit / loss ']), node('span', net === null ? UNKNOWN : signed(net)));
  const mark = {wish: [' · Επιθυμία', ' · Wish'], sold: [' · Πουλήθηκε', ' · Sold']}[state] ?? ['', ''];
  a.append(node('small', [c.el + mark[0], c.en + mark[1]]), node('h3', r.name), money, outcome, list);
  if (COMMON.some(f => f.group === 'provenance' && r.details[f.key] !== undefined)) { const p = node('p', ['Η προέλευση είναι δική σου δήλωση. Δεν αποδεικνύει γνησιότητα.', 'The provenance is your own statement. It does not prove authenticity.']); p.className = 'muted'; a.append(p); }
  if (r.notes) a.append(node('p', r.notes));
  const [photo, panel] = FEATURES.media ? photoRow(r) : [];
  if (photo) a.append(photo);
  const change = node('button', ['Επεξεργασία', 'Edit']); change.addEventListener('click', () => start(r));
  const del = node('button', ['Διαγραφή', 'Delete']);
  del.addEventListener('click', () => {
    if (!confirm(firsts.has(r.id) ? L('Διαγραφή αυτού του αντικειμένου και των φωτογραφιών του;', 'Delete this item and its photos?') : L('Διαγραφή αυτού του αντικειμένου;', 'Delete this item?'))) return;
    try { save(rows.filter(x => x.id !== r.id)); if (FEATURES.media) photos.prune([r.id]).catch(report); if (edit === r.id) reset(); say('Διαγράφηκε.', 'Deleted.'); } catch (e) { report(e); }
  });
  // The next step of a record: a wish is bought, an owned item is sold. It opens the form, nothing is saved yet.
  const next = {wish: [['Το αγόρασα', 'I bought it'], '', 'cost'], owned: [['Πουλήθηκε', 'Sold'], 'sold', 'sold_price']}[state], move = [];
  if (next) { const b = node('button', next[0]); b.addEventListener('click', () => { start(r); form.elements.status.value = next[1]; showSale(); update(); form.elements[next[2]].focus(); }); move.push(b); }
  actions.className = 'actions'; actions.append(change, ...move, del); a.append(actions);
  if (panel) a.append(panel); // last, so that its buttons are not mistaken for those of the item
  return a;
}
const STATES = {owned: ['Στη συλλογή μου', 'In my collection'], wish: ['Επιθυμίες', 'Wishes'], sold: ['Πουλημένα', 'Sold'], twins: ['Πιθανές διπλές', 'Possible duplicates'], '': ['Όλα', 'All']};
// Keeps the choice of the person when it still exists.
function choose(id, options) { const box = $(id), old = box.options.length ? box.value : options[0][0]; box.replaceChildren(...options.map(o => option(...o))); if (options.some(o => o[0] === old)) box.value = old; }
function render() {
  reminder(); askToKeep();
  const t = collection(rows);
  $('count').textContent = t.owned; $('cost').textContent = fmt(t.cost); $('value').textContent = fmt(t.value);
  $('sales').hidden = !t.sold; $('realized').textContent = t.sold > t.unpriced + t.uncosted ? signed(t.realized) : '—';
  const count = (...all) => { const some = all.filter(([n]) => n); return some.length ? [1, 2].map(i => some.map(x => `${x[i]}: ${x[0]}`).join(' · ')) : ''; };
  put($('unpriced'), count([t.unpriced, 'Χωρίς τιμή πώλησης', 'Without a sale price'], [t.uncosted, 'Με άγνωστο κόστος', 'With an unknown cost']));
  put($('no-cost'), count([t.noCost, 'Με άγνωστο κόστος', 'With an unknown cost'])); put($('no-value'), count([t.noValue, 'Χωρίς εκτίμηση', 'Without an estimate']));
  $('gain').textContent = t.counted ? signed(t.gain) : '—'; put($('gain-note'), t.owned > t.counted ? [`Από ${t.counted} με γνωστά ποσά`, `From ${t.counted} with known amounts`] : '');
  const twins = duplicates(rows), n = {...t, '': rows.length, twins: twins.length}, tags = new Map(rows.flatMap(tagsOf).map(x => [x.toLocaleLowerCase('el'), x]));
  choose('filter-state', ['owned', 'wish', 'sold', ...(twins.length ? ['twins'] : []), ''].map(k => [k, ...STATES[k].map(x => `${x} (${n[k]})`)]));
  choose('filter-category', [['', 'Όλες οι κατηγορίες', 'All categories'], ...[...new Set(rows.map(r => r.category))].map(v => [v, category(v).el, category(v).en])]);
  choose('filter-tag', [['', 'Όλες οι ετικέτες', 'All tags'], ...[...tags].sort().map(([k, x]) => [k, x, x])]);
  chart(); history(t);
  const q = $('filter').value.toLocaleLowerCase('el'), [state, kind, tag] = ['filter-state', 'filter-category', 'filter-tag'].map(id => $(id).value);
  const filtered = (state === 'twins' ? twins : rows).filter(r => (!state || state === 'twins' || stateOf(r) === state) && (!kind || r.category === kind) && (!tag || tagsOf(r).some(x => x.toLocaleLowerCase('el') === tag)) && searchable(r).includes(q));
  $('twins-note').hidden = state !== 'twins'; visible = filtered.map(r => r.id);
  if (chosen) { chosen = new Set(visible.filter(id => chosen.has(id))); counted(); } // what a filter hides is not changed by accident
  $('items').replaceChildren(...(filtered.length ? filtered.map(card) : [node('p', ['Δεν βρέθηκαν αντικείμενα.', 'No items found.'])]));
}
// ---------- the same change to many records ----------
let chosen = null, visible = []; // null: the selection is closed
function counted() { put($('bulk-count'), [`Επιλεγμένα: ${chosen.size} από ${visible.length} που φαίνονται`, `Selected: ${chosen.size} of ${visible.length} shown`]); }
function bulk(on) {
  if (!!chosen === on) return;
  chosen = on ? new Set() : null; $('bulk').hidden = !on; $('bulk-tag').value = ''; $('bulk-toggle').setAttribute('aria-expanded', String(on));
  put($('bulk-toggle'), on ? ['Τέλος επιλογής', 'End selection'] : ['Επιλογή πολλών', 'Select many']); render();
}
function many(change, done) {
  try {
    if (!chosen.size) return say('Διάλεξε πρώτα αντικείμενα.', 'Select items first.');
    if (!$('bulk-tag').value.split(',').some(t => t.trim())) return say('Γράψε πρώτα την ετικέτα.', 'Type the tag first.');
    const next = rows.map(r => { if (!chosen.has(r.id)) return r; const x = change(r, $('bulk-tag').value); return item(x, x.id); }), n = next.filter((r, i) => encode([r]) !== encode([rows[i]])).length;
    if (n) save(next); done(n);
  } catch (e) { report(e); }
}
// Days with a change of the totals. The history is not part of the cloud copy.
function history(t) {
  if (!available) return;
  const list = past.load(), next = past.addPoint(list, past.today(), t); if (next !== list) past.store(next);
  $('history-box').hidden = next.length < 2;
  if (next.length > 1) past.draw($('history'), next, {money: fmt, day: d => [day(d, 'el-GR'), day(d, 'en-IE')]});
}
// One bar for each category. Every bar carries its number, so the chart is also its own table.
function chart() {
  const list = byCategory(rows), top = list[0]?.value ?? 0;
  $('chart-box').hidden = !top;
  $('chart').replaceChildren(...list.map(x => {
    const li = node('li'), bar = node('i'), c = category(x.category); bar.style.width = `${top ? x.value / top * 100 : 0}%`; bar.setAttribute('aria-hidden', 'true');
    li.append(node('span', [c.el, c.en]), node('strong', fmt(x.value)), bar, node('small', [`Καταχωρίσεις: ${x.count} · Κόστος: ${fmt(x.cost)}${x.noValue ? ` · Χωρίς εκτίμηση: ${x.noValue}` : ''}`, `Records: ${x.count} · Cost: ${fmt(x.cost)}${x.noValue ? ` · Without an estimate: ${x.noValue}` : ''}`])); return li;
  }));
}
// A record that was just saved must be visible: a filter that hides it is opened.
function reveal(r) {
  if ($('filter-state').value && $('filter-state').value !== stateOf(r)) $('filter-state').value = stateOf(r);
  if ($('filter-category').value && $('filter-category').value !== r.category) $('filter-category').value = '';
  if ($('filter-tag').value && !tagsOf(r).some(x => x.toLocaleLowerCase('el') === $('filter-tag').value)) $('filter-tag').value = '';
  render();
}

form.addEventListener('submit', e => {
  e.preventDefault();
  try {
    const data = Object.fromEntries(new FormData(form));
    data.details = Object.fromEntries([...fieldsFor(data.category), ...COMMON].map(f => [f.key, data[f.key]]));
    // A purchase in another currency with only the euros: the rate follows from them.
    if (data.buy_currency && !data.buy_rate) { const rate = rateFor(number('buy_amount'), number('cost')); if (Number.isFinite(rate)) data.details.buy_rate = rate; }
    const old = rows.find(x => x.id === edit), r = check(dated(old, withZeros(item({...data, cost: data.cost || 0, value: data.value || 0}, edit || crypto.randomUUID()), written()), past.today()));
    if (old && stateOf(old) === 'sold' && stateOf(r) !== 'sold' && !confirm(L('Το αντικείμενο δεν θα είναι πια πουλημένο. Θα σβηστούν τα στοιχεία της πώλησης. Συνέχεια;', 'The item will no longer be sold. The sale details will be erased. Continue?'))) return;
    const n = partial(), made = n === null ? [r] : splitSale(r, n, crypto.randomUUID()).map(x => item(x, x.id)), total = r.details.quantity;
    if (rows.length - (edit ? 1 : 0) + made.length > MAX_ITEMS) throw Object.assign(new Error('Συμπληρώθηκε το τοπικό όριο 1000 αντικειμένων.'), {en: 'The local limit of 1000 items is reached.'});
    save(edit ? rows.flatMap(x => x.id === edit ? made : [x]) : [...rows, ...made]); reveal(made.at(-1)); reset();
    if (n === null) say('Αποθηκεύτηκε σε αυτόν τον browser.', 'Saved in this browser.'); else say(`Πουλήθηκαν ${n} από ${total}. Στη συλλογή έμειναν ${total - n}.`, `${n} of ${total} sold. ${total - n} stay in the collection.`);
  } catch (err) { report(err); }
});
form.elements.category.addEventListener('change', () => showFields());
form.addEventListener('input', e => { convert(e.target.name); showPart(); update(); });
$('currency-fields').addEventListener('change', e => { if (e.target.name === 'buy_currency') { form.elements.buy_rate.value = ''; showCurrency(); } }); // a rate belongs to one currency
$('list-fields').addEventListener('change', () => { showSale(); update(); });
$('comps').addEventListener('input', update);
$('valued-today').addEventListener('click', () => { form.elements.valued_on.value = past.today(); });
for (const [id, result] of [['use-metal', metal], ['use-carat', stone], ['use-comps', median]]) $(id).addEventListener('click', () => {
  const v = result();
  if (!Number.isFinite(v)) return say('Συμπλήρωσε πρώτα τα πεδία του υπολογισμού.', 'Fill in the fields of the calculation first.');
  form.elements.value.value = v; update();
});
$('cancel-edit').addEventListener('click', reset);
for (const id of ['filter', 'filter-state', 'filter-category', 'filter-tag']) $(id).addEventListener('input', render);
$('bulk-toggle').addEventListener('click', () => { if (!chosen && edit) return say('Αποθήκευσε ή ακύρωσε πρώτα την επεξεργασία.', 'Save or cancel the edit first.'); bulk(!chosen); });
$('bulk-all').addEventListener('click', () => { chosen = new Set(visible); render(); });
$('bulk-add').addEventListener('click', () => many(withTags, n => say(`Η ετικέτα μπήκε σε ${n} αντικείμενα.`, `The tag was added to ${n} items.`)));
$('bulk-drop').addEventListener('click', () => many(withoutTags, n => say(`Η ετικέτα αφαιρέθηκε από ${n} αντικείμενα.`, `The tag was removed from ${n} items.`)));
// The person confirms that the estimates were checked. The amounts stay as they are.
$('bulk-valued').addEventListener('click', () => {
  const now = past.today(), due = r => chosen.has(r.id) && knows(r, 'value') && stateOf(r) === 'owned' && r.details.valued_on !== now, n = rows.filter(due).length;
  if (!chosen.size) return say('Διάλεξε πρώτα αντικείμενα.', 'Select items first.'); if (!n) return say('Τα επιλεγμένα δεν έχουν εκτίμηση ή έχουν ήδη σημερινή ημερομηνία.', 'The selected items have no estimate or already have today’s date.');
  if (!confirm(L(`Έλεγξες σήμερα τις εκτιμήσεις ${n} αντικειμένων; Τα ποσά δεν αλλάζουν.`, `Did you check the estimates of ${n} items today? The amounts do not change.`))) return;
  try { save(rows.map(r => due(r) ? check({...r, details: {...r.details, valued_on: now}}) : r)); say(`Η ημερομηνία ελέγχου έγινε σημερινή σε ${n} αντικείμενα.`, `The check date is now today for ${n} items.`); } catch (e) { report(e); }
});
$('bulk-delete').addEventListener('click', () => {
  const ids = [...chosen]; if (!ids.length) return say('Διάλεξε πρώτα αντικείμενα.', 'Select items first.');
  const pictures = ids.reduce((t, id) => t + (firsts.get(id)?.n ?? 0), 0);
  if (!confirm(L(`Οριστική διαγραφή ${ids.length} αντικειμένων${pictures ? ` και ${pictures} φωτογραφιών τους` : ''};`, `Permanently delete ${ids.length} items${pictures ? ` and their ${pictures} photos` : ''}?`))) return;
  try { save(rows.filter(r => !ids.includes(r.id))); if (FEATURES.media) photos.prune(ids).catch(report); say(`Διαγράφηκαν ${ids.length} αντικείμενα.`, `${ids.length} items deleted.`); } catch (e) { report(e); }
});
async function backup() {
  const kept = rows, now = past.today();
  if (!await download('coinvault-backup.json', encode(kept, past.load()))) return say('Δεν δημιουργήθηκε αντίγραφο.', 'No backup was created.');
  if (available && kept.length) { copies.note(kept, now); reminder(); }
  say('Το αντίγραφο δημιουργήθηκε. Έλεγξε ότι υπάρχει στα «Αρχεία» ή στις λήψεις σου.', 'The backup was created. Check that it is in “Files” or in your downloads.');
}
// The last backup of this device. A collection that is linked to an account also exists in the cloud, so nobody is reminded.
const AGO = n => n === 0 ? ['σήμερα', 'today'] : n === 1 ? ['χθες', 'yesterday'] : [`πριν από ${n} ημέρες`, `${n} days ago`];
let kept = null; // the answer of the browser about keeping the data
function reminder() {
  $('backup-box').hidden = !available || !rows.length; if ($('backup-box').hidden) return;
  const {days, changes, due} = copies.look(rows, past.today()), linked = configured && !!meta().userId, warn = due && !linked, ago = days === null ? null : AGO(days);
  const since = changes === 0 ? ['Καμία αλλαγή από τότε.', 'No changes since then.'] : changes === 1 ? ['1 αλλαγή από τότε.', '1 change since then.'] : [`${changes} αλλαγές από τότε.`, `${changes} changes since then.`];
  put($('backup-state'), ago ? [`Τελευταίο αντίγραφο σε αυτή τη συσκευή: ${ago[0]}. ${since[0]}`, `Last backup on this device: ${ago[1]}. ${since[1]}`] : ['Δεν υπάρχει γνωστό αντίγραφο από αυτή τη συσκευή.', 'No backup from this device is known.']);
  $('backup-box').classList.toggle('due', warn); $('backup-due').hidden = !warn;
  put($('backup-kept'), kept === null || linked ? '' : kept ? ['Ο browser δέχτηκε να μη σβήνει μόνος του τα δεδομένα. Το αντίγραφο είναι πάλι απαραίτητο, π.χ. αν χαλάσει η συσκευή.', 'The browser agreed not to clear the data by itself. A backup is still necessary, e.g. if the device breaks.'] : ['Ο browser δεν εγγυάται ότι θα κρατήσει τα δεδομένα. Κράτα αντίγραφο σε αρχείο.', 'The browser does not guarantee that it will keep the data. Keep a backup in a file.']);
}
let asked = false;
function askToKeep() { if (asked || !available || !rows.length) return; asked = true; copies.keep().then(x => { kept = x; reminder(); }); }
$('backup-now').addEventListener('click', backup);
$('export').addEventListener('click', backup);
// The imported file is itself a copy, as old as the file.
const copyDay = f => { const made = past.today(new Date(f.lastModified)), now = past.today(); return made < now ? made : now; };
$('import').addEventListener('change', async e => {
  try {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 2 * 1024 * 1024) throw Object.assign(new Error('Μέγιστο μέγεθος 2MB.'), {en: 'Maximum size is 2MB.'});
    const text = await f.text(), next = decode(text), before = past.readPoints(JSON.parse(text).history);
    if (!confirm(L(`Η εισαγωγή θα αντικαταστήσει ${rows.length} εγγραφές. Έχεις κρατήσει αντίγραφο;`, `The import will replace ${rows.length} records. Have you kept a backup?`))) return;
    const gone = rows.filter(r => !next.some(x => x.id === r.id)).map(r => r.id);
    localStorage.setItem(key, encode(next)); available = true; rows = next; if (before.length) past.store(past.mergePoints(past.load(), before)); if (rows.length) copies.note(rows, copyDay(f)); reset(); render(); if (FEATURES.media) await photos.prune(gone); changed();
    say(`Εισήχθησαν ${rows.length} εγγραφές.`, `${rows.length} records imported.`);
  } catch (err) {
    say('Η εισαγωγή απέτυχε: ' + err.message, 'Import failed: ' + (err.en ?? err.message));
  } finally { e.target.value = ''; }
});
$('clear').addEventListener('click', () => {
  if (!confirm(L(FEATURES.media ? 'Να διαγραφούν οριστικά όλα τα τοπικά αντικείμενα και οι φωτογραφίες τους; Οι κανονικές φωτογραφίες που υπάρχουν μόνο εδώ χάνονται.' : 'Να διαγραφούν οριστικά όλα τα τοπικά αντικείμενα;', FEATURES.media ? 'Permanently delete all local items and their photos? Normal photos that exist only here are lost.' : 'Permanently delete all local items?'))) return;
  try { localStorage.removeItem(key); localStorage.removeItem(past.HISTORY); localStorage.removeItem(copies.COPIES); if (FEATURES.media) photos.forget().catch(report); rows = []; available = true; reset(); render(); say('Διαγράφηκαν τα τοπικά δεδομένα.', 'Local data deleted.'); }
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
showCommon(); showFields(); render(); calc(); loadFirsts();
// A link of the reports page opens one record for editing.
function linkedItem() { const id = new URLSearchParams(location.hash.slice(1)).get('edit'), r = id && rows.find(x => x.id === id); if (!id) return; window.history.replaceState(null, '', location.pathname); if (r) start(r); }
addEventListener('hashchange', linkedItem); linkedItem();
// Whose collection this is: 'local', or the id of the account it is linked to. Another account, or no sign-in, is refused.
function owner(){
 if(!available)throw Object.assign(Error('Η τοπική αποθήκευση δεν είναι διαθέσιμη.'),{en:'Local storage is unavailable.'});
 const id=configured&&meta().userId;if(!id)return 'local';
 const state=!session()?'not_signed_in':session().user.id!==id?'other-account':'';if(state){const [el,en]=MESSAGES[state];throw Object.assign(Error(el),{en});}
 return id;
}
// A linked collection is brought up to date first: only then are the duplicates and the limit of records known.
async function readyForImport(){
 const id=owner();if(id==='local')return id;
 const r=await sync();
 if(r.state!=='ok'){const [el,en]=message(r.state);throw Object.assign(Error('Πρώτα πρέπει να ολοκληρωθεί ο συγχρονισμός. '+el),{en:'The sync must finish first. '+en});}
 if(r.conflicts)throw Object.assign(Error('Λύσε πρώτα τις συγκρούσεις στη σελίδα Λογαριασμός.'),{en:'Resolve the conflicts on the Account page first.'});
 return owner();
}
mountImporter($('csv-import'),{
 getRows:()=>rows,
 readSnapshot:()=>localStorage.getItem(key),
 owner, ready:readyForImport, backup,
 append:items=>{
  owner();
  // Re-read the stored vault before appending, and validate the full proposed backup.
  const current=localStorage.getItem(key), prior=current?decode(current):[];
  if(encode(prior)!==encode(rows))throw Object.assign(Error('Η συλλογή άλλαξε. Κάνε νέα προεπισκόπηση.'),{en:'Collection changed. Preview again.'});
  save(decode(encode([...prior,...items])));
 }
});
