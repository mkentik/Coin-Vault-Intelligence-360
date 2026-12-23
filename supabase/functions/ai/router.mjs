// The only path to a model. Order: calculation, licensed catalog, the user's cache, cheapest permitted model.
// deps: userRpc(token, fn, args) acts as the user, serviceRpc(fn, args) as the server, adapters[providerId].
import {metalValue, comparables} from './valuation.mjs';

const AI = ['identify', 'image_analysis', 'valuation', 'grading', 'counterfeit_risk'];
const FREE = {collection_analytics: ['items'], market_comparison: ['prices'], bullion_value: ['weight_g', 'purity', 'spot', 'premium']};
// Budget refusals show a labelled example instead. The others are the caller's to fix.
const DEMO = ['kill_switch', 'external_budget_zero', 'no_model', 'cost_unknown', 'global_daily_limit', 'global_monthly_limit',
  'user_daily_limit', 'user_monthly_limit', 'trial_limit', 'trial_budget_unavailable'];
const STATUS = {insufficient_credits: 402, request_in_flight: 409, idempotency_conflict: 409};

class Refused extends Error { constructor(status, code) { super(code); this.status = status; } }
const need = (ok, code = 'invalid_request') => { if (!ok) throw new Refused(400, code); };
const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const only = (object, keys) => plain(object) && Object.keys(object).every(k => keys.includes(k));
const amount = v => Number.isFinite(v) && v >= 0 && v <= 1e9;

async function sha256(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function calculate(action, input) {
  if (action === 'bullion_value') {
    const {weight_g, purity, spot, premium = 0} = input;
    need([weight_g, purity, spot, premium].every(amount) && purity <= 1000);
    return {value_eur: metalValue({weight_g, purity, spot, premium})};
  }
  if (action === 'market_comparison') {
    need(typeof input.prices === 'string' && input.prices.length <= 4000);
    try { const median = comparables(input.prices); need(median !== null); return {median_eur: median, basis: 'entered_by_user'}; }
    catch { throw new Refused(400, 'invalid_request'); }
  }
  need(Array.isArray(input.items) && input.items.length <= 1000);
  const total = {count: 0, cost_cents: 0, value_cents: 0, by_category: {}};
  for (const i of input.items) {
    need(plain(i) && typeof i.category === 'string' && i.category.length <= 60 && amount(i.cost_cents) && amount(i.value_cents));
    total.count++; total.cost_cents += i.cost_cents; total.value_cents += i.value_cents;
    total.by_category[i.category] = (total.by_category[i.category] ?? 0) + i.value_cents;
  }
  return total;
}

function parse(body) {
  need(only(body, ['action', 'key', 'input', 'advanced']) && typeof body.action === 'string' && plain(body.input));
  need(typeof body.key === 'string' && /^[A-Za-z0-9_-]{8,100}$/.test(body.key));
  const {action, key, input, advanced = false} = body;
  need(typeof advanced === 'boolean');
  if (Object.hasOwn(FREE, action)) { need(only(input, FREE[action])); return {action, key, input, free: true}; }
  need(AI.includes(action) && only(input, ['text', 'images']));
  const {text = '', images = 0} = input;
  need(typeof text === 'string' && text.length <= 2000 && Number.isInteger(images) && images >= 0 && images <= 2 && (text.trim() !== '' || images > 0));
  return {action, key, input: {text: text.trim(), images}, advanced};
}

// One model call with the reserved number of attempts and a hard time limit.
async function call(adapter, hold, action, input) {
  let billedRetries = 0, last;
  for (let attempt = 0; attempt < hold.max_attempts; attempt++) {
    const controller = new AbortController();
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(Object.assign(new Error('timeout'), {timeout: true})); }, hold.timeout_ms); });
    try {
      const answer = await Promise.race([adapter({model: {id: hold.model, max_input_tokens: hold.max_input_tokens, max_output_tokens: hold.max_output_tokens}, action, input, signal: controller.signal}), late]);
      return {answer, billedRetries};
    } catch (e) {
      last = controller.signal.aborted ? {timeout: true} : e;
      if (last.billed !== false) billedRetries++;
    } finally { clearTimeout(timer); }
  }
  throw Object.assign(new Error('provider_failed'), {timeout: !!last.timeout, billedRetries});
}

