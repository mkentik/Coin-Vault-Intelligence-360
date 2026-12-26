import {configured, session, needsMfa, rpc, verifyTotp, authSettings, serviceInfo, message} from './cloud.mjs';
import {el, span, button, card, field, announce} from './ui.mjs';
import {L, put, translate} from './i18n.mjs';
import {aiSections} from './admin-ai.js';
import {sourcesSection} from './admin-sources.js';
import {marketSection} from './admin-market.js';
import {mediaSection} from './admin-media.js';
import {invitesSection, resetLink} from './admin-invites.js';
import {serviceSection} from './admin-service.js';
import {FEATURES} from './config.mjs';

const root = document.getElementById('admin');
const status = document.getElementById('admin-status');
const say = t => announce(status, t, put);
const when = d => [new Date(d).toLocaleString('el-GR'), new Date(d).toLocaleString('en-GB')];
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { say(message(e.code ?? e.message)); if (e.code === 'not_signed_in' && !session()) await render(); } };

function row(u) {
  const box = el('div', {ariaLive: 'polite'});
  return el('article', {className: 'card'}, el('h3', {textContent: u.email}),
    span([`Αντικείμενα: ${u.item_count}${u.suspended ? ' · Σε αναστολή' : ''}`, `Items: ${u.item_count}${u.suspended ? ' · Suspended' : ''}`], 'p'),
    el('div', {className: 'actions'},
      u.suspended ? button(['Άρση αναστολής', 'Lift suspension'], run(async () => {
        if (!confirm(L('Άρση αναστολής για ', 'Lift the suspension of ') + u.email + L(';', '?'))) return;
        await rpc('admin_set_suspended', {p_user: u.id, p_suspended: false}); await render();
      })) : button(['Αναστολή', 'Suspend'], () => {
        const [label, reason] = field(['Λόγος αναστολής (τον διαβάζει το μέλος)', 'Reason of the suspension (the member reads it)'], {required: true, minLength: 5, maxLength: 500});
        box.replaceChildren(el('form', {className: 'stack', onsubmit: run(async e => { e.preventDefault(); await rpc('admin_set_suspended', {p_user: u.id, p_suspended: true, p_reason: reason.value}); await render(); })},
          label, el('button', {type: 'submit', className: 'danger'}, span(['Επιβεβαίωση αναστολής', 'Confirm the suspension'])))); reason.focus();
      }, 'danger'),
      FEATURES.invites && u.id !== session()?.user.id ? button(['Σύνδεσμος για νέο κωδικό', 'Link for a new password'], run(async () => { const made = await resetLink(u, {say}); if (made) box.replaceChildren(made); })) : null), box);
}

// All tabs share one sign-in. When another tab changes the account, what is drawn here belongs to somebody else.
const who = () => session()?.user.id ?? null;
let drawn;
const changed = () => { if (who() !== drawn) render(); };
window.addEventListener('storage', changed); window.addEventListener('pageshow', changed); document.addEventListener('visibilitychange', changed);

async function render() {
  const s = session(); if (who() !== drawn) root.replaceChildren(); drawn = who();
  if (!configured || !s) return root.replaceChildren(card(['Χωρίς πρόσβαση', 'No access'], span(['Συνδέσου πρώτα από τη σελίδα Λογαριασμός.', 'Sign in first on the Account page.'], 'p')));
  if (needsMfa(s)) {
    const [label, code] = field(['Κωδικός 6 ψηφίων', '6 digit code'], {inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, required: true});
    return root.replaceChildren(card(['Δεύτερος παράγοντας', 'Second factor'], el('form', {onsubmit: run(async e => { e.preventDefault(); await verifyTotp(s.user.factors[0].id, code.value); await render(); })},
      label, el('button', {type: 'submit'}, span(['Επιβεβαίωση', 'Confirm'])))));
  }
  try {
    const [users, log, settings, ai, sources, market, media, community, invites, info] = await Promise.all([rpc('admin_list_users'), rpc('admin_audit', {p_limit: 50}), authSettings(), FEATURES.ai ? rpc('admin_ai_dashboard') : null, rpc('admin_sources'), FEATURES.market ? rpc('admin_market') : null, FEATURES.media ? rpc('admin_media') : null, FEATURES.media ? rpc('admin_community') : null, FEATURES.invites ? rpc('admin_invitations') : null, serviceInfo()]);
    if (who() !== s.user.id) return changed();
    const pictures = FEATURES.media && market?.listings.length ? await rpc('media_listings', {p_listings: market.listings.slice(0, 300).map(l => l.id)}) : [];
    const emails = new Map(users.map(u => [u.id, u.email]));
    root.replaceChildren(
      put(el('p', {className: settings.disable_signup ? 'note' : 'note danger'}), settings.disable_signup
        ? ['Η δημόσια εγγραφή είναι κλειστή.', 'Public sign-up is closed.'] : ['ΠΡΟΣΟΧΗ: η δημόσια εγγραφή είναι ανοιχτή. Κλείσε την στο Supabase.', 'WARNING: public sign-up is open. Close it in Supabase.']),
      span(['Από τα μέλη εμφανίζονται μόνο αριθμοί, οι δοκιμαστικές αγγελίες με τις φωτογραφίες τους και οι αναφορές. Τα περιεχόμενα των συλλογών δεν είναι ορατά στον διαχειριστή της εφαρμογής.', 'About members, only counts, test listings and reports are shown. The application administrator cannot see the contents of collections.'], 'p'),
      ...(FEATURES.invites ? [invitesSection(invites, {run, say})] : []),
      ...(FEATURES.market ? [marketSection(market, {run, say, render, pictures})] : []),
      ...(FEATURES.media ? [mediaSection(media, community, emails, {run, say, render})] : []),
      ...(FEATURES.ai ? aiSections(ai, {run, say, render}) : []),
      sourcesSection(sources, {run, say, render}),
      serviceSection(info, {run, say, render}),
      el('div', {className: 'grid'}, ...users.map(row)),
      card(['Ιστορικό ενεργειών', 'Action log'], el('ul', {}, ...log.map(l => span(when(l.at).map(at => `${at} · ${l.action} · ${emails.get(l.target_id) ?? l.target_id ?? '-'}`), 'li')))));
    translate(root); // labels of the rows built above
  } catch (e) {
    if (who() !== s.user.id) return changed();
    say(message(e.code ?? e.message));
    root.replaceChildren(card(['Χωρίς πρόσβαση', 'No access'], span(['Η σελίδα είναι μόνο για διαχειριστή με ενεργό δεύτερο παράγοντα.', 'This page is only for an administrator with an active second factor.'], 'p')));
  }
}
render();
