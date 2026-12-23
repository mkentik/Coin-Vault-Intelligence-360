// Photographs: checks the bytes, asks the database for space, stores, and confirms. Fails closed at every step.
import {clean} from './image.mjs';
const MAX = {thumb: 30000, hd: 900000, high: 6000000}, EDGE = {thumb: 400, hd: 2400, high: 5000}, BODY = 7200000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ROLES = ['front', 'reverse', 'edge', 'certificate', 'detail', 'profile'];
const no = (status, message) => ({status, body: {message}});
const STATUS = {not_signed_in: 401, mfa_required: 401, unknown_photo: 404};
const refused = data => /^PGRST30/.test(data?.code ?? '') ? no(401, 'not_signed_in') : no(STATUS[data?.message] ?? (/^[a-z_]+$/.test(data?.message ?? '') ? 409 : 503), /^[a-z_]+$/.test(data?.message ?? '') ? data.message : 'engine_unavailable');
const hex = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join('');

// Reads at most `max` bytes, whatever the sender claims.
async function limited(req, max) {
  if (Number(req.headers.get('content-length') ?? 0) > max || !req.body) return null;
  const parts = []; let n = 0;
  for await (const p of req.body) { n += p.length; if (n > max) return null; parts.push(p); }
  return new Blob(parts);
}

export async function sweep({serviceRpc, store}) {
  const list = await serviceRpc('media_trash', {});
  if (!list.ok || !list.data?.length) return;
  if (await store.remove(list.data)) await serviceRpc('media_erased', {p_objects: list.data});
}

async function upload(req, token, deps) {
  const who = await deps.userRpc(token, 'media_begin', {});
  if (!who.ok) return refused(who.data);
  const user = who.data, fail = async (status, reason, object = null) => { await deps.serviceRpc('media_fail', {p_user: user, p_object: object}); return no(status, reason); };
  const body = await limited(req, BODY);
  if (!body) return fail(413, 'photo_too_large');
  let form, meta;
  try { form = await new Response(body, {headers: {'Content-Type': req.headers.get('content-type') ?? ''}}).formData(); meta = JSON.parse(form.get('meta')); } catch { return fail(400, 'invalid_photo'); }
  if (!UUID.test(meta?.id) || !ROLES.includes(meta.role) || typeof meta.module !== 'string' || typeof meta.ref !== 'string' || meta.ref.length > 100) return fail(400, 'invalid_photo');
  const files = [];
  try {
    for (const kind of ['thumb', 'hd', 'high']) {
      const part = form.get(kind); if (part === null) continue;
      if (typeof part === 'string' || part.size > MAX[kind]) return fail(413, 'photo_too_large');
      const f = clean(new Uint8Array(await part.arrayBuffer()));
      if (Math.max(f.width, f.height) > EDGE[kind]) return fail(400, 'invalid_photo');
      files.push({kind, ...f, sha256: await hex(f.bytes)});
    }
  } catch { return fail(400, 'invalid_photo'); }
  const held = await deps.serviceRpc('media_reserve', {p_user: user, p: {id: meta.id, module: meta.module, ref: meta.ref, role: meta.role,
    files: files.map(f => ({kind: f.kind, mime: f.mime, bytes: f.bytes.length, sha256: f.sha256, width: f.width, height: f.height}))}});
  if (!held.ok || !held.data) return no(503, 'engine_unavailable');
  if (!held.data.ok) return no(409, held.data.reason);
  if (held.data.state === 'reserved') { // only the copies that the cloud does not have yet
    const names = held.data.files, object = Object.values(names)[0];
    const saved = await Promise.all(files.filter(f => names[f.kind]).map(f => deps.store.put(names[f.kind], f.bytes, f.mime)));
    if (saved.includes(false)) return fail(503, 'upload_failed', object);
    const done = await deps.serviceRpc('media_finalize', {p_user: user, p_id: held.data.id, p_object: object});
    if (!done.ok || !done.data) return no(503, 'engine_unavailable'); // the reservation expires by itself
    if (!done.data.ok) return no(409, done.data.reason);
  }
  await sweep(deps);
  return {status: 200, body: {id: held.data.id}};
}

// req: a Request. deps: {userRpc, serviceRpc, store}. Returns {status, body} or {status, stream, mime, bytes}.
export async function handle(req, deps) {
  const token = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1], url = new URL(req.url);
  if (!token) return no(401, 'not_signed_in');
  if (req.method === 'GET') {
    const id = url.searchParams.get('id'), kind = url.searchParams.get('kind');
    if (!UUID.test(id) || !Object.hasOwn(MAX, kind)) return no(404, 'unknown_photo');
    const open = await deps.userRpc(token, 'media_open', {p_id: id, p_kind: kind});
    if (!open.ok) return refused(open.data);
    const stream = await deps.store.get(open.data.object);
    return stream ? {status: 200, stream, mime: open.data.mime, bytes: open.data.bytes} : no(503, 'photo_missing');
  }
  if (req.method !== 'POST') return no(405, 'invalid_photo');
  if (url.searchParams.get('op') === 'sweep') { // after deletions: erases the objects at the provider
    const who = await deps.userRpc(token, 'media_ping', {});
    if (!who.ok || who.data !== true) return refused(who.data);
    await sweep(deps); return {status: 200, body: {}};
  }
  return upload(req, token, deps);
}
