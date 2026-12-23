// Closed marketplace sandbox against a LOCAL Supabase stack. Every listing is a test. No payments exist.
import test, {beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createUser, withMfa, signIn, rpc, rest, DB_URL} from '../helpers/stack.mjs';

const sql = q => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atc', q], {encoding: 'utf8'}).trim();
const must = r => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const fails = (r, code) => { assert.equal(r.ok, false, JSON.stringify(r.data)); assert.equal(r.data.message, code); };
beforeEach(() => sql('delete from market.sellers; update market.settings set is_open = true'));

let boss;
async function admin() {
  if (boss) return boss;
  const u = await createUser('admin');
  sql(`insert into public.user_roles(user_id, role) values ('${u.id}', 'admin')`);
  return boss = await withMfa(u);
}
async function member(name) {
  const u = await createUser('m');
  must(await rpc(u, 'market_join', {p_name: name, p_trader: 'private', p_agree: true}));
  return u;
}
const ad = (o = {}) => ({title: 'Δραχμή 1973', description: 'Ασημένιο νόμισμα', category: 'Νομίσματα', made_year: 1973, condition: 'Καλή', asking_cents: 5000, certificate: '', declared: true, ...o});
const list = (u, o) => rpc(u, 'market_save_listing', {p: ad(o)});
const queue = async () => must(await rpc(await admin(), 'admin_market')).listings;
const decide = async (id, o = {}) => rpc(await admin(), 'admin_market_decide', {p_listing: id, p_version: (await queue()).find(l => l.id === id)?.version ?? 1, p_action: 'approve', p_note: '', p_checked: false, ...o});
async function published(u, o) { const id = must(await list(u, o)); must(await decide(id)); return id; }
const home = async u => must(await rpc(u, 'market_home'));
async function deal() {
  const [seller, buyer] = [await member('Πωλητής'), await member('Αγοραστής')];
  const id = await published(seller);
  must(await rpc(buyer, 'market_offer', {p_listing: id, p_amount_cents: 4000}));
  const conv = (await home(buyer)).conversations[0].id;
  return {seller, buyer, id, conv};
}
const talk = (u, conv) => rpc(u, 'market_conversation', {p_conversation: conv});
const send = (u, conv, body = 'Καλησπέρα') => rpc(u, 'market_send', {p_listing: null, p_conversation: conv, p_body: body});

test('the migration leaves the marketplace closed; closed means no listings, offers or messages', async () => {
  assert.match(sql("select column_default from information_schema.columns where table_schema = 'market' and table_name = 'settings' and column_name = 'is_open'"), /false/);
  const {seller, buyer, id, conv} = await deal();
  must(await rpc(await admin(), 'admin_market_open', {p_open: false}));
  const h = await home(buyer);
  assert.deepEqual([h.open, h.listings.length], [false, 0]);
  fails(await list(seller), 'market_closed');
  fails(await rpc(buyer, 'market_offer', {p_listing: id, p_amount_cents: 1}), 'market_closed');
  fails(await send(buyer, conv), 'market_closed');
  fails(await rpc(await createUser('x'), 'market_join', {p_name: 'x', p_trader: 'private', p_agree: true}), 'market_closed');
  must(await talk(buyer, conv)); // reading and leaving stay possible
  must(await rpc(buyer, 'market_leave'));
});

test('joining needs agreement and an honest trader statement', async () => {
  const u = await createUser('j');
  for (const bad of [{p_agree: false}, {p_agree: null}, {p_name: ' '}, {p_name: 'x'.repeat(41)}, {p_trader: 'undeclared'}, {p_trader: 'x'}])
    fails(await rpc(u, 'market_join', {p_name: 'Όνομα', p_trader: 'private', p_agree: true, ...bad}), 'invalid_profile');
  fails(await list(u), 'join_first');
  must(await rpc(u, 'market_join', {p_name: 'Όνομα', p_trader: 'business', p_agree: true}));
  const other = await createUser('j');
  fails(await rpc(other, 'market_join', {p_name: ' όνομα ', p_trader: 'private', p_agree: true}), 'name_taken');
  const me = (await home(u)).me;
  assert.deepEqual([me.name, me.trader, me.identity], ['Όνομα', 'business', 'unverified']);
});

