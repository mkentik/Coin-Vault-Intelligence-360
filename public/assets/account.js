import {configured, session, needsMfa, signIn, signUp, authSettings, signOut, refreshUser, changePassword, enrollTotp, verifyTotp,
  requestPasswordReset, recovery, access, openReset, serviceInfo, rpc, select, updateProfile, sync, meta, saveMeta, localItems, writeLocal, message, POLICY, VAULT, META, AUTH, BACKUP} from './cloud.mjs';
import {encode} from './model.mjs';
import {resolve} from './sync.mjs';
import {el, span, button, card, field, download} from './ui.mjs';
import {L, put} from './i18n.mjs';
import * as photos from './photos.mjs';
import {photoPanel, sendNew} from './photos-ui.js';
import {category, fieldsFor} from './categories.mjs';
import {COMMON, UNKNOWN} from './records.mjs';
import {HISTORY, load as loadHistory, today} from './history.mjs';
import * as copies from './copies.mjs';
import {FEATURES, SIGNUP_OPEN, TERMS_VERSION} from './config.mjs';
import {captcha} from './turnstile.mjs';

const root = document.getElementById('account');
const status = document.getElementById('account-status');
const say = t => { put(status, t); };
const para = (greek, english, props = {}) => put(el('p', props), [greek, english]);
// A session that ended leaves no usable form on screen: draw the sign-in form again.
const fail = e => { say(message(e.code ?? e.message)); if (e.code === 'not_signed_in' && !session() && root.querySelector('button')?.dataset.en === 'Sign out') render(); };
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { fail(e); } };
const euro = (c, locale = 'el-GR') => new Intl.NumberFormat(locale, {style: 'currency', currency: 'EUR'}).format(c / 100);
const exportLocal = async () => { const items = localItems(); if (await download('coinvault-backup.json', encode(items, loadHistory())) && items?.length) copies.note(items, today()); };

const PASSWORD_LENGTH = 12;
function signedOut(known = '') {
  const check = captcha();
  const [emailLabel, email] = field('Email', {type: 'email', required: true, autocomplete: 'username'});
  const [passLabel, password] = field(['Κωδικός', 'Password'], {type: 'password', required: true, autocomplete: 'current-password'});
  const form = el('form', {onsubmit: run(async e => {
    e.preventDefault(); say(['Σύνδεση…', 'Signing in…']);
    await signIn(email.value.trim(), password.value, await check.token()); say(''); await render();
  })}, emailLabel, passLabel, check.node, el('button', {type: 'submit', className: 'primary'}, span(['Σύνδεση', 'Sign in'])));
  email.value = known;
  const forgot = button(['Ξέχασα τον κωδικό', 'I forgot my password'], run(async () => {
    if (!email.value.trim()) { say(['Γράψε πρώτα το email σου.', 'Type your email first.']); return; }
    await requestPasswordReset(email.value.trim(), location.origin + '/account/', await check.token());
    say(['Αν υπάρχει λογαριασμός με αυτό το email, θα λάβεις σύνδεσμο για νέο κωδικό.', 'If an account exists for this email, you will receive a link for a new password.']);
  }));
  return [card(['Σύνδεση', 'Sign in'], form, forgot, FEATURES.invites ? para('Αν δεν έρθει email, ζήτησε από τον διαχειριστή προσωπικό σύνδεσμο για νέο κωδικό.', 'If no email arrives, ask the administrator for a personal link for a new password.', {className: 'muted'}) : null), signUpCard()];
}

const tick = (...text) => { const box = el('input', {type: 'checkbox', required: true}); return el('label', {className: 'tick'}, box, el('span', {}, ...text)); };
const page = (href, text) => put(el('a', {href, target: '_blank', rel: 'noopener'}), text);
const consentTicks = () => [tick(span(['Είμαι τουλάχιστον 18 ετών.', 'I am at least 18 years old.'])),
  tick(span(['Συμφωνώ με τους ', 'I agree to the ']), page('/terms/', ['όρους χρήσης', 'terms of use']), span(['. Διάβασα την ', '. I have read the ']), page('/privacy-policy/', ['πολιτική απορρήτου', 'privacy policy']), '.')];

