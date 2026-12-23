// AI tools page. Every request goes through the server router; this page holds no key and sets no price.
import {configured, session, needsMfa, rpc, askAi, message} from './cloud.mjs';
import {el, span, button, card, field} from './ui.mjs';
import {put, translate} from './i18n.mjs';

const root = document.getElementById('ai');
const status = document.getElementById('ai-status');
const output = document.getElementById('ai-result');
const say = t => { put(status, t); };
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { say(message(e.code ?? e.message)); } };
const ACTIONS = [['identify', ['Αναγνώριση συλλεκτικού', 'Identify a collectible']], ['valuation', ['Αποτίμηση', 'Valuation']],
  ['grading', ['Βοήθεια διαβάθμισης', 'Grading assistance']], ['counterfeit_risk', ['Ενδείξεις κινδύνου πλαστότητας', 'Counterfeit risk indicators']],
  ['image_analysis', ['Ανάλυση εικόνας (χωρίς αποστολή φωτογραφίας ακόμη)', 'Image analysis (no photo upload yet)']]];
// The same request keeps its key until the server answers, so a repeat after a lost connection cannot charge twice.
let pending = null;

const account = el('div');

function buildForm() {
  const action = el('select', {}, ...ACTIONS.map(([value, label]) => put(el('option', {value}), label)));
  const [textLabel, text] = field(['Περιγραφή του αντικειμένου', 'Description of the item'], {maxLength: 2000, required: true});
  const advanced = el('input', {type: 'checkbox'});
  const send = el('button', {type: 'submit', className: 'primary'}, span(['Αποστολή δοκιμής', 'Send test request']));
  return el('form', {onsubmit: async e => {
    e.preventDefault();
    const body = {action: action.value, input: {text: text.value.trim()}, advanced: advanced.checked};
    const same = JSON.stringify(body);
    if (pending?.same !== same) pending = {same, key: crypto.randomUUID()};
    send.disabled = true; say(['Αποστολή…', 'Sending…']); output.replaceChildren();
    try {
      const r = await askAi({...body, key: pending.key});
      pending = null; show(r); say('');
      await drawAccount();
    } catch (error) {
      if (error.code !== 'offline') pending = null;
      say(message(error.code ?? error.message));
    } finally { send.disabled = false; }
  }}, el('label', {}, span(['Εργαλείο', 'Tool']), action), textLabel,
    el('label', {}, advanced, span([' Προηγμένο μοντέλο (3 credits, μόνο Intelligence και Dealer)', ' Advanced model (3 credits, Intelligence and Dealer only)'])), send);
}

function show(r) {
  const source = {model: ['Προσομοιωμένο μοντέλο', 'Simulated model'], cache: ['Αποθηκευμένη απάντηση, χωρίς χρέωση', 'Saved answer, not charged'],
    catalog: ['Κατάλογος', 'Catalog'], demo: ['Παράδειγμα, χωρίς χρέωση', 'Example, not charged']}[r.source] ?? [r.source, r.source];
  output.replaceChildren(card(['Απάντηση', 'Answer'],
    span([r.result.text.el, r.result.text.en], 'p'),
    span([`${source[0]}. Credits: ${r.credits}.`, `${source[1]}. Credits: ${r.credits}.`], 'p'),
    ...(r.demo ? [span(message(r.reason), 'p')] : [])));
}

async function drawAccount() {
  const a = await rpc('ai_access');
  const until = a.pass && new Date(a.pass.expires_at);
  account.replaceChildren(card(['Τα credits σου', 'Your credits'],
    span([`Credits: ${a.credits}`, `Credits: ${a.credits}`], 'p'),
    ...(a.plan ? [span([`Δοκιμαστικό πλάνο: ${a.plan}`, `Test plan: ${a.plan}`], 'p')] : []),
    ...(until ? [span([`Discovery Pass έως ${until.toLocaleDateString('el-GR')}`, `Discovery Pass until ${until.toLocaleDateString('en-GB')}`], 'p')]
      : [span(['Discovery Pass: 7 ημέρες, 3 credits, χωρίς κάρτα και χωρίς αυτόματη χρέωση.', 'Discovery Pass: 7 days, 3 credits, no card and no automatic charge.'], 'p'),
        button(['Έναρξη Discovery Pass', 'Start the Discovery Pass'], run(async () => { await rpc('start_discovery_pass'); say(''); await drawAccount(); }))])));
  translate(root);
}

const blocked = text => root.replaceChildren(card(['Χωρίς πρόσβαση', 'No access'], span(text, 'p'),
  el('a', {href: '/account/', className: 'button'}, span(['Λογαριασμός', 'Account']))));

const form = buildForm(), s = session();
if (!configured || !s) blocked(['Συνδέσου πρώτα από τη σελίδα Λογαριασμός.', 'Sign in first on the Account page.']);
else if (needsMfa(s)) blocked(['Δώσε τον κωδικό δεύτερου παράγοντα στη σελίδα Λογαριασμός.', 'Enter the second factor code on the Account page.']);
else { root.replaceChildren(account, card(['Δοκίμασε ένα εργαλείο', 'Try a tool'], form)); translate(root); run(drawAccount)(); }