test('a listing is seen by others only after the administrator approves that exact version', async () => {
  const [seller, buyer] = [await member('Α'), await member('Β')];
  const id = must(await list(seller));
  assert.equal((await home(buyer)).listings.length, 0);
  assert.equal((await home(seller)).mine[0].status, 'review');
  must(await rpc(seller, 'market_save_listing', {p: ad({id, title: 'Άλλος τίτλος'})}));
  fails(await decide(id, {p_version: 1}), 'listing_changed');
  must(await decide(id));
  const shown = (await home(buyer)).listings[0];
  assert.deepEqual([shown.title, shown.is_test, shown.seller, shown.possession, shown.authentication], ['Άλλος τίτλος', true, 'Α', 'unproven', 'none']);
  must(await rpc(seller, 'market_save_listing', {p: ad({id, title: 'Αλλαγή μετά την έγκριση'})}));
  assert.equal((await home(buyer)).listings.length, 0);
});

test('nothing shown to members contains account ids or emails', async () => {
  const {seller, buyer, conv} = await deal();
  must(await send(buyer, conv)); must(await rpc(buyer, 'market_block', {p_listing: null, p_conversation: conv}));
  for (const u of [seller, buyer]) {
    const text = JSON.stringify([await home(u), must(await talk(u, conv))]);
    for (const x of [seller, buyer]) { assert.ok(!text.includes(x.id)); assert.ok(!text.includes(x.email)); }
  }
});

test('a refused or removed listing gives its reason to the seller', async () => {
  const [seller, buyer] = [await member('Α'), await member('Β')];
  const id = must(await list(seller));
  fails(await decide(id, {p_action: 'reject', p_note: ' '}), 'note_required');
  must(await decide(id, {p_action: 'reject', p_note: 'Λείπει η κατάσταση'}));
  let mine = (await home(seller)).mine[0];
  assert.deepEqual([mine.status, mine.note], ['draft', 'Λείπει η κατάσταση']);
  must(await rpc(seller, 'market_save_listing', {p: ad({id})}));
  must(await decide(id));
  must(await decide(id, {p_action: 'remove', p_note: 'Απαγορεύεται'}));
  mine = (await home(seller)).mine[0];
  assert.deepEqual([mine.status, mine.note], ['removed', 'Απαγορεύεται']);
  assert.equal((await home(buyer)).listings.length, 0);
  fails(await rpc(seller, 'market_save_listing', {p: ad({id})}), 'unknown_listing');
});

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 65)]).toString('base64');
const permit = (u, id, file = PDF) => rpc(u, 'market_send_permit', {p_listing: id, p_file: file});
const old = o => ({made_year: -300, origin: 'greece', ...o});
const open = async id => rpc(await admin(), 'admin_market_permit', {p_listing: id});
const files = () => sql('select count(*) from market.documents');

test('an antiquity needs an origin, and the year decides even when the seller does not say so', async () => {
  const seller = await member('Α');
  for (const o of [{made_year: 1830}, {made_year: -300}, {cultural: true}, old({origin: 'x'}), old({origin: 'foreign'}), old({origin: 'foreign', origin_country: ' '})])
    fails(await list(seller, o), 'origin_required');
  fails(await list(seller, old({declared: false})), 'declaration_required');
  must(await list(seller, old({cultural: false})));
  const l = (await home(seller)).mine[0];
  assert.deepEqual([l.cultural, l.origin, l.permit, l.status], [true, 'greece', 'requested', 'review']);
  must(await list(seller, {made_year: 1831, origin: 'greece'}));
  assert.deepEqual([(await home(seller)).mine[0].cultural, (await home(seller)).mine[0].permit], [false, 'none']);
});