const noBackups = () => para('Η υπηρεσία είναι δοκιμαστική και δεν έχει καθημερινά αντίγραφα ασφαλείας. Κάνε εξαγωγή των δεδομένων σου κάθε εβδομάδα.', 'This is a test service without daily backups. Export your data every week.', {className: 'note danger'});

// The form opens only when this build allows it AND the server accepts registrations.
function signUpCard() {
  const note = para(...(FEATURES.invites ? ['Η εγγραφή είναι κλειστή. Μπαίνεις μόνο με προσωπική πρόσκληση από τον διαχειριστή.', 'Sign-up is closed. You can join only with a personal invitation from the administrator.'] : ['Η εγγραφή είναι κλειστή. Τους λογαριασμούς τους δημιουργεί ο ιδιοκτήτης.', 'Sign-up is closed. The owner creates the accounts.']), {className: 'note'});
  const [emailLabel, email] = field('Email', {type: 'email', required: true, autocomplete: 'email'});
  const [passLabel, password] = field([`Κωδικός (τουλάχιστον ${PASSWORD_LENGTH} χαρακτήρες)`, `Password (at least ${PASSWORD_LENGTH} characters)`], {type: 'password', minLength: PASSWORD_LENGTH, required: true, autocomplete: 'new-password'});
  const slot = el('div');
  let check = {token: async () => undefined};
  const fields = el('fieldset', {disabled: true}, emailLabel, passLabel,
    noBackups(), ...consentTicks(),
    slot, el('button', {type: 'submit'}, span(['Δημιουργία λογαριασμού', 'Create account'])));
  const form = el('form', {onsubmit: run(async e => {
    e.preventDefault(); say(['Αποστολή…', 'Sending…']);
    await signUp(email.value.trim(), password.value, TERMS_VERSION, location.origin + '/account/', await check.token());
    e.target.reset();
    say(['Έλεγξε το email σου. Αν το email δεν έχει ήδη λογαριασμό, θα λάβεις σύνδεσμο επιβεβαίωσης.', 'Check your email. If the address has no account yet, you will receive a confirmation link.']);
  })}, fields);
  if (SIGNUP_OPEN) authSettings().then(s => {
    if (s.disable_signup !== false) return;
    check = captcha(); if (check.node) slot.replaceChildren(check.node);
    fields.disabled = false; note.remove();
  }, () => { /* offline: the form stays closed */ });
  return card(['Νέος λογαριασμός', 'New account'], note, form);
}

function codeForm(factorId, onDone) {
  const [label, code] = field(['Κωδικός 6 ψηφίων', '6 digit code'], {inputMode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxLength: 6, required: true});
  return el('form', {onsubmit: run(async e => { e.preventDefault(); await verifyTotp(factorId, code.value); say(['Ο κωδικός έγινε δεκτός.', 'The code was accepted.']); await onDone(); })},
    label, el('button', {type: 'submit'}, span(['Επιβεβαίωση', 'Confirm'])));
}

const SYNC = ['Συγχρονισμός', 'Sync'];
const EXPORT_LOCAL = ['Εξαγωγή της τοπικής συλλογής', 'Export the local collection'];
const NEW_PASSWORD = ['Νέος κωδικός (τουλάχιστον 12 χαρακτήρες)', 'New password (at least 12 characters)'];
const localCount = () => { try { return localItems().length; } catch { return null; } };

async function syncNow(allowDeletes = false) {
  const r = await sync({allowDeletes});
  if (r.state === 'confirm-deletes') {
    if (confirm(L(`Ο συγχρονισμός θα διαγράψει ${r.deletions} αντικείμενα από το cloud. Συνέχεια;`, `The sync will delete ${r.deletions} items from the cloud. Continue?`))) return syncNow(true);
    say(['Δεν στάλθηκε τίποτα.', 'Nothing was sent.']);
  } else say(message(r.state));
  await render();
}

