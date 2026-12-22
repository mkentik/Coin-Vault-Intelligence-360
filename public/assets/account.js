import {configured, session, needsMfa, signIn, signOut, refreshUser, changePassword, enrollTotp, verifyTotp,
  requestPasswordReset, recovery, rpc, select, updateProfile, sync, meta, saveMeta, localItems, writeLocal, message, POLICY, VAULT, META, AUTH, BACKUP} from './cloud.mjs';
import {encode} from './model.mjs';
import {resolve} from './sync.mjs';
import {el, button, card, field, download} from './ui.mjs';

const root = document.getElementById('account');
const status = document.getElementById('account-status');
const say = t => { status.textContent = t; };
// A session that ended leaves no usable form on screen: draw the sign-in form again.
const fail = e => { say(message(e.code ?? e.message)); if (e.code === 'not_signed_in' && !session() && root.querySelector('button')?.textContent === 'Αποσύνδεση') render(); };
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { fail(e); } };
const euro = c => new Intl.NumberFormat('el-GR', {style: 'currency', currency: 'EUR'}).format(c / 100);
const exportLocal = () => download('coinvault-backup.json', encode(localItems()));

function signedOut() {
  const [emailLabel, email] = field('Email', {type: 'email', required: true, autocomplete: 'username'});
  const [passLabel, password] = field('Κωδικός', {type: 'password', required: true, autocomplete: 'current-password'});
  const form = el('form', {onsubmit: run(async e => {
    e.preventDefault(); say('Σύνδεση…');
    await signIn(email.value.trim(), password.value); say(''); await render();
  })}, emailLabel, passLabel, el('button', {type: 'submit', className: 'primary', textContent: 'Σύνδεση'}));
  const forgot = button('Ξέχασα τον κωδικό', run(async () => {
    if (!email.value.trim()) { say('Γράψε πρώτα το email σου.'); return; }
    await requestPasswordReset(email.value.trim(), location.origin + '/account/');
    say('Αν υπάρχει λογαριασμός με αυτό το email, θα λάβεις σύνδεσμο για νέο κωδικό.');
  }));
  return [card('Σύνδεση', form, forgot, el('p', {className: 'muted', textContent: 'Η δημόσια εγγραφή είναι κλειστή. Τους λογαριασμούς τους δημιουργεί ο ιδιοκτήτης.'}))];
}

function codeForm(factorId, onDone) {
  const [label, code] = field('Κωδικός 6 ψηφίων', {inputMode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxLength: 6, required: true});
  return el('form', {onsubmit: run(async e => { e.preventDefault(); await verifyTotp(factorId, code.value); say('Ο κωδικός έγινε δεκτός.'); await onDone(); })},
    label, el('button', {type: 'submit', textContent: 'Επιβεβαίωση'}));
}

const localCount = () => { try { return localItems().length; } catch { return null; } };

