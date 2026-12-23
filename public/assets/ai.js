// AI tools page. Every request goes through the server router; this page holds no key and sets no price.
import {configured, session, needsMfa, askAi, message} from './cloud.mjs';
import {el, span, button, card, field} from './ui.mjs';
import {put, translate} from './i18n.mjs';

const root = document.getElementById('ai');
const status = document.getElementById('ai-status');
const output = document.getElementById('ai-result');
const say = t => { put(status, t); };
const ACTIONS = [['identify', ['Αναγνώριση συλλεκτικού', 'Identify a collectible']], ['valuation', ['Αποτίμηση', 'Valuation']],
  ['grading', ['Βοήθεια διαβάθμισης', 'Grading assistance']], ['counterfeit_risk', ['Ενδείξεις κινδύνου πλαστότητας', 'Counterfeit risk indicators']],
  ['image_analysis', ['Ανάλυση εικόνας (χωρίς αποστολή φωτογραφίας ακόμη)', 'Image analysis (no photo upload yet)']]];
// The same request keeps its key until the server answers, so a repeat after a lost connection is not counted twice.
let pending = null;

function buildForm() {
  const action = el('select', {}, ...ACTIONS.map(([value, label]) => put(el('option', {value}), label)));
  const [textLabel, text] = field(['Περιγραφή του αντικειμένου', 'Description of the item'], {maxLength: 2000, required: true});
  const send = el('button', {type: 'submit', className: 'primary'}, span(['Αποστολή δοκιμής', 'Send test request']));
  return el('form', {onsubmit: async e => {
    e.preventDefault();
    const body = {action: action.value, input: {text: text.value.trim()}, advanced: false};
    const same = JSON.stringify(body);
    if (pending?.same !== same) pending = {same, key: crypto.randomUUID()};
    send.disabled = true; say(['Αποστολή…', 'Sending…']); output.replaceChildren();
    try {
      const r = await askAi({...body, key: pending.key});
      pending = null; show(r); say('');
    } catch (error) {
      if (error.code !== 'offline') pending = null;
      say(message(error.code ?? error.message));
    } finally { send.disabled = false; }
  }}, el('label', {}, span(['Εργαλείο', 'Tool']), action), textLabel, send);
}

function show(r) {
  const source = {model: ['Προσομοιωμένο μοντέλο', 'Simulated model'], cache: ['Αποθηκευμένη απάντηση', 'Saved answer'],
    catalog: ['Κατάλογος', 'Catalog'], demo: ['Παράδειγμα', 'Example']}[r.source] ?? [r.source, r.source];
  output.replaceChildren(card(['Απάντηση', 'Answer'],
    span([r.result.text.el, r.result.text.en], 'p'),
    span([source[0] + '.', source[1] + '.'], 'p'),
    ...(r.demo ? [span(message(r.reason), 'p')] : [])));
}

const blocked = text => root.replaceChildren(card(['Χωρίς πρόσβαση', 'No access'], span(text, 'p'),
  el('a', {href: '/account/', className: 'button'}, span(['Λογαριασμός', 'Account']))));

const form = buildForm(), s = session();
if (!configured || !s) blocked(['Συνδέσου πρώτα από τη σελίδα Λογαριασμός.', 'Sign in first on the Account page.']);
else if (needsMfa(s)) blocked(['Δώσε τον κωδικό δεύτερου παράγοντα στη σελίδα Λογαριασμός.', 'Enter the second factor code on the Account page.']);
else { root.replaceChildren(card(['Δοκίμασε ένα εργαλείο', 'Try a tool'],
  span(['Τα εργαλεία είναι δωρεάν για κάθε μέλος, με ημερήσιο και μηνιαίο όριο χρήσης.', 'The tools are free for every member, with a daily and a monthly limit of use.'], 'p'), form)); translate(root); }
