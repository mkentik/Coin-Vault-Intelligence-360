// Source registry of the admin page. A shared price can exist only for a source with a reviewed licence.
import {rpc} from './cloud.mjs';
import {el, span, button, card, field} from './ui.mjs';
import {put} from './i18n.mjs';

const USES = [['none', 'Καμία', 'None'], ['internal', 'Μόνο εσωτερική σύγκριση', 'Internal comparison only'], ['display', 'Εμφάνιση σε μέλη', 'Display to members']];

function form(s, {run, say, render}) {
  const text = (label, key, max, props = {}) => field(label, {maxLength: max, value: s?.[key] ?? '', ...props});
  const [nl, name] = text(['Όνομα πηγής', 'Name of the source'], 'name', 120, {required: true});
  const [ul, url] = text(['Διεύθυνση (https)', 'Address (https)'], 'url', 500, {type: 'url', pattern: 'https://.*', required: true});
  const [ll, licence] = text(['Άδεια χρήσης', 'Licence'], 'licence', 500, {required: true});
  const [hl, holder] = text(['Κάτοχος δικαιωμάτων', 'Rights holder'], 'rights_holder', 200);
  const [al, attribution] = text(['Κείμενο αναφοράς πηγής', 'Attribution text'], 'attribution', 300);
  const [rl, retention] = field(['Ημέρες διατήρησης (κενό: δεν ορίζεται)', 'Days kept (empty: not set)'], {type: 'number', min: 1, max: 36500, step: 1, value: s?.retention_days ?? ''});
  const use = el('select', {}, ...USES.map(([v, greek, english]) => put(el('option', {value: v}), [greek, english])));
  use.value = s?.allowed_use ?? 'none';
  const allowed = el('input', {type: 'checkbox', checked: s?.usage_allowed ?? false});
  return el('form', {onsubmit: run(async e => {
    e.preventDefault();
    await rpc('admin_save_source', {p: {id: s?.id ?? null, name: name.value, url: url.value, licence: licence.value, rights_holder: holder.value, attribution: attribution.value,
      allowed_use: use.value, retention_days: retention.value === '' ? null : Number(retention.value), usage_allowed: allowed.checked}});
    say(['Η πηγή αποθηκεύτηκε.', 'The source was saved.']); await render();
  })}, nl, ul, ll, hl, al, rl, el('label', {}, span(['Επιτρεπτή χρήση', 'Permitted use']), use),
    el('label', {}, allowed, span([' Έλεγξα γραπτή άδεια και επιτρέπω τη χρήση', ' I checked a written licence and allow the use'])),
    el('button', {type: 'submit'}, span(['Αποθήκευση πηγής', 'Save source'])));
}

export function sourcesSection(sources, tools) {
  const box = card(['Μητρώο πηγών τιμών', 'Register of price sources'],
    span(['Καμία εξωτερική πηγή δεν συνδέεται αυτόματα. Η καταχώριση εδώ δεν κατεβάζει τιμές.', 'No external source is connected automatically. An entry here downloads no prices.'], 'p'),
    ...sources.map(s => el('details', {}, el('summary', {}, el('span', {textContent: s.name + ' · '}),
      span(s.usage_allowed ? ['Επιτρέπεται η χρήση', 'Use allowed'] : ['Δεν επιτρέπεται η χρήση', 'Use not allowed'])), form(s, tools))),
    el('details', {open: !sources.length}, span(['Νέα πηγή', 'New source'], 'summary'), form(null, tools)));
  box.id = 'admin-sources';
  return box;
}
