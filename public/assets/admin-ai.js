// Money side of the admin page: spend, limits, emergency stop, use, providers. Nothing is sold, so there is no revenue side.
import {rpc} from './cloud.mjs';
import {el, span, button, card, field} from './ui.mjs';
import {L, put} from './i18n.mjs';

const eur = (n, digits = 2) => n.toFixed(digits).replace('.', ',') + ' €';
const micro = v => eur((v ?? 0) / 1e6, 4);
const line = (greek, english) => span([greek, english], 'p');
const table = (heads, rows) => el('div', {className: 'scroll'}, el('table', {},
  el('tr', {}, ...heads.map(h => span(h, 'th'))), ...rows.map(r => el('tr', {}, ...r.map(c => el('td', {textContent: String(c)}))))));
const numberInput = (label, value, props = {}) => field(label, {type: 'number', step: 'any', min: 0, value: String(value), required: true, ...props});
const section = (id, title, ...children) => { const n = card(title, ...children); n.id = id; return n; };

export function aiSections(d, {run, say, render}) {
  const done = async text => { say(text); await render(); };
  const s = d.settings;

  const emergency = section('admin-emergency', ['Διακόπτης έκτακτης ανάγκης', 'Emergency switch'],
    put(el('p', {className: s.kill_switch ? 'note' : 'note danger'}), s.kill_switch
      ? ['Η AI δαπάνη είναι σταματημένη. Κανένα αίτημα δεν φτάνει σε μοντέλο.', 'AI spending is stopped. No request reaches a model.']
      : ['Η AI δαπάνη είναι ενεργή (μόνο προσομοίωση).', 'AI spending is on (simulation only).']),
    button(s.kill_switch ? ['Ενεργοποίηση της AI δαπάνης', 'Turn AI spending on'] : ['Άμεση διακοπή της AI δαπάνης', 'Stop all AI spending now'], run(async () => {
      if (s.kill_switch && !confirm(L('Να ενεργοποιηθεί η AI δαπάνη;', 'Turn AI spending on?'))) return;
      await rpc('admin_ai_configure', {p_settings: {kill_switch: !s.kill_switch}});
      await done(s.kill_switch ? ['Η AI δαπάνη είναι ενεργή.', 'AI spending is on.'] : ['Η AI δαπάνη σταμάτησε.', 'AI spending is stopped.']);
    }), s.kill_switch ? '' : 'danger'));

  const spend = section('admin-spend', ['Δαπάνη AI (UTC)', 'AI spend (UTC)'],
    line(`Σήμερα: ${micro(d.spend.today_micro)} · Μήνας: ${micro(d.spend.month_micro)}`, `Today: ${micro(d.spend.today_micro)} · Month: ${micro(d.spend.month_micro)}`),
    line(`Εξωτερική δαπάνη: ${micro(d.spend.external_month_micro)} · Εξωτερικό budget: ${micro(d.limits.external_budget_micro)}`, `External spend: ${micro(d.spend.external_month_micro)} · External budget: ${micro(d.limits.external_budget_micro)}`),
    line(`Απομένουν σήμερα: ${micro(d.limits.daily_left_micro)} · Απομένουν τον μήνα: ${micro(d.limits.monthly_left_micro)}`,
      `Left today: ${micro(d.limits.daily_left_micro)} · Left this month: ${micro(d.limits.monthly_left_micro)}`),
    line(`Δεσμεύσεις σε εξέλιξη: ${micro(d.spend.open_micro)} · Αιτήματα με άγνωστη χρέωση: ${d.spend.unknown_requests}`, `Open reservations: ${micro(d.spend.open_micro)} · Requests with unknown charge: ${d.spend.unknown_requests}`));

  const LIMITS = [['global_daily_cap_micro', ['Συνολικό όριο ημέρας (€)', 'Global daily limit (€)']], ['global_monthly_cap_micro', ['Συνολικό όριο μήνα (€)', 'Global monthly limit (€)']],
    ['user_daily_cap_micro', ['Όριο χρήστη την ημέρα (€)', 'User daily limit (€)']], ['user_monthly_cap_micro', ['Όριο χρήστη τον μήνα (€)', 'User monthly limit (€)']]];
  const inputs = LIMITS.map(([key, label]) => [key, ...numberInput(label, s[key] / 1e6)]);
  const limits = section('admin-limits', ['Όρια δαπάνης', 'Spending limits'], el('form', {onsubmit: run(async e => {
    e.preventDefault();
    const p_settings = Object.fromEntries(inputs.map(([key, , input]) => [key, Math.round(Number(input.value) * 1e6)]));
    await rpc('admin_ai_configure', {p_settings});
    await done(['Τα όρια αποθηκεύτηκαν.', 'The limits were saved.']);
  })}, ...inputs.map(x => x[1]), el('button', {type: 'submit'}, span(['Αποθήκευση ορίων', 'Save limits']))),
    table([['Δικαίωμα', 'Entitlement'], ['Ημέρα', 'Day'], ['Μήνας', 'Month'], ['Μοντέλο', 'Model tier']],
      d.entitlements.filter(x => x.key === 'community').map(x => [L('Δωρεάν μέλος', 'Free member'), micro(x.daily_cap_micro), micro(x.monthly_cap_micro), x.max_tier])));

  const usage = section('admin-usage', ['Χρήση εργαλείων AI', 'Use of the AI tools'],
    line(`Χρήστες: ${d.users.total} · Ενεργοί 30 ημερών: ${d.users.active_30d}`, `Users: ${d.users.total} · Active in 30 days: ${d.users.active_30d}`),
    table([['Χρήστης', 'User'], ['Κόστος μήνα', 'Cost this month']], d.per_user.map(u => [u.email, micro(u.cost_micro)])));

  const [invoiceLabel, invoice] = numberInput(['Ποσό τιμολογίου του μήνα (€)', 'Invoice amount for this month (€)'], 0);
  const providers = section('admin-providers', ['Πάροχοι και συμφωνία εξόδων', 'Providers and reconciliation'],
    table([['Πάροχος', 'Provider'], ['Αιτήματα', 'Requests'], ['Επιτυχή', 'Settled'], ['Άγνωστα', 'Unknown'], ['ms', 'ms'], ['Εκτίμηση', 'Estimated'], ['Πραγματικό', 'Actual']],
      d.providers.map(p => [p.id + (p.enabled ? '' : L(' (κλειστός)', ' (off)')), p.requests, p.settled, p.unknown, p.avg_latency_ms ?? '-', micro(p.estimated_micro), micro(p.actual_micro)])),
    el('form', {onsubmit: run(async e => {
      e.preventDefault();
      await rpc('admin_ai_reconcile', {p_provider: 'sim', p_month: new Date().toISOString().slice(0, 7) + '-01', p_invoice_micro: Math.round(invoice.value * 1e6), p_note: ''});
      await done(['Η συμφωνία καταγράφηκε.', 'The reconciliation was recorded.']);
    })}, invoiceLabel, el('button', {type: 'submit'}, span(['Συμφωνία προσομοιωμένου παρόχου', 'Reconcile the simulated provider']))));

  return [emergency, spend, limits, usage, providers];
}