async function syncNow(allowDeletes = false) {
  const r = await sync({allowDeletes});
  if (r.state === 'confirm-deletes') {
    if (confirm(`Ο συγχρονισμός θα διαγράψει ${r.deletions} αντικείμενα από το cloud. Συνέχεια;`)) return syncNow(true);
    say('Δεν στάλθηκε τίποτα.');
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
  const show = x => x ? `${x.name} · ${x.category} · κόστος ${euro(x.cost_cents ?? Math.round(x.cost * 100))} · εκτίμηση ${euro(x.value_cents ?? Math.round(x.value * 100))}` : 'διαγραμμένο';
  const mine = new Map(localItems().map(i => [i.id, i]));
  return card('Συγκρούσεις', el('p', {textContent: 'Το ίδιο αντικείμενο άλλαξε σε δύο συσκευές. Διάλεξε τι θα μείνει.'}),
    ...m.conflicts.map(c => {
      const pick = choice => run(async () => {
        const cur = meta(), r = resolve({items: localItems(), base: cur.base, conflicts: cur.conflicts}, c.id, choice);
        writeLocal(r.items); saveMeta({...cur, base: r.base, conflicts: r.conflicts});
        await syncNow();
      });
      return el('div', {className: 'conflict'},
        el('p', {textContent: 'Σε αυτή τη συσκευή: ' + show(mine.get(c.id))}),
        el('p', {textContent: 'Στο cloud: ' + show(c.server && !c.server.deleted ? c.server : null)}),
        el('div', {className: 'actions'}, button('Κράτα της συσκευής', pick('device')), button('Κράτα του cloud', pick('cloud')),
          mine.has(c.id) && c.server && !c.server.deleted ? button('Κράτα και τα δύο', pick('both')) : null));
    }));
}

function syncCard(consented) {
  const s = session(), m = meta(), n = localCount();
  if (m.userId && m.userId !== s.user.id) return card('Συγχρονισμός',
    el('p', {textContent: 'Αυτή η συσκευή έχει συλλογή άλλου λογαριασμού. Δεν την ανεβάζω στον δικό σου.'}),
    el('div', {className: 'actions'}, button('Εξαγωγή της τοπικής συλλογής', run(exportLocal)),
      button('Αφαίρεση από τη συσκευή', run(async () => {
        if (!confirm('Να αφαιρεθεί η τοπική συλλογή του άλλου λογαριασμού από αυτή τη συσκευή;')) return;
        localStorage.removeItem(VAULT); localStorage.removeItem(META); localStorage.removeItem(BACKUP); await render();
      }), 'danger')));
  if (n === null) return card('Συγχρονισμός', el('p', {textContent: message('local-damaged')}));
  if (!consented) return card('Συγχρονισμός',
    el('p', {textContent: 'Με τη συγκατάθεσή σου, τα ονόματα, οι κατηγορίες, τα ποσά και οι σημειώσεις των αντικειμένων αποθηκεύονται στη βάση Supabase. Την ανακαλείς όποτε θέλεις.'}),
    button('Συμφωνώ με την αποθήκευση στο cloud', run(async () => {
      await rpc('set_consent', {p_purpose: 'cloud_storage', p_granted: true, p_policy_version: POLICY}); say('Καταγράφηκε η συγκατάθεση.'); await render();
    }), 'primary'));
  if (!m.userId) return card('Μεταφορά της τοπικής συλλογής',
    el('p', {textContent: `Στη συσκευή υπάρχουν ${n} αντικείμενα. Πριν από το πρώτο ανέβασμα κρατάω αντίγραφο στη συσκευή. Τα τοπικά δεδομένα δεν διαγράφονται.`}),
    el('div', {className: 'actions'}, button('Λήψη αντιγράφου τώρα', run(exportLocal)), button('Σύνδεση και συγχρονισμός', run(link), 'primary')));
  return card('Συγχρονισμός',
    el('p', {textContent: `Αντικείμενα στη συσκευή: ${n}. Τελευταίος συγχρονισμός: ${m.lastSync ? new Date(m.lastSync).toLocaleString('el-GR') : 'ποτέ'}.`}),
    el('div', {className: 'actions'}, button('Συγχρονισμός τώρα', run(() => syncNow()), 'primary'),
      localStorage.getItem(BACKUP) ? button('Λήψη αντιγράφου πριν τη μεταφορά', run(() => download('coinvault-before-sync.json', localStorage.getItem(BACKUP)))) : null,
      button('Διακοπή συγκατάθεσης', run(async () => {
        await rpc('set_consent', {p_purpose: 'cloud_storage', p_granted: false, p_policy_version: POLICY}); say('Ο συγχρονισμός σταμάτησε. Τα δεδομένα στο cloud δεν διαγράφηκαν.'); await render();
      }))));
}

async function planCard() {
  const [plans, subs, passes, credits] = await Promise.all([
    select('plans?select=*&order=monthly_cents'), select('subscriptions?select=plan_id'), select('discovery_passes?select=expires_at'), rpc('my_credits')]);
  return card('Πλάνο και credits',
    el('p', {textContent: `Credits: ${credits}. Πλάνο: ${plans.find(p => p.id === subs[0]?.plan_id)?.name ?? 'Δωρεάν'}${subs[0] ? ' (δοκιμαστικό)' : ''}.`}),
    el('ul', {}, ...plans.map(p => el('li', {textContent: `${p.name}: ${euro(p.monthly_cents)} τον μήνα, ${euro(p.annual_cents)} τον χρόνο, ${p.monthly_credits} credits τον μήνα`}))),
    el('p', {className: 'muted', textContent: 'Δεν γίνονται πληρωμές ούτε αυτόματες χρεώσεις. Τα credits δεν αγοράζουν ακόμα κάποια υπηρεσία.'}),
    passes[0] ? el('p', {textContent: 'Discovery Pass: λήγει ' + new Date(passes[0].expires_at).toLocaleString('el-GR') + '.'})
      : button('Ενεργοποίηση Discovery Pass (7 ημέρες, 3 credits)', run(async () => { await rpc('start_discovery_pass'); say('Το Discovery Pass ενεργοποιήθηκε.'); await render(); })));
}

function securityCard() {
  const s = session();
  const [label, password] = field('Νέος κωδικός (τουλάχιστον 12 χαρακτήρες)', {type: 'password', minLength: 12, required: true, autocomplete: 'new-password'});
  const form = el('form', {onsubmit: run(async e => { e.preventDefault(); await changePassword(password.value); e.target.reset(); say('Ο κωδικός άλλαξε.'); })},
    label, el('button', {type: 'submit', textContent: 'Αλλαγή κωδικού'}));
  const box = el('div');
  const mfa = s.user.factors.length ? el('p', {textContent: 'Ο δεύτερος παράγοντας (κωδικός από εφαρμογή) είναι ενεργός.'})
    : button('Ενεργοποίηση δεύτερου παράγοντα', run(async () => {
      const f = await enrollTotp();
      box.replaceChildren(
        el('p', {textContent: 'Σκάναρε την εικόνα με εφαρμογή κωδικών ή γράψε το κλειδί. Μετά δώσε τον κωδικό.'}),
        el('img', {alt: 'Κωδικός QR', width: 180, height: 180, className: 'qr', src: 'data:image/svg+xml;utf-8,' + encodeURIComponent(f.totp.qr_code)}),
        el('p', {textContent: 'Κλειδί: ' + f.totp.secret}),
        el('a', {href: f.totp.uri, textContent: 'Άνοιγμα στην εφαρμογή κωδικών αυτής της συσκευής'}),
        codeForm(f.id, async () => { await refreshUser(); await render(); }));
    }));
  return card('Ασφάλεια', form, mfa, box);
}

function privacyCard(profile, marketing) {
  const [nameLabel, name] = field('Όνομα εμφάνισης', {maxLength: 80, value: profile.display_name});
  const [mLabel, box] = field('Θέλω ενημερώσεις με email (προαιρετικό)', {type: 'checkbox', checked: marketing});
  box.addEventListener('change', run(async () => {
    await rpc('set_consent', {p_purpose: 'marketing_email', p_granted: box.checked, p_policy_version: POLICY}); say('Η επιλογή αποθηκεύτηκε.');
  }));
  const [dLabel, confirmText] = field('Για διαγραφή λογαριασμού γράψε DELETE', {autocomplete: 'off'});
  return card('Δεδομένα και συγκατάθεση',
    nameLabel, button('Αποθήκευση ονόματος', run(async () => {
      await updateProfile(session().user.id, {display_name: name.value}); say('Αποθηκεύτηκε.');
    })), mLabel,
    el('div', {className: 'actions'},
      button('Εξαγωγή όλων των δεδομένων λογαριασμού', run(async () => download('coinvault-account.json', JSON.stringify(await rpc('export_my_data'), null, 2)))),
      button('Διαγραφή του αντιγράφου στο cloud', run(async () => {
        if (!confirm('Να διαγραφεί η συλλογή από το cloud; Η τοπική συλλογή μένει.')) return;
        await rpc('delete_my_cloud_vault'); localStorage.removeItem(META); say('Το αντίγραφο στο cloud διαγράφηκε.'); await render();
      }), 'danger')),
    dLabel, button('Διαγραφή λογαριασμού', run(async () => {
      if (confirmText.value !== 'DELETE') { say('Γράψε DELETE για επιβεβαίωση.'); return; }
      await rpc('delete_my_account', {p_confirm: 'DELETE'});
      localStorage.removeItem(AUTH); localStorage.removeItem(META); localStorage.removeItem(BACKUP);
      say('Ο λογαριασμός διαγράφηκε. Η τοπική συλλογή μένει σε αυτή τη συσκευή.'); await render();
    }), 'danger'));
}

async function leave() {
  const remove = confirm('Να αφαιρεθεί και η συλλογή από αυτή τη συσκευή; (OK: αφαίρεση. Άκυρο: μένει στη συσκευή.)');
  if (remove) {
    const r = await sync();
    if (r.state !== 'ok' && !confirm('Υπάρχουν αλλαγές που δεν επιβεβαίωσα στο cloud. Να αφαιρεθούν παρόλα αυτά;')) return;
    if (r.state === 'ok' && r.conflicts && !confirm('Υπάρχουν συγκρούσεις που δεν έλυσες. Να αφαιρεθεί η τοπική συλλογή;')) return;
  }
  await signOut();
  if (remove) { localStorage.removeItem(VAULT); localStorage.removeItem(META); localStorage.removeItem(BACKUP); }
  say('Αποσυνδέθηκες.'); await render();
}

function resetCard(r) {
  const [pLabel, password] = field('Νέος κωδικός (τουλάχιστον 12 χαρακτήρες)', {type: 'password', minLength: 12, required: true, autocomplete: 'new-password'});
  const [cLabel, code] = field('Κωδικός 6 ψηφίων', {inputMode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxLength: 6, required: true});
  const form = el('form', {onsubmit: run(async e => {
    e.preventDefault(); say('');
    await r.finish(password.value, code.value);
    say('Ο κωδικός άλλαξε. Συνδέσου με τον νέο κωδικό.');
    root.replaceChildren(...signedOut());
  })}, pLabel, r.needsCode ? cLabel : null, el('button', {type: 'submit', className: 'primary', textContent: 'Αποθήκευση νέου κωδικού'}));
  return card('Νέος κωδικός', el('p', {textContent: r.email}), form);
}

// Coming back from the reset email: read the token, then take it out of the address bar.
async function start() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const recovering = hash.get('type') === 'recovery' && hash.get('access_token');
  const failed = hash.get('error_code');
  if (!configured || (!recovering && !failed)) return render();
  history.replaceState(null, '', location.pathname);
  if (recovering) {
    try { root.replaceChildren(resetCard(await recovery(recovering))); return; }
    catch (e) { fail(e); return render(); }
  }
  say(message(failed)); return render();
}

