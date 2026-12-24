// Personal links: look at one, accept an invitation, or start a new password. Fails closed at every step.
const no = (status, message) => ({status, body: {message}});
const BODY = 4000, TOKEN = /^[0-9a-f]{64}$/, VERSION = /^[\w.-]{1,40}$/;
const bytes = text => new TextEncoder().encode(text).length;

async function read(req) {
  if (Number(req.headers.get('content-length') ?? 0) > BODY || !req.body) return null;
  const parts = []; let n = 0;
  for await (const p of req.body) { n += p.length; if (n > BODY) return null; parts.push(p); }
  try { return JSON.parse(await new Blob(parts).text()); } catch { return null; }
}

// deps: {rpc(fn, args) -> {ok, data}, createUser(email, password, terms) -> {id} | {code}, recoveryHash(email) -> {id, hash} | null}
export async function handle(req, {rpc, createUser, recoveryHash}) {
  if (req.method !== 'POST') return no(405, 'invalid_request');
  const b = await read(req);
  if (!b || typeof b !== 'object') return no(400, 'invalid_request');
  if (typeof b.token !== 'string' || !TOKEN.test(b.token)) return no(404, 'link_invalid');

  if (b.action === 'look') {
    const r = await rpc('access_look', {p_token: b.token});
    return !r.ok ? no(503, 'service_unavailable') : r.data ? {status: 200, body: r.data} : no(404, 'link_invalid');
  }
  if (b.action !== 'accept' && b.action !== 'reset') return no(400, 'invalid_request');
  const invite = b.action === 'accept';
  if (invite) {
    if (b.adult !== true || typeof b.terms !== 'string' || !VERSION.test(b.terms)) return no(400, 'terms_required');
    // 72 bytes is the most that the password hash reads.
    if (typeof b.password !== 'string' || b.password.length < 12) return no(400, 'weak_password');
    if (bytes(b.password) > 72) return no(400, 'long_password');
  }
  const held = await rpc('access_claim', {p_token: b.token, p_kind: invite ? 'invite' : 'reset'});
  if (!held.ok) return no(503, 'service_unavailable');
  if (!held.data) return no(404, 'link_invalid');
  const {id, email} = held.data;
  const done = user => rpc('access_finish', {p_id: id, p_user: user});
  const back = async (status, message) => { await rpc('access_release', {p_id: id}); return no(status, message); };
  if (invite) {
    const made = await createUser(email, b.password, b.terms);
    if (made?.id) { await done(made.id); return {status: 200, body: {email}}; }
    // Also the answer when an earlier attempt created the account but its reply was lost.
    if (made?.code === 'email_exists' || made?.code === 'user_already_exists') { await done(null); return no(409, 'already_member'); }
    return made?.code === 'weak_password' ? back(400, 'weak_password') : back(503, 'service_unavailable');
  }
  const r = await recoveryHash(email);
  if (!r?.hash) return back(503, 'service_unavailable');
  // Fail closed: without this the link would work a second time.
  if (!(await done(r.id)).ok) return no(503, 'service_unavailable');
  return {status: 200, body: {hash: r.hash}};
}
