// Small Supabase client (Auth + RPC) and the sync run. No third-party code.
import {SUPABASE_URL, SUPABASE_KEY} from './config.mjs';
import {decode, encode} from './model.mjs';
import {diff, merge, known, rebuild} from './sync.mjs';

export const configured = !!(SUPABASE_URL && SUPABASE_KEY);
export const POLICY = '2026-12-valuation';
export const VAULT = 'coinvault-alpha-v1';
export const AUTH = 'coinvault-auth-v1';
export const META = 'coinvault-sync-v1';
export const BACKUP = 'coinvault-premigration-v1';

const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
export const session = () => read(AUTH);
export const meta = () => read(META) ?? {userId: null, base: {}, conflicts: [], lastSync: null};
export const saveMeta = m => localStorage.setItem(META, JSON.stringify(m));
export const localRaw = () => localStorage.getItem(VAULT);
export const localItems = () => { const raw = localRaw(); return raw === null ? [] : decode(raw); };
export function writeLocal(items) {
  localStorage.setItem(VAULT, encode(items));
  window.dispatchEvent(new StorageEvent('storage', {key: VAULT})); // same tab: vault.js reloads
}

export class CloudError extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }

async function request(path, {method = 'GET', body, token} = {}) {
  let r;
  try {
    r = await fetch(SUPABASE_URL + path, {method, cache: 'no-store', headers: {apikey: SUPABASE_KEY,
      ...(token ? {Authorization: 'Bearer ' + token} : {}), ...(body ? {'Content-Type': 'application/json'} : {})},
      body: body && JSON.stringify(body)});
  } catch { throw new CloudError('offline', 0); }
  const text = await r.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  // Auth ended this session on the server (for example, a second factor was verified on another device).
  if (token && data?.error_code === 'session_not_found') {
    if (session()?.access_token === token) localStorage.removeItem(AUTH);
    throw new CloudError('not_signed_in', 401);
  }
  if (data?.error_code === 'unknown') delete data.error_code; // the limits of our own sign-up check arrive only in msg
  if (!r.ok) throw new CloudError(data?.message || data?.error_code || data?.msg || data?.error || String(r.status), r.status);
  return data;
}

const claims = token => { try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; } };

function keep(data, previous) {
  const user = data.user ?? previous.user;
  const s = {access_token: data.access_token, refresh_token: data.refresh_token,
    expires_at: claims(data.access_token).exp * 1000, aal: claims(data.access_token).aal,
    user: {id: user.id, email: user.email, factors: (user.factors ?? []).filter(f => f.status === 'verified').map(f => ({id: f.id}))}};
  localStorage.setItem(AUTH, JSON.stringify(s));
  return s;
}

const locked = (name, fn) => navigator.locks ? navigator.locks.request(name, fn) : fn();

export async function token() {
  return locked('coinvault-token', async () => {
    const s = session();
    if (!s) throw new CloudError('not_signed_in', 401);
    if (s.expires_at - Date.now() > 60000) return s.access_token;
    try {
      return keep(await request('/auth/v1/token?grant_type=refresh_token', {method: 'POST', body: {refresh_token: s.refresh_token}}), s).access_token;
    } catch (e) {
      if (e.status >= 400 && e.status < 500) { localStorage.removeItem(AUTH); throw new CloudError('not_signed_in', 401); }
      throw e;
    }
  });
}