async function link() {
  const s = session(), items = localItems();
  if (items.length) localStorage.setItem(BACKUP, encode(items)); // untouched copy from before the first upload
  saveMeta({userId: s.user.id, base: {}, conflicts: [], lastSync: null});
  await syncNow();
}

function conflictCard(m) {
  // One line per side, with the category details, so that a difference only in them is visible too.
  const show = x => ['el', 'en'].map((l, i) => {
    if (!x) return ['διαγραμμένο', 'deleted'][i];
    const money = (k, c) => c || [k, 'both'].includes(x.details?.true_zero) ? euro(c, ['el-GR', 'en-IE'][i]) : UNKNOWN[i].toLowerCase();
    const extra = [...fieldsFor(x.category), ...COMMON].filter(f => x.details?.[f.key] !== undefined)
      .map(f => `${f[l]}: ${f.options?.find(o => o[0] === x.details[f.key])?.[i + 1] ?? x.details[f.key]}`);
    return [x.name, category(x.category)?.[l] ?? x.category, `${['κόστος', 'cost'][i]} ${money('cost', x.cost_cents ?? Math.round(x.cost * 100))}`,
      `${['εκτίμηση', 'estimate'][i]} ${money('value', x.value_cents ?? Math.round(x.value * 100))}`, ...extra].join(' · ');
  });
  const side = (greek, english, x) => { const [a, b] = show(x); return para(greek + a, english + b); };
  const mine = new Map(localItems().map(i => [i.id, i]));
  return card(['Συγκρούσεις', 'Conflicts'], para('Το ίδιο αντικείμενο άλλαξε σε δύο συσκευές. Διάλεξε τι θα μείνει.', 'The same item changed on two devices. Choose what to keep.'),
    ...m.conflicts.map(c => {
      const pick = choice => run(async () => {
        const cur = meta(), r = resolve({items: localItems(), base: cur.base, conflicts: cur.conflicts}, c.id, choice);
        writeLocal(r.items); saveMeta({...cur, base: r.base, conflicts: r.conflicts});
        await syncNow();
      });
      return el('div', {className: 'conflict'},
        side('Σε αυτή τη συσκευή: ', 'On this device: ', mine.get(c.id)),
        side('Στο cloud: ', 'In the cloud: ', c.server && !c.server.deleted ? c.server : null),
        el('div', {className: 'actions'}, button(['Κράτα της συσκευής', 'Keep the device copy'], pick('device')), button(['Κράτα του cloud', 'Keep the cloud copy'], pick('cloud')),
          mine.has(c.id) && c.server && !c.server.deleted ? button(['Κράτα και τα δύο', 'Keep both'], pick('both')) : null));
    }));
}

