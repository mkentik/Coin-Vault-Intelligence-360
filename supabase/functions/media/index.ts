// Supabase Edge Function around router.mjs. The server key stays here; the browser never sees it.
import {handle} from './router.mjs';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Bearer tokens only, no cookies, so any origin may call.
const CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Max-Age': '3600'};
const SAFE = {...CORS, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox"};

async function rpc(key: string, token: string, fn: string, args: unknown) {
  try {
    const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {method: 'POST', headers: {apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'}, body: JSON.stringify(args)});
    const text = await r.text();
    return {ok: r.ok, data: text ? JSON.parse(text) : null};
  } catch { return {ok: false, data: null}; }
}
// The storage adapter. Another provider needs only these three functions.
const auth = {apikey: SERVICE, Authorization: `Bearer ${SERVICE}`}, BUCKET = `${URL_}/storage/v1/object/media`;
const quiet = async (work: () => Promise<unknown>) => { try { return await work(); } catch { return false; } };
const store = {
  put: (name: string, bytes: Uint8Array, mime: string) => quiet(async () => { const r = await fetch(`${BUCKET}/${name}`, {method: 'POST', headers: {...auth, 'Content-Type': mime, 'x-upsert': 'false'}, body: bytes}); await r.body?.cancel(); return r.ok; }),
  get: (name: string) => quiet(async () => { const r = await fetch(`${BUCKET}/${name}`, {headers: auth}); if (r.ok) return r.body; await r.body?.cancel(); return null; }),
  remove: (names: string[]) => quiet(async () => { const r = await fetch(BUCKET, {method: 'DELETE', headers: {...auth, 'Content-Type': 'application/json'}, body: JSON.stringify({prefixes: names})}); await r.body?.cancel(); return r.ok; }),
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, {headers: CORS});
  let out;
  try {
    out = await handle(req, {store, userRpc: (token: string, fn: string, args: unknown) => rpc(ANON, token, fn, args), serviceRpc: (fn: string, args: unknown) => rpc(SERVICE, SERVICE, fn, args)});
  } catch { out = {status: 503, body: {message: 'engine_unavailable'}}; }
  if (out.stream) return new Response(out.stream, {headers: {...SAFE, 'Content-Type': out.mime, 'Content-Length': String(out.bytes)}});
  return new Response(JSON.stringify(out.body), {status: out.status, headers: {...SAFE, 'Content-Type': 'application/json'}});
});