export const needsMfa = (s = session()) => !!s && s.user.factors.length > 0 && s.aal !== 'aal2';
// The answer of the anti-robot check, when the site uses one. The server verifies it.
const proof = captcha => captcha ? {gotrue_meta_security: {captcha_token: captcha}} : {};
export async function signIn(email, password, captcha) {
  return keep(await request('/auth/v1/token?grant_type=password', {method: 'POST', body: {email, password, ...proof(captcha)}}), {});
}
// Never says whether the email already has an account, and never signs in: the email must be confirmed first.
export async function signUp(email, password, termsVersion, backTo, captcha) {
  try {
    await request('/auth/v1/signup?redirect_to=' + encodeURIComponent(backTo),
      {method: 'POST', body: {email, password, data: {terms_version: termsVersion}, ...proof(captcha)}});
  } catch (e) { if (!['user_already_exists', 'email_exists', 'User already registered'].includes(e.code)) throw e; }
}
export async function refreshUser() {
  const t = await token(), user = await request('/auth/v1/user', {token: t}), s = session();
  return keep({access_token: s.access_token, refresh_token: s.refresh_token, user}, s);
}
export async function signOut() {
  try { await request('/auth/v1/logout?scope=local', {method: 'POST', token: await token()}); } catch { /* offline: the device forgets anyway */ }
  localStorage.removeItem(AUTH);
}
export async function changePassword(password) { await request('/auth/v1/user', {method: 'PUT', token: await token(), body: {password}}); }
export async function enrollTotp() {
  return request('/auth/v1/factors', {method: 'POST', token: await token(), body: {factor_type: 'totp', friendly_name: 'CollectVista 360 ' + Date.now()}});
}
export async function verifyTotp(factorId, code) {
  const t = await token();
  const challenge = await request(`/auth/v1/factors/${factorId}/challenge`, {method: 'POST', token: t});
  const data = await request(`/auth/v1/factors/${factorId}/verify`, {method: 'POST', token: t, body: {challenge_id: challenge.id, code}});
  return keep(data, session());
}

export async function rpc(name, args = {}) { return request('/rest/v1/rpc/' + name, {method: 'POST', token: await token(), body: args}); }
export async function askAi(body) { return request('/functions/v1/ai', {method: 'POST', token: await token(), body}); }
export async function select(path) { return request('/rest/v1/' + path, {token: await token()}); }

// Public Auth settings; used to warn the admin if registration was left open.
export const authSettings = () => request('/auth/v1/settings');
export async function updateProfile(id, patch) {
  await request('/rest/v1/profiles?id=eq.' + encodeURIComponent(id), {method: 'PATCH', token: await token(), body: patch});
}

// ---------- forgotten password ----------
export const requestPasswordReset = (email, backTo, captcha) =>
  request('/auth/v1/recover?redirect_to=' + encodeURIComponent(backTo), {method: 'POST', body: {email, ...proof(captcha)}});

// The email link returns here with a short-lived token. It stays in memory and never becomes a sign-in.
export async function recovery(accessToken) {
  let t = accessToken;
  const user = await request('/auth/v1/user', {token: t});
  const factor = (user.factors ?? []).find(f => f.status === 'verified');
  let strong = !factor;
  return {
    email: user.email,
    needsCode: !!factor,
    async finish(password, code) {
      if (!strong) {
        const challenge = await request(`/auth/v1/factors/${factor.id}/challenge`, {method: 'POST', token: t});
        t = (await request(`/auth/v1/factors/${factor.id}/verify`, {method: 'POST', token: t, body: {challenge_id: challenge.id, code}})).access_token;
        strong = true;
      }
      await request('/auth/v1/user', {method: 'PUT', token: t, body: {password}});
      // A reset ends every session, here and on other devices.
      try { await request('/auth/v1/logout?scope=global', {method: 'POST', token: t}); } catch { /* the password is already changed */ }
      if (session()?.user.id === user.id) localStorage.removeItem(AUTH);
    },
  };
}

// Returns {state}. Never changes local data unless the server answered.
export function sync({allowDeletes = false} = {}) {
  return locked('coinvault-sync', async () => {
    const s = session();
    if (!configured || !s) return {state: 'signed-out'};
    const m = meta();
    if (!m.userId) return {state: 'not-linked'};
    if (m.userId !== s.user.id) return {state: 'other-account'};
    let sent, raw;
    try { raw = localRaw(); sent = localItems(); } catch { return {state: 'local-damaged'}; }
    const base = raw === null ? {} : m.base; // a cleared device downloads again; it never deletes the cloud copy
    const changes = diff(sent, base);
    const deletions = changes.filter(c => c.deleted).length;
    if (deletions > 5 && !allowDeletes) return {state: 'confirm-deletes', deletions};
    try {
      const reply = await rpc('sync_vault_changes', {p_changes: changes, p_known: known(base)});
      if (session()?.user.id !== s.user.id || (raw !== null && localRaw() === null)) return {state: 'interrupted'};
      const merged = merge({sent, current: localItems(), base, items: rebuild(base, reply), conflicts: reply.conflicts});
      writeLocal(merged.items);
      saveMeta({...m, base: merged.base, conflicts: merged.conflicts, lastSync: new Date().toISOString()});
      return {state: 'ok', conflicts: merged.conflicts.length};
    } catch (e) {
      return {state: e.code ?? e.message};
    }
  });
}