function syncCard(consented) {
  const s = session(), m = meta(), n = localCount();
  if (m.userId && m.userId !== s.user.id) return card(SYNC,
    para('Αυτή η συσκευή έχει συλλογή άλλου λογαριασμού. Δεν την ανεβάζω στον δικό σου.', 'This device holds the collection of another account. It is not uploaded to yours.'),
    el('div', {className: 'actions'}, button(EXPORT_LOCAL, run(exportLocal)),
      button(['Αφαίρεση από τη συσκευή', 'Remove from the device'], run(async () => {
        if (!confirm(L('Να αφαιρεθεί η τοπική συλλογή του άλλου λογαριασμού από αυτή τη συσκευή; Διαγράφονται και όλες οι φωτογραφίες της συσκευής, ακόμη και όσες δεν υπάρχουν στο cloud.', 'Remove the local collection of the other account from this device? All photos on the device are deleted too, even those that are not in the cloud.'))) return;
        localStorage.removeItem(VAULT); localStorage.removeItem(HISTORY); localStorage.removeItem(copies.COPIES); localStorage.removeItem(META); localStorage.removeItem(BACKUP); if (FEATURES.media) await photos.forget(); await render();
      }), 'danger')));
  if (n === null) return card(SYNC, put(el('p'), message('local-damaged')));
  if (!consented) return card(SYNC,
    para('Όταν ενεργοποιήσεις τον συγχρονισμό, τα ονόματα, οι κατηγορίες, τα ποσά, οι σημειώσεις και τα στοιχεία κατηγορίας των αντικειμένων, μαζί με τις τιμές που γράφεις στη σελίδα Αποτίμηση, αποθηκεύονται στη βάση Supabase. Τον σταματάς όποτε θέλεις.', 'When you turn on sync, the names, categories, amounts, notes and category details of items, and the prices you type on the Valuation page, are stored in the Supabase database. You can stop it at any time.'),
    button(['Ενεργοποίηση συγχρονισμού', 'Turn on sync'], run(async () => {
      await rpc('set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: POLICY}); say(['Ο συγχρονισμός ενεργοποιήθηκε.', 'Sync is on.']); await render();
    }), 'primary'));
  if (!m.userId) return card(['Μεταφορά της τοπικής συλλογής', 'Move the local collection'],
    para(`Στη συσκευή υπάρχουν ${n} αντικείμενα. Πριν από το πρώτο ανέβασμα κρατάω αντίγραφο στη συσκευή. Τα τοπικά δεδομένα δεν διαγράφονται.`, `The device holds ${n} items. A copy is kept on the device before the first upload. Local data is not deleted.`),
    el('div', {className: 'actions'}, button(['Λήψη αντιγράφου τώρα', 'Download a copy now'], run(exportLocal)), button(['Σύνδεση και συγχρονισμός', 'Link and sync'], run(link), 'primary')));
  return card(SYNC,
    para(`Αντικείμενα στη συσκευή: ${n}. Τελευταίος συγχρονισμός: ${m.lastSync ? new Date(m.lastSync).toLocaleString('el-GR') : 'ποτέ'}.`, `Items on the device: ${n}. Last sync: ${m.lastSync ? new Date(m.lastSync).toLocaleString('en-GB') : 'never'}.`),
    el('div', {className: 'actions'}, button(['Συγχρονισμός τώρα', 'Sync now'], run(() => syncNow()), 'primary'),
      localStorage.getItem(BACKUP) ? button(['Λήψη αντιγράφου πριν τη μεταφορά', 'Download the copy made before the move'], run(() => download('coinvault-before-sync.json', localStorage.getItem(BACKUP)))) : null,
      button(['Διακοπή συγχρονισμού', 'Stop sync'], run(async () => {
        await rpc('set_consent', {p_purpose: 'cloud_storage', p_granted: false, p_policy_version: POLICY}); say(['Ο συγχρονισμός σταμάτησε.', 'Sync stopped.']);
        root.replaceChildren(card(['Τι θα γίνει με το αντίγραφο στο cloud;', 'What happens to the cloud copy?'],
          para('Η συλλογή στη συσκευή μένει σε κάθε περίπτωση.', 'The collection on the device stays in any case.'),
          el('div', {className: 'actions'}, button(['Να μείνει στο cloud', 'Keep it in the cloud'], run(render)), button(['Να διαγραφεί από το cloud', 'Delete it from the cloud'], run(deleteCloud), 'danger'))));
      }))));
}

function freeCard() {
  return card(['Δωρεάν πρόσβαση', 'Free access'],
    para('Όλοι οι λογαριασμοί έχουν τα ίδια δωρεάν εργαλεία. Δεν υπάρχουν συνδρομές, πληρωμές ή δοκιμαστική περίοδος.', 'All accounts have the same free tools. There are no subscriptions, payments or trial periods.'),
    para('Για να μένουν δωρεάν, ισχύουν όρια χρήσης.' + (FEATURES.media ? ' Τον χώρο σου για φωτογραφίες τον βλέπεις στη σελίδα Χώρος και Συγχρονισμός.' : ''), 'Limits of use keep them free.' + (FEATURES.media ? ' Your space for photos is on the Storage and Synchronisation page.' : '')),
    para('Αν είχες παλιό δοκιμαστικό πλάνο, το ιστορικό του υπάρχει στη λήψη των δεδομένων σου.', 'If you had an old test plan, its history is in the download of your data.', {className: 'muted'}));
}

function securityCard() {
  const s = session();
  const [label, password] = field(NEW_PASSWORD, {type: 'password', minLength: 12, required: true, autocomplete: 'new-password'});
  const form = el('form', {onsubmit: run(async e => { e.preventDefault(); await changePassword(password.value); e.target.reset(); say(['Ο κωδικός άλλαξε.', 'The password was changed.']); })},
    label, el('button', {type: 'submit'}, span(['Αλλαγή κωδικού', 'Change password'])));
  const box = el('div');
  const mfa = s.user.factors.length ? para('Ο δεύτερος παράγοντας (κωδικός από εφαρμογή) είναι ενεργός.', 'The second factor (a code from an app) is active.')
    : button(['Ενεργοποίηση δεύτερου παράγοντα', 'Turn on the second factor'], run(async () => {
      const f = await enrollTotp();
      box.replaceChildren(
        para('Σκάναρε την εικόνα με εφαρμογή κωδικών ή γράψε το κλειδί. Μετά δώσε τον κωδικό.', 'Scan the image with a code app or type the key. Then enter the code.'),
        el('img', {alt: L('Κωδικός QR', 'QR code'), width: 180, height: 180, className: 'qr', src: 'data:image/svg+xml;utf-8,' + encodeURIComponent(f.totp.qr_code)}),
        para('Κλειδί: ' + f.totp.secret, 'Key: ' + f.totp.secret),
        put(el('a', {href: f.totp.uri}), ['Άνοιγμα στην εφαρμογή κωδικών αυτής της συσκευής', 'Open in the code app on this device']),
        codeForm(f.id, async () => { await refreshUser(); await render(); }));
    }));
  return card(['Ασφάλεια', 'Security'], form, mfa, box);
}

async function deleteCloud() {
  if (!confirm(L('Να διαγραφεί η συλλογή από το cloud, μαζί με τις φωτογραφίες της; Η τοπική συλλογή και όσα αρχεία φωτογραφιών έχει αυτή η συσκευή μένουν.', 'Delete the collection from the cloud, with its photos? The local collection and the photo files on this device stay.'))) return;
  await rpc('delete_my_cloud_vault'); if (FEATURES.media) { photos.sweep().catch(() => {}); await photos.unlink(); } localStorage.removeItem(META); say(['Το αντίγραφο στο cloud διαγράφηκε.', 'The cloud copy was deleted.']); await render();
}

function privacyCard(profile) {
  const [nameLabel, name] = field(['Όνομα εμφάνισης', 'Display name'], {maxLength: 80, value: profile.display_name});
  const [dLabel, confirmText] = field(['Για διαγραφή λογαριασμού γράψε DELETE', 'To delete the account type DELETE'], {autocomplete: 'off'});
  return card(['Τα δεδομένα σου', 'Your data'],
    nameLabel, button(['Αποθήκευση ονόματος', 'Save name'], run(async () => {
      await updateProfile(session().user.id, {display_name: name.value}); say(['Αποθηκεύτηκε.', 'Saved.']);
    })),
    el('div', {className: 'actions'},
      button(['Εξαγωγή όλων των δεδομένων λογαριασμού', 'Export all account data'], run(async () => download('coinvault-account.json', JSON.stringify(await rpc('export_my_data'), null, 2)))),
      button(['Διαγραφή του αντιγράφου στο cloud', 'Delete the cloud copy'], run(deleteCloud), 'danger')),
    dLabel, button(['Διαγραφή λογαριασμού', 'Delete account'], run(async () => {
      if (confirmText.value !== 'DELETE') { say(['Γράψε DELETE για επιβεβαίωση.', 'Type DELETE to confirm.']); return; }
      await rpc('delete_my_account', {p_confirm: 'DELETE'});
      if (FEATURES.media) { await photos.sweep().catch(() => {}); await photos.unlink(true); }
      localStorage.removeItem(AUTH); localStorage.removeItem(META); localStorage.removeItem(BACKUP);
      say(['Ο λογαριασμός διαγράφηκε. Η τοπική συλλογή μένει σε αυτή τη συσκευή.', 'The account was deleted. The local collection stays on this device.']); await render();
    }), 'danger'));
}

// A suspended member still exports or deletes everything.
const suspendedCard = (profile, info) => card(['Ο λογαριασμός είναι σε αναστολή', 'The account is suspended'],
  span(['Λόγος: ', 'Reason: ']), el('p', {textContent: profile.suspended_reason || '-'}),
  para(`Η συλλογή στη συσκευή δουλεύει κανονικά και κάνεις ακόμα εξαγωγή. Για να το ξαναδούμε, γράψε ${info ? 'στο ' + info.contact : 'στον διαχειριστή'}.`, `The collection on the device works normally and you can still export. To ask for a review, write to ${info ? info.contact : 'the administrator'}.`));

// The person accepted earlier terms. This page shows only export, deletion and sign-out until they accept the new ones.
function newTermsCard() {
  return card(['Οι όροι άλλαξαν', 'The terms have changed'],
    para('Διάβασε τους νέους όρους. Αν δεν συμφωνείς, κάνε εξαγωγή των δεδομένων σου και διαγραφή του λογαριασμού από την παρακάτω κάρτα.', 'Read the new terms. If you do not agree, export your data and delete the account with the card below.'),
    el('form', {onsubmit: run(async e => {
      e.preventDefault(); await rpc('set_consent', {p_purpose: 'terms', p_granted: true, p_policy_version: TERMS_VERSION}); say(['Η αποδοχή καταγράφηκε.', 'Your acceptance was recorded.']); await render();
    })}, ...consentTicks(), el('button', {type: 'submit', className: 'primary'}, span(['Αποδοχή των νέων όρων', 'Accept the new terms']))));
}

async function leave() {
  let keep = true; const user = session().user.id, left = FEATURES.media ? (await photos.onlyHere()).length : 0;
  if (left) {
    keep = confirm(L(`${left} φωτογραφίες υπάρχουν σε κανονική ποιότητα μόνο σε αυτή τη συσκευή. OK: μένουν στη συσκευή, κρυφές, μέχρι να συνδεθείς ξανά με τον ίδιο λογαριασμό. Άκυρο: διαγραφή.`, `${left} photos exist in normal quality only on this device. OK: they stay on the device, hidden, until you sign in again with the same account. Cancel: delete.`));
    if (!keep && !confirm(L('Να διαγραφούν οριστικά από τη συσκευή; Δεν υπάρχει άλλο αντίγραφο της κανονικής φωτογραφίας. (Άκυρο: ακυρώνεται η αποσύνδεση.)', 'Permanently delete them from the device? There is no other copy of the normal photo. (Cancel: you stay signed in.)'))) return;
  }
  const remove = confirm(L('Να αφαιρεθεί και η συλλογή από αυτή τη συσκευή; Το ιστορικό αξίας υπάρχει μόνο εδώ και θα χαθεί. (OK: αφαίρεση. Άκυρο: μένει στη συσκευή.)', 'Remove the collection from this device too? The value history exists only here and will be lost. (OK: remove. Cancel: it stays on the device.)'));
  if (remove) {
    const r = await sync();
    if (r.state !== 'ok' && !confirm(L('Υπάρχουν αλλαγές που δεν επιβεβαίωσα στο cloud. Να αφαιρεθούν παρόλα αυτά;', 'Some changes are not confirmed in the cloud. Remove them anyway?'))) return;
    if (r.state === 'ok' && r.conflicts && !confirm(L('Υπάρχουν συγκρούσεις που δεν έλυσες. Να αφαιρεθεί η τοπική συλλογή;', 'There are unresolved conflicts. Remove the local collection?'))) return;
  }
  await signOut();
  if (FEATURES.media) await (keep ? photos.hide(user) : photos.forget()); // nothing stays visible after signing out
  if (remove) { localStorage.removeItem(VAULT); localStorage.removeItem(HISTORY); localStorage.removeItem(copies.COPIES); localStorage.removeItem(META); localStorage.removeItem(BACKUP); }
  say(['Αποσυνδέθηκες.', 'You signed out.']); await start();
}

if (FEATURES.media) sendNew(say, () => say(['Η φωτογραφία ανέβηκε.', 'The photo was uploaded.']));
function photoCard() {
  return card(['Φωτογραφία προφίλ', 'Profile photo'], para('Τη βλέπεις μόνο εσύ. Μία νέα φωτογραφία αντικαθιστά την παλιά.', 'Only you see it. A new photo replaces the old one.'),
    photoPanel({module: 'profile', ref: '', roles: ['profile'], cloud: true}),
    el('div', {className: 'actions'}, el('a', {href: '/storage/', className: 'button'}, span(['Χώρος και συγχρονισμός φωτογραφιών', 'Photo storage and synchronisation']))));
}

function resetCard(r) {
  const [pLabel, password] = field(NEW_PASSWORD, {type: 'password', minLength: 12, required: true, autocomplete: 'new-password'});
  const [cLabel, code] = field(['Κωδικός 6 ψηφίων', '6 digit code'], {inputMode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxLength: 6, required: true});
  const form = el('form', {onsubmit: run(async e => {
    e.preventDefault(); say('');
    await r.finish(password.value, code.value);
    say(['Ο κωδικός άλλαξε. Συνδέσου με τον νέο κωδικό.', 'The password was changed. Sign in with the new password.']);
    root.replaceChildren(...signedOut());
  })}, pLabel, r.needsCode ? cLabel : null, el('button', {type: 'submit', className: 'primary'}, span(['Αποθήκευση νέου κωδικού', 'Save the new password'])));
  return card(['Νέος κωδικός', 'New password'], el('p', {textContent: r.email}), form);
}

// A personal link. Opening it changes nothing: it is used up only when the person presses the button.
function acceptCard(token, email) {
  const [label, password] = field([`Κωδικός (τουλάχιστον ${PASSWORD_LENGTH} χαρακτήρες)`, `Password (at least ${PASSWORD_LENGTH} characters)`], {type: 'password', minLength: PASSWORD_LENGTH, required: true, autocomplete: 'new-password'});
  const send = el('button', {type: 'submit', className: 'primary'}, span(['Αποδοχή και δημιουργία λογαριασμού', 'Accept and create the account']));
  const form = el('form', {onsubmit: run(async e => {
    e.preventDefault(); say(['Αποστολή…', 'Sending…']); send.disabled = true;
    try { await access({action: 'accept', token, adult: true, terms: TERMS_VERSION, password: password.value}); } finally { send.disabled = false; }
    history.replaceState(null, '', location.pathname);
    say(['Ο λογαριασμός δημιουργήθηκε. Συνδέσου με τον κωδικό σου.', 'The account was created. Sign in with your password.']); root.replaceChildren(...signedOut(email));
  })}, el('input', {type: 'email', value: email, readOnly: true, autocomplete: 'username', ariaLabel: 'Email'}), label, noBackups(), ...consentTicks(), send);
  return card(['Πρόσκληση στο CollectVista 360', 'Invitation to CollectVista 360'],
    para('Η πρόσκληση ισχύει για το παρακάτω email. Αν δεν είναι δικό σου, κλείσε τη σελίδα.', 'The invitation is for the email below. If it is not yours, close the page.'), form);
}
async function personalLink(kind, token) {
  if (session()) { say(['Άνοιξες προσωπικό σύνδεσμο, αλλά είσαι ήδη σε λογαριασμό. Αποσυνδέσου για να συνεχίσεις.', 'You opened a personal link, but you are already signed in. Sign out to continue.']); return render(); }
  const found = await access({action: 'look', token});
  if (found.kind !== kind) throw new Error('link_invalid');
  say('');
  if (kind === 'invite') return root.replaceChildren(acceptCard(token, found.email));
  root.replaceChildren(card(['Νέος κωδικός', 'New password'], el('p', {textContent: found.email}),
    para('Ο σύνδεσμος λειτουργεί μία φορά. Πάτησε το κουμπί όταν είσαι έτοιμος να γράψεις νέο κωδικό.', 'The link works once. Press the button when you are ready to type a new password.'),
    button(['Συνέχεια', 'Continue'], run(async () => { const r = await openReset(token); history.replaceState(null, '', location.pathname); say(''); root.replaceChildren(resetCard(r)); }), 'primary')));
}

// Coming back from the reset email: read the token, then take it out of the address bar.
async function start() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const recovering = hash.get('type') === 'recovery' && hash.get('access_token');
  const confirmed = hash.get('type') === 'signup' && hash.get('access_token');
  const failed = hash.get('error_code');
  const kind = ['invite', 'reset'].find(k => hash.get(k));
  if (configured && FEATURES.invites && kind) {
    try { return await personalLink(kind, hash.get(kind)); } catch (e) { await render(); return fail(e); }
  }
  if (!configured || (!recovering && !confirmed && !failed)) return render();
  history.replaceState(null, '', location.pathname);
  if (recovering) {
    try { root.replaceChildren(resetCard(await recovery(recovering))); return; }
    catch (e) { fail(e); return render(); }
  }
  say(confirmed ? ['Το email επιβεβαιώθηκε. Μπορείς να συνδεθείς.', 'Your email is confirmed. You can sign in.'] : message(failed)); return render();
}

