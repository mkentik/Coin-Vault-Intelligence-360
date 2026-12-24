// Invitations and links for a new password. The administrator sends each link personally; the site sends no email.
import {rpc} from './cloud.mjs';
import {el, span, button, card, field} from './ui.mjs';
import {L, put} from './i18n.mjs';
import {TERMS_VERSION} from './config.mjs';

const until = d => [new Date(d).toLocaleString('el-GR'), new Date(d).toLocaleString('en-GB')];

// The link is shown once: the server keeps only its hash.
function linkBox(kind, email, made, say) {
  const link = `${location.origin}/account/#${kind}=${made.token}`, [el_, en] = until(made.expires_at);
  const [label, input] = field(['Προσωπικός σύνδεσμος', 'Personal link'], {readOnly: true, value: link});
  input.addEventListener('focus', () => input.select());
  const copy = button(['Αντιγραφή', 'Copy'], async () => {
    try { await navigator.clipboard.writeText(link); say(['Ο σύνδεσμος αντιγράφηκε.', 'The link was copied.']); } catch { input.focus(); input.select(); say(['Αντίγραψέ τον από το πεδίο.', 'Copy it from the field.']); }
  }, 'primary');
  const share = navigator.share ? button(['Αποστολή', 'Send'], () => navigator.share({text: L(kind === 'invite' ? 'Η προσωπική σου πρόσκληση για το CollectVista 360:' : 'Ο σύνδεσμός σου για νέο κωδικό στο CollectVista 360:', kind === 'invite' ? 'Your personal invitation to CollectVista 360:' : 'Your link for a new password on CollectVista 360:') + ' ' + link}).catch(() => { /* closed by the person */ })) : null;
  return el('div', {className: 'note stack'}, el('strong', {textContent: email}), label, el('div', {className: 'actions'}, copy, share),
    span([`Ισχύει έως ${el_} και λειτουργεί μία φορά. Στείλε τον μόνο στο ίδιο το άτομο. Δεν θα εμφανιστεί ξανά.`, `Valid until ${en}, for one use. Send it only to that person. It will not be shown again.`], 'p'));
}

export async function resetLink(user, {say}) {
  if (!confirm(L('Βεβαιώσου ότι το αίτημα ήρθε από το ίδιο το μέλος. Σύνδεσμος για νέο κωδικό του ', 'Make sure that the request came from the member. Link for a new password of ') + user.email + L(';', '?'))) return null;
  return linkBox('reset', user.email, await rpc('admin_reset_link', {p_user: user.id}), say);
}

export function invitesSection(first, {run, say}) {
  const list = el('ul'), box = el('div', {ariaLive: 'polite'});
  const [label, email] = field(['Email του μέλους', 'Email of the member'], {type: 'email', required: true, maxLength: 254, autocomplete: 'off'});
  const draw = rows => list.replaceChildren(...rows.map(r => el('li', {}, span([`${r.email} · έως ${until(r.expires_at)[0]} `, `${r.email} · until ${until(r.expires_at)[1]} `]),
    button(['Ακύρωση', 'Cancel'], run(async () => { await rpc('admin_cancel_invite', {p_id: r.id}); box.replaceChildren(); say(['Η πρόσκληση ακυρώθηκε.', 'The invitation was cancelled.']); draw(await rpc('admin_invitations')); })))));
  draw(first);
  const form = el('form', {onsubmit: run(async e => {
    e.preventDefault();
    const to = email.value.trim(), made = await rpc('admin_invite', {p_email: to});
    e.target.reset(); box.replaceChildren(linkBox('invite', to, made, say)); say(['Η πρόσκληση είναι έτοιμη. Στείλε τον σύνδεσμο.', 'The invitation is ready. Send the link.']);
    draw(await rpc('admin_invitations'));
  })}, label, el('button', {type: 'submit', className: 'primary'}, span(['Δημιουργία πρόσκλησης', 'Create invitation'])));
  return card(['Προσκλήσεις', 'Invitations'],
    TERMS_VERSION.includes('draft') ? put(el('p', {className: 'note danger'}), ['Οι όροι είναι ακόμα σχέδιο. Προσκάλεσε μόνο δικούς σου δοκιμαστικούς λογαριασμούς, όχι πραγματικά μέλη.', 'The terms are still a draft. Invite only test accounts of your own, not real members.']) : null,
    span(['Η σελίδα δεν στέλνει email. Παίρνεις έναν σύνδεσμο και τον στέλνεις εσύ. Μία νέα πρόσκληση στο ίδιο email ακυρώνει την παλιά.', 'The site sends no email. You get a link and send it yourself. A new invitation to the same email cancels the old one.'], 'p'),
    form, box, span(['Σε αναμονή', 'Waiting'], 'h3'), list);
}
