// Supabase Edge Function around router.mjs. The server key stays here. Passwords and links are never logged.
import {handle} from './router.mjs';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// No cookies: the personal link is the only proof, so any origin may call.
const CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '3600'};

async function post(path: string, body: unknown) {
  try {
    const r = await fetch(URL_ + path, {method: 'POST', headers: {apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const text = await r.text();
    return {ok: r.ok, data: text ? JSON.parse(text) : null};
  } catch { return {ok: false, data: null}; }
}
const deps = {
  rpc: (fn: string, args: unknown) => post(`/rest/v1/rpc/${fn}`, args),
  createUser: async (email: string, password: string, terms: string) => {
    const r = await post('/auth/v1/admin/users', {email, password, email_confirm: true, user_metadata: {terms_version: terms}});
    return r.ok ? {id: r.data?.id} : {code: r.data?.error_code};
  },
  recoveryHash: async (email: string) => {
    const r = await post('/auth/v1/admin/generate_link', {type: 'recovery', email});
    return r.ok ? {id: r.data?.id, hash: r.data?.hashed_token} : null;
  },
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, {headers: CORS});
  let out;
  try { out = await handle(req, deps); } catch { out = {status: 503, body: {message: 'service_unavailable'}}; }
  return new Response(JSON.stringify(out.body), {status: out.status, headers: {...CORS, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Type': 'application/json'}});
});