test('Greek or unknown origin is published only after the administrator sees a permit', async () => {
  const [seller, buyer] = [await member('Α'), await member('Β')];
  for (const origin of ['greece', 'unknown']) {
    const id = must(await list(seller, old({origin})));
    fails(await decide(id), 'check_flags');
    fails(await decide(id, {p_checked: true}), 'permit_missing');
    fails(await open(id), 'permit_missing');
    must(await permit(seller, id));
    fails(await decide(id, {p_checked: true, p_version: 1}), 'listing_changed');
    const d = must(await open(id));
    assert.deepEqual([d.mime, d.content], ['application/pdf', PDF]);
    assert.equal((await home(buyer)).listings.length, 0);
    must(await decide(id, {p_checked: true}));
    const l = (await home(buyer)).listings[0];
    assert.deepEqual([l.cultural, l.origin, l.permit], [true, origin, 'verified']);
    assert.equal(files(), '0'); // the file is erased at the decision
    must(await rpc(seller, 'market_withdraw', {p_listing: id}));
  }
  assert.throws(() => sql(`insert into market.listings (seller_id, title, asking_cents, is_cultural, origin, status) values ('${seller.id}', 'x', 1, true, 'greece', 'published')`), /cultural_permit/);
  assert.throws(() => sql(`insert into market.listings (seller_id, title, asking_cents, made_year) values ('${seller.id}', 'x', 1, 1500)`), /old_items_are_cultural/);
  assert.equal(sql("select count(*) > 0 from audit.log where action = 'market_view_permit'"), 't');
});

test('foreign origin needs review, and a document only when the administrator asks', async () => {
  const seller = await member('Α');
  const id = must(await list(seller, old({origin: 'foreign', origin_country: 'Ιταλία'})));
  fails(await permit(seller, id), 'permit_not_asked');
  fails(await decide(id), 'check_flags');
  const ask = async (note, p_version) => rpc(await admin(), 'admin_market_ask_permit', {p_listing: id, p_version, p_note: note});
  fails(await ask(' ', 1), 'note_required');
  fails(await ask('Στείλε άδεια εισαγωγής', 9), 'listing_changed');
  must(await ask('Στείλε άδεια εισαγωγής', 1));
  const l = (await home(seller)).mine[0];
  assert.deepEqual([l.permit, l.note], ['requested', 'Στείλε άδεια εισαγωγής']);
  fails(await decide(id, {p_checked: true}), 'permit_missing');
  must(await permit(seller, id));
  must(await decide(id, {p_checked: true}));
  const other = must(await list(seller, old({origin: 'foreign', origin_country: 'Ιταλία'})));
  must(await decide(other, {p_checked: true}));
});

test('permit files: only the seller sends, only the administrator opens, wrong files are refused', async () => {
  const [seller, other] = [await member('Α'), await member('Β')];
  const id = must(await list(seller, old()));
  fails(await permit(other, id), 'permit_not_asked');
  const raw = b => Buffer.concat([Buffer.from(b), Buffer.alloc(300)]).toString('base64');
  for (const f of ['', null, 'όχι base64', raw('<html><script>'), raw('GIF89a'), Buffer.from('%PDF-1').toString('base64'), Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(3145728)]).toString('base64')])
    fails(await permit(seller, id, f), 'invalid_file');
  must(await permit(seller, id, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(3000000)]).toString('base64')));
  must(await permit(seller, id));
  for (const u of [seller, other]) {
    fails(await rpc(u, 'admin_market_permit', {p_listing: id}), 'admin_requires_role_and_mfa');
    fails(await rpc(u, 'admin_market_ask_permit', {p_listing: id, p_version: 1, p_note: 'x'}), 'admin_requires_role_and_mfa');
    assert.equal((await rest(u, 'documents', {headers: {'Accept-Profile': 'market'}})).ok, false);
  }
  assert.equal((await rpc(null, 'admin_market_permit', {p_listing: id})).ok, false);
  assert.equal(must(await rpc(seller, 'export_my_data')).market.documents[0].type, 'application/pdf');
  assert.equal(must(await rpc(other, 'export_my_data')).market.documents.length, 0);
});