let turn = 0;
async function render() {
  const mine = ++turn;
  const show = nodes => { if (mine === turn) root.replaceChildren(...nodes.filter(Boolean)); };
  if (!configured) return show([card('Μη διαθέσιμο', el('p', {textContent: 'Οι λογαριασμοί δεν έχουν ρυθμιστεί σε αυτή την έκδοση. Η συλλογή λειτουργεί τοπικά.'}))]);
  const s = session();
  if (!s) return show(signedOut());
  const head = card('Λογαριασμός', el('p', {textContent: s.user.email}), button('Αποσύνδεση', run(leave)));
  if (needsMfa(s)) return show([head, card('Δεύτερος παράγοντας', codeForm(s.user.factors[0].id, render))]);
  const local = () => [head, meta().conflicts.length && meta().userId === s.user.id ? conflictCard(meta()) : null];
  try {
    const [consents, profiles] = await Promise.all([
      select('consents?select=purpose,granted&order=id.desc'), select('profiles?select=display_name')]);
    const current = p => consents.find(c => c.purpose === p)?.granted === true;
    const plan = await planCard();
    show([...local(), syncCard(current('cloud_storage')), plan, securityCard(), privacyCard(profiles[0], current('marketing_email'))]);
  } catch (e) {
    // The second factor was added on another device after this one signed in.
    if (e.code === 'mfa_required' && !needsMfa()) {
      try { await refreshUser(); if (needsMfa()) return render(); } catch (again) { e = again; }
    }
    fail(e);
    if (!session()) return show(signedOut());
    show([...local(), card('Χωρίς σύνδεση με τον διακομιστή',
      el('p', {textContent: 'Η συλλογή δουλεύει κανονικά στη συσκευή. Άνοιξε ξανά τη σελίδα όταν έχεις δίκτυο.'}),
      button('Εξαγωγή της τοπικής συλλογής', run(exportLocal)))]);
  }
}
window.addEventListener('online', () => { if (!root.querySelector('input[autocomplete="new-password"]') || session()) render(); });
start();
