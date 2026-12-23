// Supabase Edge Function around router.mjs. The server key stays here; the browser never sees it.
import {handle} from './router.mjs';
import {simulated} from './adapters.mjs';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Bearer tokens only, no cookies, so any origin may call.
const CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST'};

async function rpc(key: string, token: string, fn: string, args: unknown) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {method: 'POST', headers: {apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'}, body: JSON.stringify(args)});
  const text = await r.text();
  return {ok: r.ok, data: text ? JSON.parse(text) : null};
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, {headers: CORS});
  const headers = {...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store'};
  let body = null;
  if (Number(req.headers.get('content-length') ?? 0) <= 200_000) {
    try { const text = await req.text(); if (text.length <= 200_000) body = JSON.parse(text); } catch { /* invalid: the router refuses it */ }
  }
  const out = await handle({method: req.method, authorization: req.headers.get('authorization'), body}, {
    userRpc: (token: string, fn: string, args: unknown) => rpc(ANON, token, fn, args),
    serviceRpc: (fn: string, args: unknown) => rpc(SERVICE, SERVICE, fn, args),
    adapters: {sim: simulated},
  });
  return new Response(JSON.stringify(out.body), {status: out.status, headers});
});