test('a permit file is erased on refusal, change, withdrawal and leaving', async () => {
  const seller = await member('Α');
  const fresh = async () => { const id = must(await list(seller, old())); must(await permit(seller, id)); assert.equal(files(), '1'); return id; };
  must(await decide(await fresh(), {p_action: 'reject', p_note: 'Δεν διαβάζεται'})); assert.equal(files(), '0');
  assert.equal((await home(seller)).mine[0].permit, 'rejected');
  const id = await fresh();
  must(await rpc(seller, 'market_save_listing', {p: ad(old({id}))})); assert.equal(files(), '0');
  assert.equal((await home(seller)).mine[0].permit, 'requested');
  must(await permit(seller, id)); must(await rpc(seller, 'market_withdraw', {p_listing: id})); assert.equal(files(), '0');
  await fresh(); must(await rpc(seller, 'market_leave')); assert.equal(files(), '0');
});

test('suspicious listings are flagged for the administrator', async () => {
  const seller = await member('Α');
  for (const o of [{made_year: null}, {title: 'ΑΡΧΑΊΟ νόμισμα'}, {description: 'Byzantine coin'}, {description: 'Βυζαντινός φόλλις'}, {category: 'Ορυκτά & πολύτιμοι λίθοι', description: 'απολίθωμα'}]) {
    const id = must(await list(seller, o));
    assert.ok((await queue()).find(l => l.id === id).flags.length > 0, JSON.stringify(o));
    fails(await decide(id), 'check_flags');
    must(await decide(id, {p_checked: true}));
  }
  const id = must(await list(seller));
  assert.deepEqual((await queue()).find(l => l.id === id).flags, []);
});

test('the database cannot hold a listing that is not a test', () => {
  assert.throws(() => sql('insert into market.listings (seller_id, title, asking_cents, is_test) select gen_random_uuid(), \'x\', 1, false'), /check constraint|sandbox/);
  assert.equal(sql("select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname ~ '(pay|checkout|charge|escrow|payout)'"), '0');
});

test('the server refuses invalid listings', async () => {
  const u = await member('Α');
  for (const bad of [{title: ' '}, {title: 'x'.repeat(121)}, {title: null}, {description: 'x'.repeat(2001)}, {category: 'x'}, {category: null}, {asking_cents: 0}, {asking_cents: -1},
    {asking_cents: 1.5}, {asking_cents: 1e11}, {asking_cents: null}, {condition: 'x'.repeat(121)}, {certificate: 'x'.repeat(121)}, {made_year: 'abc'}, {made_year: 3000}, {made_year: 0, origin: 'greece'}, {made_year: -10001, origin: 'greece'}])
    fails(await list(u, bad), 'invalid_listing');
  fails(await rpc(u, 'market_save_listing', {p: [1]}), 'invalid_listing');
});

test('others cannot change, withdraw or see a listing that is not published', async () => {
  const [a, b] = [await member('Α'), await member('Β')];
  const id = must(await list(a));
  fails(await rpc(b, 'market_save_listing', {p: ad({id})}), 'unknown_listing');
  fails(await rpc(b, 'market_withdraw', {p_listing: id}), 'unknown_listing');
  fails(await rpc(b, 'market_offer', {p_listing: id, p_amount_cents: 1}), 'unknown_listing');
  fails(await rpc(b, 'market_send', {p_listing: id, p_conversation: null, p_body: 'x'}), 'unknown_listing');
  must(await rpc(a, 'market_withdraw', {p_listing: id}));
  assert.equal((await home(a)).mine[0].status, 'withdrawn');
});

