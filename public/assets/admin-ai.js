// Money side of the admin page: spend, limits, emergency stop, plans, trials, providers, margin.
import {rpc} from './cloud.mjs';
import {contribution, business, trialCostPerSubscriber, ASSUMPTIONS} from './profit.mjs';
import {el, span, button, card, field} from './ui.mjs';
import {L, put} from './i18n.mjs';

const eur = (n, digits = 2) => n.toFixed(digits).replace('.', ',') + ' €';
const micro = v => eur((v ?? 0) / 1e6, 4);
const line = (greek, english) => span([greek, english], 'p');
const table = (heads, rows) => el('div', {className: 'scroll'}, el('table', {},
  el('tr', {}, ...heads.map(h => span(h, 'th'))), ...rows.map(r => el('tr', {}, ...r.map(c => el('td', {textContent: String(c)}))))));
const numberInput = (label, value, props = {}) => field(label, {type: 'number', step: 'any', min: 0, value: String(value), required: true, ...props});
const section = (id, title, ...children) => { const n = card(title, ...children); n.id = id; return n; };
const assumed = {...ASSUMPTIONS}; // kept while the page is open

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
    line(`Απομένουν σήμερα: ${micro(d.limits.daily_left_micro)} · Απομένουν τον μήνα: ${micro(d.limits.monthly_left_micro)} · Ταμείο δοκιμών: ${micro(d.limits.trial_pool_left_micro)}`,
      `Left today: ${micro(d.limits.daily_left_micro)} · Left this month: ${micro(d.limits.monthly_left_micro)} · Trial pool: ${micro(d.limits.trial_pool_left_micro)}`),
    line(`Δεσμεύσεις σε εξέλιξη: ${micro(d.spend.open_micro)} · Αιτήματα με άγνωστη χρέωση: ${d.spend.unknown_requests}`, `Open reservations: ${micro(d.spend.open_micro)} · Requests with unknown charge: ${d.spend.unknown_requests}`));

  const LIMITS = [['global_daily_cap_micro', ['Συνολικό όριο ημέρας (€)', 'Global daily limit (€)']], ['global_monthly_cap_micro', ['Συνολικό όριο μήνα (€)', 'Global monthly limit (€)']],
    ['user_daily_cap_micro', ['Όριο χρήστη την ημέρα (€)', 'User daily limit (€)']], ['user_monthly_cap_micro', ['Όριο χρήστη τον μήνα (€)', 'User monthly limit (€)']],
    ['trial_total_cap_micro', ['Όριο ανά δοκιμή (€, έως 0,03)', 'Limit per trial (€, max 0.03)']], ['trial_pool_monthly_micro', ['Ταμείο δοκιμών τον μήνα (€)', 'Monthly trial pool (€)']]];
  const inputs = LIMITS.map(([key, label]) => [key, ...numberInput(label, s[key] / 1e6)]);
  const [startsLabel, starts] = numberInput(['Νέες δοκιμές την ημέρα', 'New trials per day'], s.trial_starts_per_day, {step: 1});
  const limits = section('admin-limits', ['Όρια δαπάνης', 'Spending limits'], el('form', {onsubmit: run(async e => {
    e.preventDefault();
    const p_settings = Object.fromEntries(inputs.map(([key, , input]) => [key, Math.round(Number(input.value) * 1e6)]));
    await rpc('admin_ai_configure', {p_settings: {...p_settings, trial_starts_per_day: Math.round(Number(starts.value))}});
    await done(['Τα όρια αποθηκεύτηκαν.', 'The limits were saved.']);
  })}, ...inputs.map(x => x[1]), startsLabel, el('button', {type: 'submit'}, span(['Αποθήκευση ορίων', 'Save limits']))),
    table([['Δικαίωμα', 'Entitlement'], ['Ημέρα', 'Day'], ['Μήνας', 'Month'], ['Μοντέλο', 'Model tier']],
      d.entitlements.map(x => [x.key, micro(x.daily_cap_micro), micro(x.monthly_cap_micro), x.max_tier])));

  const plans = section('admin-plans', ['Τιμές και credits', 'Prices and credits'],
    line('Τα πλάνα δεν πωλούνται. Δεν υπάρχει πληρωμή.', 'The plans are not on sale. There is no payment.'),
    ...d.plans.map(p => {
      const [ml, m] = numberInput(['Τιμή μήνα (€)', 'Monthly price (€)'], p.monthly_cents / 100, {step: '0.01'});
      const [al, a] = numberInput(['Τιμή έτους (€)', 'Annual price (€)'], p.annual_cents / 100, {step: '0.01'});
      const [cl, c] = numberInput(['Credits τον μήνα', 'Credits per month'], p.monthly_credits, {step: 1});
      return el('form', {onsubmit: run(async e => {
        e.preventDefault();
        await rpc('admin_ai_plan', {p_id: p.id, p_monthly_cents: Math.round(m.value * 100), p_annual_cents: Math.round(a.value * 100), p_monthly_credits: Math.round(c.value)});
        await done([`Το πλάνο ${p.name} αποθηκεύτηκε.`, `The ${p.name} plan was saved.`]);
      })}, el('h3', {textContent: p.name}), ml, al, cl, el('button', {type: 'submit'}, span(['Αποθήκευση', 'Save'])));
    }));

  const subscribers = Object.values(d.subscriptions).reduce((a, b) => a + b, 0);
  const conversion = d.trials.started ? d.trials.converted / d.trials.started * 100 : 0;
  const usage = section('admin-usage', ['Χρήστες, credits και δοκιμές', 'Users, credits and trials'],
    line(`Χρήστες: ${d.users.total} · Ενεργοί 30 ημερών: ${d.users.active_30d} · Δοκιμαστικές συνδρομές: ${subscribers}`, `Users: ${d.users.total} · Active in 30 days: ${d.users.active_30d} · Test subscriptions: ${subscribers}`),
    line(`Credits τον μήνα: δόθηκαν ${d.credits.granted_month}, χρησιμοποιήθηκαν ${d.credits.used_month}`, `Credits this month: ${d.credits.granted_month} granted, ${d.credits.used_month} used`),
    line(`Δοκιμές: ${d.trials.started} (ενεργές ${d.trials.active}) · Μετατροπή σε πλάνο: ${conversion.toFixed(1)}%`, `Trials: ${d.trials.started} (${d.trials.active} active) · Converted to a plan: ${conversion.toFixed(1)}%`),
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

  return [emergency, spend, limits, plans, usage, providers, margin(d, subscribers)];
}