let turn = 0;
async function render() {
  const mine = ++turn;
  const show = nodes => { if (mine === turn) root.replaceChildren(...nodes.filter(Boolean)); };
  if (!configured) return show([card(['Μη διαθέσιμο', 'Not available'], para('Οι λογαριασμοί δεν έχουν ρυθμιστεί σε αυτή την έκδοση. Η συλλογή λειτουργεί τοπικά.', 'Accounts are not set up in this version. The collection works locally.'))]);
  const s = session();
  if (!s) return show(signedOut());
  const head = card(['Λογαριασμός', 'Account'], el('p', {textContent: s.user.email}), button(['Αποσύνδεση', 'Sign out'], run(leave)));
  if (needsMfa(s)) return show([head, card(['Δεύτερος παράγοντας', 'Second factor'], codeForm(s.user.factors[0].id, render))]);
  const local = () => [head, meta().conflicts.length && meta().userId === s.user.id ? conflictCard(meta()) : null];
  try {
    // Tables answer an ended session or a missing second factor with an empty list. This call answers with the reason.
    const [consents, profiles] = await Promise.all([
      select('consents?select=purpose,granted,policy_version&order=id.desc'), select('profiles?select=display_name,suspended,suspended_reason'), rpc('my_credits')]);
    const info = await serviceInfo().catch(() => null), terms = consents.find(c => c.purpose === 'terms');
    const current = p => consents.find(c => c.purpose === p)?.granted === true;
    const top = [head, info?.notice_el ? card(['Ανακοίνωση', 'Notice'], para(info.notice_el, info.notice_en)) : null, profiles[0].suspended ? suspendedCard(profiles[0], info) : null];
    if (terms && terms.policy_version !== TERMS_VERSION) return show([...top, newTermsCard(), privacyCard(profiles[0])]);
    show([...top, ...local().slice(1), syncCard(current('cloud_storage')), freeCard(), FEATURES.media && current('cloud_storage') && meta().userId === s.user.id ? photoCard() : null, securityCard(), privacyCard(profiles[0])]);
  } catch (e) {
    // The second factor was added on another device after this one signed in.
    if (e.code === 'mfa_required' && !needsMfa()) {
      try { await refreshUser(); if (needsMfa()) return render(); } catch (again) { e = again; }
    }
    fail(e);
    if (!session()) return show(signedOut());
    show([...local(), card(['Χωρίς σύνδεση με τον διακομιστή', 'No connection to the server'],
      para('Η συλλογή δουλεύει κανονικά στη συσκευή. Άνοιξε ξανά τη σελίδα όταν έχεις δίκτυο.', 'The collection works normally on the device. Open the page again when you have a network.'),
      button(EXPORT_LOCAL, run(exportLocal)))]);
  }
}
window.addEventListener('online', () => { if (!root.querySelector('input[autocomplete="new-password"]') || session()) render(); });
start();