export const MESSAGES = {
  ok: ['Ο συγχρονισμός ολοκληρώθηκε.', 'Sync complete.'],
  offline: ['Χωρίς σύνδεση. Οι αλλαγές μένουν στη συσκευή και θα σταλούν αργότερα.', 'No connection. The changes stay on the device and will be sent later.'],
  'signed-out': ['Δεν έχεις συνδεθεί.', 'You are not signed in.'],
  not_signed_in: ['Η σύνδεση έληξε. Συνδέσου ξανά.', 'Your session ended. Sign in again.'],
  'not-linked': ['Η συλλογή αυτής της συσκευής δεν έχει συνδεθεί ακόμα με τον λογαριασμό.', 'The collection on this device is not linked to the account yet.'],
  'other-account': ['Η συσκευή έχει συλλογή άλλου λογαριασμού. Δεν στέλνεται τίποτα.', 'The device holds the collection of another account. Nothing is sent.'],
  'local-damaged': ['Τα τοπικά δεδομένα δεν διαβάζονται. Δεν στάλθηκε και δεν άλλαξε τίποτα.', 'The local data cannot be read. Nothing was sent and nothing changed.'],
  'confirm-deletes': ['Πολλές διαγραφές περιμένουν επιβεβαίωση στη σελίδα Λογαριασμός.', 'Many deletions are waiting for confirmation on the Account page.'],
  consent_required: ['Δεν έχεις δώσει συγκατάθεση για αποθήκευση στο cloud.', 'You have not agreed to cloud storage.'],
  account_suspended: ['Ο λογαριασμός είναι σε αναστολή. Μπορείς να κάνεις εξαγωγή των δεδομένων σου.', 'The account is suspended. You can export your data.'],
  item_limit: ['Ξεπερνιέται το όριο των 1000 αντικειμένων.', 'The limit of 1000 items is exceeded.'],
  invalid_credentials: ['Λάθος email ή κωδικός.', 'Wrong email or password.'],
  'Invalid login credentials': ['Λάθος email ή κωδικός.', 'Wrong email or password.'],
  pass_already_used: ['Έχεις ήδη χρησιμοποιήσει το Discovery Pass.', 'You have already used the Discovery Pass.'],
  admin_requires_role_and_mfa: ['Πρέπει να έχεις ρόλο διαχειριστή και να δώσεις τον κωδικό δεύτερου παράγοντα.', 'You need the administrator role and the second factor code.'],
  mfa_required: ['Δώσε τον κωδικό δεύτερου παράγοντα στη σελίδα Λογαριασμός.', 'Enter the second factor code on the Account page.'],
  otp_expired: ['Ο σύνδεσμος έληξε ή χρησιμοποιήθηκε ήδη. Ζήτησε νέο.', 'The link expired or was already used. Ask for a new one.'],
  over_email_send_rate_limit: ['Στάλθηκαν πολλά email. Δοκίμασε ξανά αργότερα.', 'Too many emails were sent. Try again later.'],
  over_request_rate_limit: ['Πολλές προσπάθειες. Δοκίμασε ξανά αργότερα.', 'Too many attempts. Try again later.'],
  same_password: ['Ο νέος κωδικός πρέπει να διαφέρει από τον παλιό.', 'The new password must differ from the old one.'],
  weak_password: ['Ο κωδικός είναι πολύ αδύναμος.', 'The password is too weak.'],
  mfa_verification_failed: ['Λάθος κωδικός 6 ψηφίων.', 'Wrong 6 digit code.'],
  too_many_changes: ['Πάρα πολλές αλλαγές συγκατάθεσης. Επικοινώνησε με τον διαχειριστή.', 'Too many consent changes. Contact the administrator.'],
  insufficient_credits: ['Δεν έχεις αρκετά credits.', 'You do not have enough credits.'],
  trial_expired: ['Το Discovery Pass έληξε.', 'The Discovery Pass has expired.'],
  no_entitlement: ['Πρέπει να έχεις Discovery Pass ή πλάνο.', 'You need a Discovery Pass or a plan.'],
  advanced_not_permitted: ['Το προηγμένο μοντέλο δεν περιλαμβάνεται στο πλάνο σου.', 'The advanced model is not included in your plan.'],
  request_in_flight: ['Ένα αίτημά σου τρέχει ήδη. Περίμενε να τελειώσει.', 'One of your requests is still running. Wait for it to finish.'],
  previous_attempt_failed: ['Η προηγούμενη προσπάθεια απέτυχε. Στείλε ξανά.', 'The previous attempt failed. Send it again.'],
  provider_error: ['Η υπηρεσία AI απέτυχε. Δεν χρεώθηκαν credits.', 'The AI service failed. No credits were charged.'],
  provider_timeout: ['Η υπηρεσία AI άργησε πολύ. Δεν χρεώθηκαν credits.', 'The AI service took too long. No credits were charged.'],
  engine_unavailable: ['Ο έλεγχος κόστους δεν απαντά. Δεν έγινε κανένα αίτημα.', 'Cost control is not answering. No request was made.'],
  trial_rate_limited: ['Δόθηκαν πολλά Discovery Pass σήμερα. Δοκίμασε αύριο.', 'Too many Discovery Passes were given today. Try tomorrow.'],
  trial_budget_unavailable: ['Δεν υπάρχει τώρα διαθέσιμο ποσό για δοκιμές. Δοκίμασε αργότερα.', 'There is no trial budget right now. Try later.'],
  signup_disabled: ['Η εγγραφή είναι κλειστή.', 'Sign-up is closed.'],
  'Signups not allowed for this instance': ['Η εγγραφή είναι κλειστή.', 'Sign-up is closed.'],
  captcha_failed: ['Ο έλεγχος για αυτόματα προγράμματα δεν ολοκληρώθηκε. Δοκίμασε ξανά.', 'The check for automated programs was not completed. Try again.'],
  captcha_blocked: ['Ο έλεγχος για αυτόματα προγράμματα δεν φορτώθηκε. Έλεγξε τη σύνδεση ή το πρόγραμμα αποκλεισμού περιεχομένου.', 'The check for automated programs did not load. Check your connection or content blocker.'],
  email_not_confirmed: ['Επιβεβαίωσε πρώτα το email σου.', 'Confirm your email first.'],
  invalid_comparable: ['Κάποιο στοιχείο της τιμής δεν είναι έγκυρο. Έλεγξε ποσό, ημερομηνίες, ισοτιμία και σύνδεσμο.', 'Some detail of the price is not valid. Check the amount, dates, exchange rate and link.'],
  unknown_item: ['Το αντικείμενο δεν υπάρχει στο cloud. Κάνε συγχρονισμό.', 'The item is not in the cloud. Sync first.'],
  unknown_comparable: ['Η τιμή δεν υπάρχει πια.', 'The price no longer exists.'],
  comparable_limit: ['Έφτασες το όριο: 60 τιμές ανά αντικείμενο και 2000 συνολικά.', 'You reached the limit: 60 prices per item and 2000 in total.'],
  valuation_limit: ['Έφτασες το όριο: 30 αποθηκευμένες αποτιμήσεις ανά αντικείμενο και 1000 συνολικά.', 'You reached the limit: 30 saved valuations per item and 1000 in total.'],
  insufficient_evidence: ['Δεν υπάρχουν αρκετές πωλήσεις για αποτίμηση.', 'There are not enough sales for a valuation.'],
  invalid_source: ['Κάποιο στοιχείο της πηγής λείπει ή δεν είναι έγκυρο. Για να επιτρέψεις τη χρήση, συμπλήρωσε κάτοχο δικαιωμάτων και επιτρεπτή χρήση.', 'Some detail of the source is missing or not valid. To allow the use, fill in the rights holder and the permitted use.'],
  market_closed: ['Το marketplace είναι κλειστό.', 'The marketplace is closed.'],
  join_first: ['Συμπλήρωσε πρώτα το προφίλ σου στο marketplace.', 'Fill in your marketplace profile first.'],
  invalid_profile: ['Συμπλήρωσε όνομα έως 40 χαρακτήρες και συμφώνησε με τους όρους.', 'Give a name of up to 40 characters and agree to the terms.'],
  name_taken: ['Το όνομα χρησιμοποιείται ήδη.', 'The name is already in use.'],
  declaration_required: ['Πρέπει να κάνεις τη δήλωση του πωλητή.', 'You must make the seller statement.'],
  origin_required: ['Για αρχαίο ή πολιτιστικό αντικείμενο πρέπει να γράψεις τη χώρα προέλευσης.', 'For an antiquity or cultural object you must give the country of origin.'],
  permit_missing: ['Λείπει η άδεια. Ο πωλητής πρέπει πρώτα να στείλει το έγγραφο.', 'The permit is missing. The seller must send the document first.'],
  permit_not_asked: ['Δεν ζητείται έγγραφο για αυτή την αγγελία.', 'No document is asked for on this listing.'],
  invalid_file: ['Το αρχείο πρέπει να είναι PDF, JPEG ή PNG έως 3 MB.', 'The file must be a PDF, JPEG or PNG of up to 3 MB.'],
  invalid_listing: ['Κάποιο στοιχείο της αγγελίας λείπει ή δεν είναι έγκυρο.', 'Some detail of the listing is missing or not valid.'],
  listing_limit: ['Έφτασες το όριο των 100 αγγελιών.', 'You reached the limit of 100 listings.'],
  unknown_listing: ['Η αγγελία δεν είναι πια διαθέσιμη.', 'The listing is no longer available.'],
  listing_changed: ['Η αγγελία άλλαξε στο μεταξύ. Ανανέωσε τη σελίδα και έλεγξέ την ξανά.', 'The listing changed meanwhile. Refresh the page and check it again.'],
  own_listing: ['Η αγγελία είναι δική σου.', 'The listing is yours.'],
  invalid_offer: ['Μη έγκυρο ποσό προσφοράς.', 'Invalid offer amount.'],
  offer_open: ['Έχεις ήδη ανοιχτή προσφορά σε αυτή την αγγελία.', 'You already have an open offer on this listing.'],
  unknown_offer: ['Η προσφορά δεν είναι πια ανοιχτή.', 'The offer is no longer open.'],
  unknown_conversation: ['Η συνομιλία δεν υπάρχει.', 'The conversation does not exist.'],
  invalid_message: ['Γράψε μήνυμα έως 2000 χαρακτήρες.', 'Type a message of up to 2000 characters.'],
  not_available: ['Η επικοινωνία με αυτό το μέλος δεν είναι διαθέσιμη.', 'Contact with this member is not available.'],
  rate_limited: ['Έφτασες το όριο ενεργειών. Δοκίμασε ξανά αργότερα.', 'You reached the limit of actions. Try again later.'],
  invalid_report: ['Γράψε τι συνέβη, έως 1000 χαρακτήρες.', 'Say what happened, in up to 1000 characters.'],
  note_required: ['Γράψε πρώτα τον λόγο.', 'Type the reason first.'],
  check_flags: ['Έλεγξε τις σημάνσεις και τσέκαρε το πλαίσιο.', 'Check the flags and tick the box.'],
  uploads_closed: ['Τα ανεβάσματα φωτογραφιών είναι κλειστά. Οι φωτογραφίες μένουν στη συσκευή και θα σταλούν όταν ανοίξουν.', 'Photo uploads are closed. The photos stay on the device and will be sent when uploads open.'],
  media_sync_closed: ['Ο συγχρονισμός φωτογραφιών είναι κλειστός.', 'Photo synchronisation is closed.'],
  waiting: ['Ο συγχρονισμός φωτογραφιών περιμένει ή εκτελείται ήδη.', 'Photo synchronisation is waiting or already running.'],
  storage_full: ['Ο χώρος σου στο cloud γέμισε. Η φωτογραφία μένει στη συσκευή.', 'Your cloud space is full. The photo stays on the device.'],
  no_storage: ['Πρέπει να έχεις συνδρομή ή ενεργό Discovery Pass για νέα ανεβάσματα. Η φωτογραφία μένει στη συσκευή.', 'You need a plan or an active Discovery Pass for new uploads. The photo stays on the device.'],
  upload_limit: ['Έφτασες το όριο ανεβασμάτων της ημέρας ή του μήνα. Θα ξαναδοκιμάσω αργότερα.', 'You reached the upload limit of the day or month. It will be tried again later.'],
  download_limit: ['Έφτασες το όριο λήψεων της ημέρας.', 'You reached the download limit of the day.'],
  platform_limit: ['Η πλατφόρμα έφτασε το συνολικό της όριο. Δεν έγινε καμία χρέωση. Δοκίμασε αργότερα.', 'The platform reached its overall limit. Nothing was charged. Try again later.'],
  photo_limit: ['Έφτασες το όριο φωτογραφιών: 12 ανά αντικείμενο και 8 ανά αγγελία.', 'You reached the photo limit: 12 per item and 8 per listing.'],
  photo_type: ['Το αρχείο δεν είναι φωτογραφία JPEG, PNG, WebP ή HEIC.', 'The file is not a JPEG, PNG, WebP or HEIC photo.'],
  photo_damaged: ['Η φωτογραφία δεν διαβάζεται. Το αρχείο έχει πρόβλημα.', 'The photo cannot be read. The file is damaged.'],
  photo_dimensions: ['Η φωτογραφία έχει πολύ μεγάλες διαστάσεις για αυτή τη συσκευή (όριο 80 εκατομμύρια σημεία).', 'The photo is too large for this device (limit 80 million points).'],
  photo_too_large: ['Το αρχείο είναι πολύ μεγάλο (όριο 40 MB).', 'The file is too large (limit 40 MB).'],
  heic_unsupported: ['Αυτός ο browser δεν ανοίγει φωτογραφίες HEIC. Άνοιξε τη σελίδα με Safari σε iPad ή iPhone, ή αποθήκευσε τη φωτογραφία ως JPEG. Στο iPhone: Ρυθμίσεις, Κάμερα, Μορφές, «Πιο συμβατή».', 'This browser cannot open HEIC photos. Open the page with Safari on an iPad or iPhone, or save the photo as JPEG. On an iPhone: Settings, Camera, Formats, “Most Compatible”.'],
  device_storage: ['Ο browser δεν επιτρέπει αποθήκευση φωτογραφιών σε αυτή τη συσκευή ή γέμισε ο χώρος της.', 'The browser does not allow photos to be stored on this device, or the device is full.'],
  invalid_photo: ['Η φωτογραφία δεν έγινε δεκτή. Έλεγξε ότι το αντικείμενο υπάρχει στο cloud.', 'The photo was not accepted. Check that the item exists in the cloud.'],
  upload_failed: ['Το ανέβασμα δεν ολοκληρώθηκε. Θα ξαναδοκιμάσω.', 'The upload was not completed. It will be tried again.'],
  unknown_photo: ['Η φωτογραφία δεν υπάρχει πια.', 'The photo no longer exists.'],
  photo_missing: ['Η φωτογραφία δεν βρέθηκε στον πάροχο.', 'The photo was not found at the provider.'],
  photo_changed: ['Η φωτογραφία άλλαξε σε άλλη συσκευή. Κάνε συγχρονισμό.', 'The photo changed on another device. Synchronise first.'],
  packages_closed: ['Τα εικονικά πακέτα είναι κλειστά.', 'Simulated packages are closed.'],
  plan_required: ['Τα πακέτα προστίθενται μόνο σε συνδρομή.', 'Packages are added only to a plan.'],
  package_limit: ['Έφτασες το όριο πακέτων.', 'You reached the limit of packages.'],
  agreement_required: ['Πρέπει να συμφωνήσεις πρώτα.', 'You must agree first.'],
  invalid_package: ['Το πακέτο δεν είναι διαθέσιμο.', 'The package is not available.'],
  invalid_setting: ['Μη έγκυρη τιμή.', 'Invalid value.'],
  interrupted: ['Ο συγχρονισμός διακόπηκε. Δοκίμασε ξανά.', 'The sync was interrupted. Try again.'],
};
export const message = code => MESSAGES[code] ?? ['Κάτι δεν πέτυχε (' + code + ').', 'Something went wrong (' + code + ').'];