test('offers: one open per buyer, not on own listing, only the two sides see them', async () => {
  const {seller, buyer, id, conv} = await deal();
  fails(await rpc(seller, 'market_offer', {p_listing: id, p_amount_cents: 1}), 'own_listing');
  fails(await rpc(buyer, 'market_offer', {p_listing: id, p_amount_cents: 1}), 'offer_open');
  fails(await rpc(await member('Γ'), 'market_offer', {p_listing: id, p_amount_cents: 0}), 'invalid_offer');
  const third = await member('Δ');
  assert.equal((await home(third)).conversations.length, 0);
  fails(await talk(third, conv), 'unknown_conversation');
  const offer = must(await talk(seller, conv)).offers[0];
  assert.deepEqual([offer.amount_cents, offer.status, offer.mine], [4000, 'open', false]);
  fails(await rpc(third, 'market_answer', {p_offer: offer.id, p_action: 'accept'}), 'unknown_offer');
  fails(await rpc(buyer, 'market_answer', {p_offer: offer.id, p_action: 'accept'}), 'unknown_offer');
  fails(await rpc(seller, 'market_answer', {p_offer: offer.id, p_action: 'withdraw'}), 'unknown_offer');
  must(await rpc(buyer, 'market_answer', {p_offer: offer.id, p_action: 'withdraw'}));
  must(await rpc(buyer, 'market_offer', {p_listing: id, p_amount_cents: 4500}));
});

test('accepting one offer closes the listing and declines the rest; two answers at once give one result', async () => {
  const {seller, buyer, id, conv} = await deal();
  const other = await member('Γ');
  must(await rpc(other, 'market_offer', {p_listing: id, p_amount_cents: 4800}));
  const otherConv = (await home(other)).conversations[0].id;
  const [o1, o2] = [must(await talk(seller, conv)).offers[0], must(await talk(seller, otherConv)).offers[0]];
  const r = await Promise.all([o1, o2].map(o => rpc(seller, 'market_answer', {p_offer: o.id, p_action: 'accept'})));
  assert.equal(r.filter(x => x.ok).length, 1);
  assert.equal(sql(`select string_agg(status, ',' order by status) from market.offers where listing_id = '${id}'`), 'accepted,declined');
  assert.equal((await home(seller)).mine[0].status, 'sold');
  assert.equal((await home(buyer)).listings.length, 0);
  fails(await rpc(seller, 'market_save_listing', {p: ad({id})}), 'unknown_listing');
});

test('an offer older than seven days cannot be accepted and a new one is possible', async () => {
  const {seller, buyer, id, conv} = await deal();
  sql(`update market.offers set created_at = now() - interval '8 days' where listing_id = '${id}'`);
  const o = must(await talk(seller, conv)).offers[0];
  assert.equal(o.status, 'expired');
  fails(await rpc(seller, 'market_answer', {p_offer: o.id, p_action: 'accept'}), 'unknown_offer');
  must(await rpc(buyer, 'market_offer', {p_listing: id, p_amount_cents: 1}));
});

test('messages are private to the two sides and the administrator dashboard does not show them', async () => {
  const {seller, buyer, conv, id} = await deal();
  must(await send(buyer, conv, 'ΜΥΣΤΙΚΟ <b>x</b>'));
  must(await send(seller, conv, 'Απάντηση'));
  assert.deepEqual(must(await talk(seller, conv)).messages.map(m => [m.body, m.mine]), [['ΜΥΣΤΙΚΟ <b>x</b>', false], ['Απάντηση', true]]);
  const third = await member('Γ');
  fails(await send(third, conv), 'unknown_conversation');
  assert.ok(!JSON.stringify([await home(third), must(await rpc(await admin(), 'admin_market'))]).includes('ΜΥΣΤΙΚΟ'));
  for (const body of ['', '  ', 'x'.repeat(2001), null]) fails(await send(buyer, conv, body), 'invalid_message');
  fails(await rpc(seller, 'market_send', {p_listing: id, p_conversation: null, p_body: 'x'}), 'own_listing');
  must(await rpc(third, 'market_send', {p_listing: id, p_conversation: null, p_body: 'Ερώτηση'})); // a first question opens a conversation
  assert.equal((await home(seller)).conversations.length, 2);
});

