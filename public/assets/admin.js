import {configured, session, needsMfa, rpc, verifyTotp, authSettings, message} from './cloud.mjs';
import {el, span, button, card, field, announce} from './ui.mjs';
import {L, put, translate} from './i18n.mjs';
import {aiSections} from './admin-ai.js';
import {sourcesSection} from './admin-sources.js';
import {marketSection} from './admin-market.js';
import {mediaSection} from './admin-media.js';
import {FEATURES} from './config.mjs';

const root = document.getElementById('admin');
const status = document.getElementById('admin-status');
const say = t => announce(status, t, put);
const when = d => [new Date(d).toLocaleString('el-GR'), new Date(d).toLocaleString('en-GB')];
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { say(message(e.code ?? e.message)); if (e.code === 'not_signed_in' && !session()) await render(); } };
const PLANS = ['', 'starter', 'collector', 'intelligence', 'dealer'];

function row(u) {
  const amount = el('input', {type: 'number', min: 1, max: 1000, value: 3});
  amount.dataset.enAriaLabel = 'Credits for ' + u.email;
  amount.setAttribute('aria-label', 'Credits για ' + u.email);
  const plan = el('select', {}, ...PLANS.map(p => put(el('option', {value: p}), p || ['Δωρεάν', 'Free'])));
  plan.value = u.plan ?? '';
  plan.dataset.enAriaLabel = 'Test plan for ' + u.email;
  plan.setAttribute('aria-label', 'Δοκιμαστικό πλάνο για ' + u.email);
  plan.addEventListener('change', run(async () => { await rpc('admin_set_test_plan', {p_user: u.id, p_plan: plan.value || null}); say(['Το πλάνο άλλαξε.', 'The plan was changed.']); await render(); }));
  return el('article', {className: 'card'}, el('h3', {textContent: u.email}),
    span([`Αντικείμενα: ${u.item_count} · Credits: ${u.credits}${u.suspended ? ' · Σε αναστολή' : ''}`, `Items: ${u.item_count} · Credits: ${u.credits}${u.suspended ? ' · Suspended' : ''}`], 'p'),
    el('label', {}, span(['Δοκιμαστικό πλάνο', 'Test plan']), plan),
    el('div', {className: 'actions'}, amount,
      button(['Προσθήκη credits', 'Add credits'], run(async () => {
        await rpc('admin_grant_credits', {p_user: u.id, p_amount: Number(amount.value), p_key: crypto.randomUUID()}); say(['Προστέθηκαν credits.', 'Credits added.']); await render();
      })),
      button(u.suspended ? ['Άρση αναστολής', 'Lift suspension'] : ['Αναστολή', 'Suspend'], run(async () => {
        if (!confirm((u.suspended ? L('Άρση αναστολής για ', 'Lift the suspension of ') : L('Αναστολή για ', 'Suspend ')) + u.email + L(';', '?'))) return;
        await rpc('admin_set_suspended', {p_user: u.id, p_suspended: !u.suspended}); await render();
      }), u.suspended ? '' : 'danger')));
}

async function render() {
  const s = session();
  if (!configured || !s) return root.replaceChildren(card(['Χωρίς πρόσβαση', 'No access'], span(['Συνδέσου πρώτα από τη σελίδα Λογαριασμός.', 'Sign in first on the Account page.'], 'p')));
  if (needsMfa(s)) {
    const [label, code] = field(['Κωδικός 6 ψηφίων', '6 digit code'], {inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, required: true});
    return root.replaceChildren(card(['Δεύτερος παράγοντας', 'Second factor'], el('form', {onsubmit: run(async e => { e.preventDefault(); await verifyTotp(s.user.factors[0].id, code.value); await render(); })},
      label, el('button', {type: 'submit'}, span(['Επιβεβαίωση', 'Confirm'])))));
  }
  try {
    const [users, log, settings, ai, sources, market, media] = await Promise.all([rpc('admin_list_users'), rpc('admin_audit', {p_limit: 50}), authSettings(), FEATURES.ai ? rpc('admin_ai_dashboard') : null, rpc('admin_sources'), FEATURES.market ? rpc('admin_market') : null, FEATURES.media ? rpc('admin_media') : null]);
    const pictures = FEATURES.media && market?.listings.length ? await rpc('media_listings', {p_listings: market.listings.slice(0, 300).map(l => l.id)}) : [];
    const emails = new Map(users.map(u => [u.id, u.email]));
    root.replaceChildren(
      put(el('p', {className: settings.disable_signup ? 'note' : 'note danger'}), settings.disable_signup
        ? ['Η δημόσια εγγραφή είναι κλειστή.', 'Public sign-up is closed.'] : ['ΠΡΟΣΟΧΗ: η δημόσια εγγραφή είναι ανοιχτή. Κλείσε την στο Supabase.', 'WARNING: public sign-up is open. Close it in Supabase.']),
      span(['Από τα μέλη εμφανίζονται μόνο αριθμοί, οι δοκιμαστικές αγγελίες με τις φωτογραφίες τους και οι αναφορές. Τα περιεχόμενα των συλλογών δεν είναι ορατά στον διαχειριστή της εφαρμογής.', 'About members, only counts, test listings and reports are shown. The application administrator cannot see the contents of collections.'], 'p'),
      ...(FEATURES.market ? [marketSection(market, {run, say, render, pictures})] : []),
      ...(FEATURES.media ? [mediaSection(media, emails, {run, say, render})] : []),
      ...(FEATURES.ai ? aiSections(ai, {run, say, render}) : []),
      sourcesSection(sources, {run, say, render}),
      el('div', {className: 'grid'}, ...users.map(row)),
      card(['Ιστορικό ενεργειών', 'Action log'], el('ul', {}, ...log.map(l => span(when(l.at).map(at => `${at} · ${l.action} · ${emails.get(l.target_id) ?? l.target_id ?? '-'}`), 'li')))));
    translate(root); // labels of the rows built above
  } catch (e) {
    say(message(e.code ?? e.message));
    root.replaceChildren(card(['Χωρίς πρόσβαση', 'No access'], span(['Η σελίδα είναι μόνο για διαχειριστή με ενεργό δεύτερο παράγοντα.', 'This page is only for an administrator with an active second factor.'], 'p')));
  }
}
render();