export async function handle({method, authorization, body}, {userRpc, serviceRpc, adapters}) {
  const reply = (status, data) => ({status, body: data});
  const server = async (fn, args) => {
    const r = await serviceRpc(fn, args);
    if (!r.ok) throw new Refused(503, 'engine_unavailable'); // fail closed
    return r.data;
  };
  try {
    if (method !== 'POST') return reply(405, {error: 'method_not_allowed'});
    const token = /^Bearer (\S+)$/.exec(authorization ?? '')?.[1];
    if (!token) return reply(401, {error: 'not_signed_in'});
    const access = await userRpc(token, 'ai_access', {});
    if (!access.ok) {
      const code = access.data?.message;
      return ['mfa_required', 'account_suspended'].includes(code) ? reply(403, {error: code}) : reply(401, {error: 'not_signed_in'});
    }
    const user = access.data.user_id;
    const q = parse(body);
    if (q.free) return reply(200, {source: 'calculation', credits: 0, result: calculate(q.action, q.input)});

    const hash = await sha256(JSON.stringify([q.action, q.input.text, q.input.images, q.advanced]));
    const known = await server('ai_lookup', {p_user: user, p_action: q.action, p_hash: hash});
    if (known) return reply(200, {source: known.source, simulated: !!known.result.simulated, credits: 0, result: known.result});

    const hold = await server('ai_reserve', {p_user: user, p_action: q.action, p_key: q.key, p_hash: hash, p_advanced: q.advanced, p_images: q.input.images});
    if (!hold.ok) {
      if (DEMO.includes(hold.reason)) return reply(200, {demo: true, source: 'demo', reason: hold.reason, credits: 0,
        result: {simulated: true, text: {el: 'ΔΟΚΙΜΑΣΤΙΚΟ ΠΑΡΑΔΕΙΓΜΑ. Δεν χρεώθηκε τίποτα.', en: 'DEMO EXAMPLE. Nothing was charged.'}}});
      return reply(STATUS[hold.reason] ?? (hold.reason === 'invalid_request' ? 400 : 403), {error: hold.reason});
    }
    if (hold.replay) return reply(409, {error: hold.status === 'reserved' ? 'request_in_flight' : 'previous_attempt_failed'});

    const settle = (outcome, {usage = {}, retries = 0, result = null, error = null} = {}, started) => server('ai_settle', {
      p_id: hold.id, p_outcome: outcome, p_input_tokens: usage.input_tokens ?? null, p_output_tokens: usage.output_tokens ?? null,
      p_images: usage.images ?? null, p_billed_retries: retries, p_latency_ms: Date.now() - started, p_result: result, p_error: error});
    const started = Date.now();
    const adapter = adapters[hold.provider];
    if (!adapter) { await settle('failed_unbilled', {error: 'no_adapter'}, started); return reply(502, {error: 'provider_error'}); }
    let done;
    try { done = await call(adapter, hold, q.action, q.input); }
    catch (e) {
      await settle(e.billedRetries ? 'unknown' : 'failed_unbilled', {error: e.timeout ? 'timeout' : 'provider_error'}, started);
      return reply(e.timeout ? 504 : 502, {error: e.timeout ? 'provider_timeout' : 'provider_error'});
    }
    const settled = await settle('ok', {usage: done.answer.usage, retries: done.billedRetries, result: done.answer.result}, started);
    return reply(200, {source: 'model', simulated: !!done.answer.result.simulated, model: hold.model, credits: settled.credits, result: done.answer.result});
  } catch (e) {
    if (e instanceof Refused) return reply(e.status, {error: e.message});
    return reply(500, {error: 'internal_error'});
  }
}