test('a block stops messages and offers both ways and hides listings, until it is lifted', async () => {
  const {seller, buyer, conv, id} = await deal();
  must(await rpc(buyer, 'market_block', {p_listing: null, p_conversation: conv}));
  fails(await send(seller, conv), 'not_available');
  fails(await send(buyer, conv), 'not_available');
  assert.equal((await home(buyer)).listings.length, 0);
  const o = must(await talk(seller, conv)).offers[0];
  fails(await rpc(seller, 'market_answer', {p_offer: o.id, p_action: 'accept'}), 'not_available');
  assert.equal((await home(seller)).blocks.length, 0); // the other side is not told
  const b = (await home(buyer)).blocks[0];
  assert.equal(b.name, 'Πωλητής');
  fails(await rpc(seller, 'market_unblock', {p_id: b.id}), 'unknown_block');
  must(await rpc(buyer, 'market_unblock', {p_id: b.id}));
  must(await send(seller, conv));
  const third = await member('Γ');
  must(await rpc(third, 'market_block', {p_listing: id, p_conversation: null}));
  assert.equal((await home(third)).listings.length, 0);
});

test('reports reach the administrator with the reported side only, and can be closed', async () => {
  const {seller, buyer, conv, id} = await deal();
  must(await send(buyer, conv, 'ΔΙΚΟ ΜΟΥ')); must(await send(seller, conv, 'ΠΡΟΣΒΟΛΗ'));
  must(await rpc(buyer, 'market_report', {p_listing: null, p_conversation: conv, p_code: 'abuse', p_reason: 'Με έβρισε'}));
  must(await rpc(buyer, 'market_report', {p_listing: id, p_conversation: null, p_code: 'prohibited', p_reason: 'Αρχαίο'}));
  fails(await rpc(buyer, 'market_report', {p_listing: id, p_conversation: null, p_code: 'x', p_reason: 'y'}), 'invalid_report');
  fails(await rpc(await member('Γ'), 'market_report', {p_listing: null, p_conversation: conv, p_code: 'abuse', p_reason: 'y'}), 'unknown_conversation');
  const a = await admin(), reports = must(await rpc(a, 'admin_market')).reports;
  assert.equal(reports.length, 2);
  const abuse = reports.find(r => r.code === 'abuse');
  assert.deepEqual([abuse.about, abuse.evidence.map(e => e.body)], ['Πωλητής', ['ΠΡΟΣΒΟΛΗ']]);
  fails(await rpc(a, 'admin_market_close_report', {p_id: abuse.id, p_resolution: ''}), 'note_required');
  must(await rpc(a, 'admin_market_close_report', {p_id: abuse.id, p_resolution: 'Προειδοποίηση'}));
  assert.equal(must(await rpc(a, 'admin_market')).reports.length, 1);
});

test('identity, possession and authenticity are three separate marks', async () => {
  const [seller, buyer] = [await member('Α'), await member('Β')];
  const id = await published(seller, {certificate: 'Εταιρεία 123'});
  const mark = o => admin().then(a => rpc(a, 'admin_market_marks', {p_listing: id, p_identity: 'unverified', p_possession: 'unproven', ...o}));
  const seen = async () => { const l = (await home(buyer)).listings[0]; return [l.identity, l.possession, l.authentication]; };
  assert.deepEqual(await seen(), ['unverified', 'unproven', 'third_party_claimed']);
  must(await mark({p_identity: 'verified'}));
  assert.deepEqual(await seen(), ['verified', 'unproven', 'third_party_claimed']);
  must(await mark({p_possession: 'reviewed'}));
  assert.deepEqual(await seen(), ['unverified', 'reviewed', 'third_party_claimed']);
  fails(await mark({p_identity: 'x'}), 'invalid_marks');
  // A changed listing or a new name loses the marks that were given to the old one.
  must(await rpc(seller, 'market_save_listing', {p: ad({id})})); must(await decide(id));
  assert.deepEqual(await seen(), ['unverified', 'unproven', 'none']);
  must(await mark({p_identity: 'verified'}));
  must(await rpc(seller, 'market_join', {p_name: 'Νέο όνομα', p_trader: 'private', p_agree: true}));
  assert.equal((await seen())[0], 'unverified');
});