function margin(d, subscribers) {
  const out = el('div');
  const FIELDS = [['vat_pct', ['ΦΠΑ %', 'VAT %']], ['card_pct', ['Προμήθεια κάρτας %', 'Card fee %']], ['card_fixed', ['Σταθερή προμήθεια (€)', 'Fixed fee (€)']],
    ['billing_pct', ['Χρέωση συνδρομών %', 'Billing fee %']], ['ai_per_credit', ['AI κόστος ανά credit (€)', 'AI cost per credit (€)']], ['credit_use_pct', ['Χρήση credits %', 'Credit use %']],
    ['data', ['Υπηρεσίες δεδομένων ανά χρήστη (€)', 'Data services per user (€)']], ['other', ['Λοιπό μεταβλητό κόστος (€)', 'Other variable cost (€)']], ['refund_pct', ['Επιστροφές %', 'Refunds %']],
    ['trial_cost', ['Κόστος μίας δοκιμής (€)', 'Cost of one trial (€)']], ['conversion_pct', ['Μετατροπή δοκιμών %', 'Trial conversion %']], ['churn_pct', ['Αποχωρήσεις τον μήνα %', 'Monthly churn %']],
    ['fixed', ['Σταθερά έξοδα τον μήνα (€)', 'Fixed costs per month (€)']]];
  const [countLabel, count] = numberInput(['Συνδρομητές για την προβολή', 'Subscribers for the projection'], subscribers || 100, {step: 1});
  const fields = FIELDS.map(([key, label]) => {
    const [wrap, input] = numberInput(label, assumed[key]);
    input.addEventListener('input', () => { assumed[key] = Number(input.value); draw(); });
    return wrap;
  });
  count.addEventListener('input', () => draw());
  function draw() {
    const each = d.plans.map(p => [p, contribution(p, assumed, 'monthly'), contribution(p, assumed, 'annual')]);
    const mix = d.plans.map(p => d.subscriptions[p.id] ?? 0), total = mix.reduce((a, b) => a + b, 0);
    // Without test subscriptions every plan gets an equal share.
    const average = each.reduce((sum, [, monthly], i) => sum + monthly.contribution * (total ? mix[i] / total : 1 / each.length), 0);
    const n = Number(count.value);
    const trialEach = trialCostPerSubscriber(assumed.trial_cost, assumed.conversion_pct);
    const b = business({subscribers: n, contributionEach: average, fixed: assumed.fixed, trialEach: Number.isFinite(trialEach) ? trialEach : 0, churn_pct: assumed.churn_pct});
    const revenue = each.reduce((sum, [, m], i) => sum + m.net * (total ? mix[i] / total : 1 / each.length), 0) * n;
    out.replaceChildren(
      table([['Πλάνο', 'Plan'], ['Έσοδο χωρίς ΦΠΑ', 'Net revenue'], ['Συνεισφορά (μηνιαίο)', 'Contribution (monthly)'], ['Συνεισφορά (ετήσιο, ανά μήνα)', 'Contribution (annual, per month)']],
        each.map(([p, m, y]) => [p.name, eur(m.net), eur(m.contribution), eur(y.contribution)])),
      line(`Προβολή ${n} συνδρομητών τον μήνα: έσοδα ${eur(revenue)}, έξοδα ${eur(revenue - b.result)}, αποτέλεσμα ${eur(b.result)}.`,
        `Projection for ${n} subscribers per month: revenue ${eur(revenue)}, expenses ${eur(revenue - b.result)}, result ${eur(b.result)}.`),
      line(b.breakEven === null ? 'Με αυτές τις τιμές δεν υπάρχει νεκρό σημείο.' : `Νεκρό σημείο: ${b.breakEven} συνδρομητές.`,
        b.breakEven === null ? 'With these values there is no break-even point.' : `Break-even: ${b.breakEven} subscribers.`));
  }
  draw();
  return section('admin-margin', ['Περιθώριο συνεισφοράς και προβολή', 'Contribution margin and projection'],
    line('Συνεισφορά ανά συνδρομητή και κέρδος της επιχείρησης είναι διαφορετικά μεγέθη. Οι τιμές παρακάτω είναι υποθέσεις. Άλλαξέ τες.',
      'Contribution per subscriber and business profit are different figures. The values below are assumptions. Change them.'), countLabel, ...fields, out);
}
