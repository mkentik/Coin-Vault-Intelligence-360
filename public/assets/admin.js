import {configured, session, needsMfa, rpc, verifyTotp, authSettings, message} from './cloud.mjs';
import {el, button, card, field} from './ui.mjs';

const root = document.getElementById('admin');
const status = document.getElementById('admin-status');
const say = t => { status.textContent = t; };
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { say(message(e.code ?? e.message)); if (e.code === 'not_signed_in' && !session()) await render(); } };
const PLANS = ['', 'starter', 'collector', 'intelligence', 'dealer'];

function row(u) {
  const amount = el('input', {type: 'number', min: 1, max: 1000, value: 3});
  amount.setAttribute('aria-label', 'Credits για ' + u.email);
  const plan = el('select', {}, ...PLANS.map(p => el('option', {value: p, textContent: p || 'Δωρεάν'})));
  plan.value = u.plan ?? '';
  plan.setAttribute('aria-label', 'Δοκιμαστικό πλάνο για ' + u.email);
  plan.addEventListener('change', run(async () => { await rpc('admin_set_test_plan', {p_user: u.id, p_plan: plan.value || null}); say('Το πλάνο άλλαξε.'); await render(); }));
  return el('article', {className: 'card'}, el('h3', {textContent: u.email}),
    el('p', {textContent: `Αντικείμενα: ${u.item_count} · Credits: ${u.credits}${u.suspended ? ' · Σε αναστολή' : ''}`}),
    el('label', {}, 'Δοκιμαστικό πλάνο', plan),
    el('div', {className: 'actions'}, amount,
      button('Προσθήκη credits', run(async () => {
        await rpc('admin_grant_credits', {p_user: u.id, p_amount: Number(amount.value), p_key: crypto.randomUUID()}); say('Προστέθηκαν credits.'); await render();
      })),
      button(u.suspended ? 'Άρση αναστολής' : 'Αναστολή', run(async () => {
        if (!confirm((u.suspended ? 'Άρση αναστολής για ' : 'Αναστολή για ') + u.email + ';')) return;
        await rpc('admin_set_suspended', {p_user: u.id, p_suspended: !u.suspended}); await render();
      }), u.suspended ? '' : 'danger')));
}

async function render() {
  const s = session();
  if (!configured || !s) return root.replaceChildren(card('Χωρίς πρόσβαση', el('p', {textContent: 'Συνδέσου πρώτα από τη σελίδα Λογαριασμός.'})));
  if (needsMfa(s)) {
    const [label, code] = field('Κωδικός 6 ψηφίων', {inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, required: true});
    return root.replaceChildren(card('Δεύτερος παράγοντας', el('form', {onsubmit: run(async e => { e.preventDefault(); await verifyTotp(s.user.factors[0].id, code.value); await render(); })},
      label, el('button', {type: 'submit', textContent: 'Επιβεβαίωση'}))));
  }
  try {
    const [users, log, settings] = await Promise.all([rpc('admin_list_users'), rpc('admin_audit', {p_limit: 50}), authSettings()]);
    const emails = new Map(users.map(u => [u.id, u.email]));
    root.replaceChildren(
      el('p', {className: settings.disable_signup ? 'note' : 'note danger', textContent: settings.disable_signup
        ? 'Η δημόσια εγγραφή είναι κλειστή.' : 'ΠΡΟΣΟΧΗ: η δημόσια εγγραφή είναι ανοιχτή. Κλείσε την στο Supabase.'}),
      el('p', {textContent: 'Εμφανίζονται μόνο αριθμοί. Τα περιεχόμενα των συλλογών δεν είναι ορατά στον διαχειριστή της εφαρμογής.'}),
      el('div', {className: 'grid'}, ...users.map(row)),
      card('Ιστορικό ενεργειών', el('ul', {}, ...log.map(l => el('li', {textContent:
        `${new Date(l.at).toLocaleString('el-GR')} · ${l.action} · ${emails.get(l.target_id) ?? l.target_id ?? '-'}`})))));
  } catch (e) {
    say(message(e.code ?? e.message));
    root.replaceChildren(card('Χωρίς πρόσβαση', el('p', {textContent: 'Η σελίδα είναι μόνο για διαχειριστή με ενεργό δεύτερο παράγοντα.'})));
  }
}
render();