test('limits stop floods, also with simultaneous requests', async () => {
  const {seller, buyer, conv} = await deal();
  sql(`insert into market.events (user_id, action) select '${buyer.id}', 'message' from generate_series(1, 18)`);
  const r = await Promise.all(Array.from({length: 6}, () => send(buyer, conv)));
  assert.equal(r.filter(x => x.ok).length, 2);
  assert.ok(r.filter(x => !x.ok).every(x => x.data.message === 'rate_limited'));
  sql(`insert into market.events (user_id, action) select '${seller.id}', 'listing' from generate_series(1, 20)`);
  fails(await list(seller), 'rate_limited');
  must(await rpc(buyer, 'market_leave'));
  fails(await rpc(buyer, 'market_send', {p_listing: null, p_conversation: conv, p_body: 'x'}), 'join_first');
  assert.notEqual(sql(`select count(*) from market.events where user_id = '${buyer.id}'`), '0'); // leaving does not reset the limits
});

test('visitors, plain members, suspended accounts and weak sessions are refused', async () => {
  const {seller, buyer, id, conv} = await deal();
  for (const [fn, args] of [['market_home', {}], ['market_conversation', {p_conversation: conv}], ['admin_market', {}]]) assert.equal((await rpc(null, fn, args)).ok, false);
  for (const [fn, args] of [['admin_market', {}], ['admin_market_open', {p_open: true}], ['admin_market_decide', {p_listing: id, p_version: 1, p_action: 'approve', p_note: '', p_checked: true}],
    ['admin_market_marks', {p_listing: id, p_identity: 'verified', p_possession: 'reviewed'}], ['admin_market_close_report', {p_id: id, p_resolution: 'x'}]])
    fails(await rpc(seller, fn, args), 'admin_requires_role_and_mfa');
  for (const t of ['listings', 'offers', 'messages', 'conversations', 'sellers', 'blocks', 'reports', 'settings', 'events'])
    assert.equal((await rest(seller, t, {headers: {'Accept-Profile': 'market'}})).ok, false, t);
  sql(`update public.profiles set suspended = true where id = '${seller.id}'`);
  fails(await list(seller), 'account_suspended');
  assert.equal((await home(buyer)).listings.length, 0);
  fails(await send(buyer, conv), 'not_available');
  await withMfa(buyer);
  fails(await rpc(await signIn(buyer.email), 'market_home'), 'mfa_required');
});

test('export holds the own marketplace data; leaving or deleting the account erases it', async () => {
  const {seller, buyer, conv} = await deal();
  must(await send(buyer, conv, 'ΔΙΚΟ ΜΟΥ')); must(await send(seller, conv, 'ΤΟΥ ΑΛΛΟΥ'));
  const out = must(await rpc(buyer, 'export_my_data')).market;
  assert.deepEqual([out.profile.public_name, out.offers.length, out.messages_sent.length, out.listings.length], ['Αγοραστής', 1, 1, 0]);
  assert.ok(!JSON.stringify(out).includes('ΤΟΥ ΑΛΛΟΥ'));
  assert.equal(must(await rpc(await createUser('n'), 'export_my_data')).market.profile, null);
  must(await rpc(buyer, 'market_leave'));
  assert.equal(sql(`select (select count(*) from market.messages) + (select count(*) from market.offers) + (select count(*) from market.conversations)`), '0');
  must(await rpc(seller, 'delete_my_account', {p_confirm: 'DELETE'}));
  assert.equal(sql('select (select count(*) from market.sellers) + (select count(*) from market.listings)'), '0');
});
