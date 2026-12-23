-- Phase 3: Profit Protection Engine. Additive: no existing row or column is removed.
-- Money is integer micro-EUR (1 EUR = 1,000,000). Days and months are UTC.
-- Only simulated providers can spend. ai.budgets keeps the external budget at zero by constraint.

-- ---------- configuration ----------
create table ai.settings (
  id int primary key default 1 check (id = 1),
  kill_switch boolean not null default true,
  global_daily_cap_micro bigint not null default 1000000 check (global_daily_cap_micro >= 0),
  global_monthly_cap_micro bigint not null default 20000000 check (global_monthly_cap_micro >= 0),
  user_daily_cap_micro bigint not null default 500000 check (user_daily_cap_micro >= 0),
  user_monthly_cap_micro bigint not null default 8000000 check (user_monthly_cap_micro >= 0),
  trial_total_cap_micro bigint not null default 30000 check (trial_total_cap_micro between 0 and 30000),
  trial_pool_monthly_micro bigint not null default 1500000 check (trial_pool_monthly_micro >= 0),
  trial_starts_per_day int not null default 20 check (trial_starts_per_day >= 0),
  currency_buffer_bp int not null default 1000 check (currency_buffer_bp between 0 and 10000),
  overhead_bp int not null default 2400 check (overhead_bp between 0 and 10000), -- tax on provider invoices
  reservation_ttl_seconds int not null default 120 check (reservation_ttl_seconds between 30 and 3600)
);
insert into ai.settings default values;

create table ai.entitlements (
  key text primary key,
  daily_cap_micro bigint not null check (daily_cap_micro >= 0),
  monthly_cap_micro bigint not null check (monthly_cap_micro >= 0),
  max_tier int not null check (max_tier between 1 and 2)
);
insert into ai.entitlements values
  ('discovery', 30000, 30000, 1), ('granted', 50000, 200000, 1), ('starter', 100000, 600000, 1),
  ('collector', 200000, 1400000, 1), ('intelligence', 400000, 3200000, 2), ('dealer', 900000, 7200000, 2);

create table ai.providers (
  id text primary key, external boolean not null, enabled boolean not null default false
);
insert into ai.providers values ('sim', false, true), ('anthropic', true, false);

create table ai.models (
  id text primary key,
  provider_id text not null references ai.providers(id),
  tier int not null check (tier between 1 and 2),
  input_micro_per_mtok bigint not null check (input_micro_per_mtok >= 0),
  output_micro_per_mtok bigint not null check (output_micro_per_mtok >= 0),
  image_micro bigint not null default 0 check (image_micro >= 0),
  max_input_tokens int not null check (max_input_tokens > 0),
  max_output_tokens int not null check (max_output_tokens > 0),
  validated boolean not null default false,
  enabled boolean not null default false
);
-- Simulated prices copy the public USD list prices of 23/12/2026, counted 1 USD = 1 EUR.
insert into ai.models values
  ('sim-economy', 'sim', 1, 100000, 500000, 200, 4000, 800, true, true),
  ('sim-advanced', 'sim', 2, 2000000, 10000000, 4000, 4000, 800, true, true),
  ('claude-haiku-5-5', 'anthropic', 1, 100000, 500000, 200, 4000, 800, false, false),
  ('claude-sonnet-5-6', 'anthropic', 2, 2000000, 10000000, 4000, 4000, 800, false, false);

create table ai.actions (
  id text primary key,
  kind text not null check (kind in ('ai', 'deterministic')),
  credits int not null check (credits >= 0),
  min_tier int not null default 1,
  max_images int not null default 0,
  max_attempts int not null default 2 check (max_attempts between 1 and 3),
  timeout_ms int not null default 15000 check (timeout_ms between 10 and 60000),
  enabled boolean not null default true
);
insert into ai.actions (id, kind, credits, max_images) values
  ('identify', 'ai', 1, 1), ('image_analysis', 'ai', 1, 2), ('valuation', 'ai', 1, 0),
  ('grading', 'ai', 1, 2), ('counterfeit_risk', 'ai', 1, 2),
  ('collection_analytics', 'deterministic', 0, 0), ('market_comparison', 'deterministic', 0, 0), ('bullion_value', 'deterministic', 0, 0);

-- ---------- requests (the Phase 2 table, extended) ----------
alter table ai.reservations
  alter column tariff_id drop not null,
  add column action text,
  add column model_id text,
  add column provider_id text,
  add column input_hash text,
  add column entitlement text,
  add column credits int not null default 0,
  add column day date,
  add column latency_ms int,
  add column error_code text,
  add column expires_at timestamptz,
  add column finished_at timestamptz;
create index on ai.reservations (user_id) where status = 'reserved';

-- The company's spend record. Rows are never changed or removed; account deletion only drops the person.
create table ai.spend_ledger (
  id bigint generated always as identity primary key,
  reservation_id uuid,
  user_id uuid references auth.users(id) on delete set null,
  entry text not null check (entry in ('reserve', 'settle', 'release', 'reconcile')),
  amount_micro bigint not null,
  day date not null,
  is_trial boolean not null default false,
  provider_id text not null,
  at timestamptz not null default now()
);
create index on ai.spend_ledger (day);
create index on ai.spend_ledger (user_id, day);
create function ai.ledger_is_immutable() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.user_id is null and to_jsonb(new) - 'user_id' = to_jsonb(old) - 'user_id' then return new; end if;
  raise exception 'ledger_is_append_only';
end $$;
create trigger spend_ledger_rows before update or delete on ai.spend_ledger for each row execute function ai.ledger_is_immutable();
create trigger spend_ledger_all before truncate on ai.spend_ledger for each statement execute function ai.ledger_is_immutable();

create table ai.cache (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null, input_hash text not null, result jsonb not null,
  expires_at timestamptz not null default now() + interval '30 days',
  primary key (user_id, action, input_hash)
);
-- Shared answers from data we are licensed to use. Empty until a source is approved.
create table ai.catalog (
  action text not null, input_hash text not null, result jsonb not null,
  source text not null check (length(source) > 0), license text not null check (length(license) > 0),
  primary key (action, input_hash)
);
create table ai.trial_claims (email_hash text primary key, claimed_at timestamptz not null default now());
create table ai.signup_attempts (ip_hash text not null, at timestamptz not null default now());
create table ai.reconciliations (
  id bigint generated always as identity primary key,
  provider_id text not null references ai.providers(id), month date not null,
  invoice_micro bigint not null check (invoice_micro >= 0), difference_micro bigint not null,
  note text not null default '', at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['settings','entitlements','providers','models','actions','spend_ledger','cache','catalog','trial_claims','signup_attempts','reconciliations'] loop
    execute format('alter table ai.%I enable row level security', t);
    execute format('revoke all on ai.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ---------- internal functions ----------
create function ai.today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'utc')::date $$;

create function ai.committed(p_from date, p_user uuid default null, p_trial boolean default null) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount_micro), 0)::bigint from ai.spend_ledger
  where day >= p_from and (p_user is null or user_id = p_user) and (p_trial is null or is_trial = p_trial)
$$;

-- Cost of p_calls calls with this usage, with currency buffer and tax, rounded up.
create function ai.cost(p_model text, p_input int, p_output int, p_images int, p_calls int default 1) returns bigint
language sql stable security definer set search_path = '' as $$
  select ceil((p_input::numeric * m.input_micro_per_mtok / 1e6 + p_output::numeric * m.output_micro_per_mtok / 1e6 + p_images * m.image_micro)
    * p_calls * (1 + s.currency_buffer_bp / 1e4) * (1 + s.overhead_bp / 1e4))::bigint
  from ai.models m, ai.settings s where m.id = p_model
$$;

create function ai.grant_monthly(p_user uuid) returns void language sql security definer set search_path = '' as $$
  insert into public.credit_ledger (user_id, delta, reason, idempotency_key, expires_at)
  select s.user_id, p.monthly_credits, 'plan_month', 'plan:' || to_char(ai.today(), 'YYYY-MM'),
         (date_trunc('month', ai.today()::timestamp) + interval '1 month') at time zone 'utc'
  from public.subscriptions s join public.plans p on p.id = s.plan_id
  where s.user_id = p_user and p.monthly_credits > 0
  on conflict (user_id, idempotency_key) do nothing
$$;

-- Takes credits from the lot that expires first, so an expired lot never leaves a negative balance.
create function ai.spend_credits(p_user uuid, p_amount int, p_reservation uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare lot record; need int := p_amount; take int; n int := 0;
begin
  for lot in select expires_at, sum(delta)::int as free from public.credit_ledger
             where user_id = p_user and (expires_at is null or expires_at > now())
             group by expires_at having sum(delta) > 0 order by expires_at nulls last loop
    exit when need = 0;
    take := least(need, lot.free); need := need - take; n := n + 1;
    insert into public.credit_ledger (user_id, delta, reason, idempotency_key, expires_at)
    values (p_user, -take, 'ai:' || p_action, 'ai:' || p_reservation || ':' || n, lot.expires_at);
  end loop;
  if need > 0 then raise exception 'insufficient_credits'; end if;
end $$;

create function ai.refund_credits(p_user uuid, p_reservation uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.credit_ledger (user_id, delta, reason, idempotency_key, expires_at)
  select user_id, -delta, 'ai_refund', 'refund:' || idempotency_key, expires_at from public.credit_ledger
  where user_id = p_user and idempotency_key like 'ai:' || p_reservation || ':%'
  on conflict (user_id, idempotency_key) do nothing
$$;

-- Abandoned requests: assume the provider billed (keep the money), give the credits back.
create function ai.expire_stale() returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in update ai.reservations set status = 'unknown', error_code = 'expired', finished_at = now(),
      settled_micro_eur = reserved_micro_eur where status = 'reserved' and expires_at <= now() returning id, user_id loop
    perform ai.refund_credits(r.user_id, r.id);
  end loop;
end $$;

create function ai.email_hash(p_email text) returns text language sql immutable set search_path = '' as $$
  -- "+tag" addresses and Gmail dots count as the same person.
  select encode(sha256(convert_to(
    case when d in ('gmail.com', 'googlemail.com') then replace(l, '.', '') || '@gmail.com' else l || '@' || d end, 'UTF8')), 'hex')
  from (select split_part(split_part(lower(p_email), '@', 1), '+', 1) as l, split_part(lower(p_email), '@', 2) as d) x
$$;
insert into ai.trial_claims (email_hash, claimed_at)
select ai.email_hash(u.email), d.started_at from public.discovery_passes d join auth.users u on u.id = d.user_id
on conflict do nothing;

revoke execute on all functions in schema ai from public, anon, authenticated;

-- ---------- Discovery Pass with abuse limits (same result as before) ----------
create or replace function public.start_discovery_pass() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user(); ends timestamptz := now() + interval '7 days'; s ai.settings; mail text;
begin
  perform pg_advisory_xact_lock(hashtextextended('cv-ai-budget', 0));
  select * into s from ai.settings;
  select email into mail from auth.users where id = v and email_confirmed_at is not null;
  if mail is null then raise exception 'email_not_confirmed' using errcode = '42501'; end if;
  if exists (select 1 from public.discovery_passes where user_id = v)
     or exists (select 1 from ai.trial_claims where email_hash = ai.email_hash(mail)) then
    raise exception 'pass_already_used' using errcode = '23505';
  end if;
  if (select count(*) from ai.trial_claims where claimed_at >= ai.today()::timestamp at time zone 'utc') >= s.trial_starts_per_day then
    raise exception 'trial_rate_limited' using errcode = '54000';
  end if;
  -- Every pass of this month may cost its full limit.
  if ((select count(*) from ai.trial_claims where claimed_at >= date_trunc('month', ai.today()::timestamp) at time zone 'utc') + 1)
     * s.trial_total_cap_micro > s.trial_pool_monthly_micro then
    raise exception 'trial_budget_unavailable' using errcode = '54000';
  end if;
  insert into ai.trial_claims (email_hash) values (ai.email_hash(mail));
  insert into public.discovery_passes (user_id, expires_at) values (v, ends);
  insert into public.credit_ledger (user_id, delta, reason, idempotency_key, expires_at)
  values (v, 3, 'discovery_pass', 'discovery_pass', ends);
  return jsonb_build_object('credits', 3, 'expires_at', ends);
end $$;

-- ---------- what the signed-in user may see ----------
create function public.ai_access() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user();
begin
  perform ai.grant_monthly(v);
  return jsonb_build_object('user_id', v, 'credits', public.credit_balance(v),
    'plan', (select plan_id from public.subscriptions where user_id = v),
    'pass', (select jsonb_build_object('started_at', started_at, 'expires_at', expires_at) from public.discovery_passes where user_id = v));
end $$;

create or replace function public.export_my_data() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  return jsonb_build_object(
    'exported_at', now(),
    'account', (select jsonb_build_object('id', id, 'email', email, 'created_at', created_at) from auth.users where id = v),
    'profile', (select to_jsonb(p) from public.profiles p where id = v),
    'consents', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by id) from public.consents x where user_id = v), '[]'::jsonb),
    'vault_items', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by id) from public.vault_items x where user_id = v and not deleted), '[]'::jsonb),
    'subscription', (select to_jsonb(s) - 'user_id' from public.subscriptions s where user_id = v),
    'credit_ledger', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by id) from public.credit_ledger x where user_id = v), '[]'::jsonb),
    'discovery_pass', (select to_jsonb(d) - 'user_id' from public.discovery_passes d where user_id = v),
    'ai_requests', coalesce((select jsonb_agg(jsonb_build_object('at', r.created_at, 'action', r.action, 'status', r.status, 'credits', r.credits) order by r.created_at)
                             from ai.reservations r where r.user_id = v), '[]'::jsonb),
    'ai_saved_answers', coalesce((select jsonb_agg(jsonb_build_object('action', c.action, 'result', c.result, 'until', c.expires_at)) from ai.cache c where c.user_id = v), '[]'::jsonb));
end $$;

-- ---------- money functions: server only (service_role) ----------
create function public.ai_lookup(p_user uuid, p_action text, p_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('source', 'catalog', 'result', result) from ai.catalog where action = p_action and input_hash = p_hash),
    (select jsonb_build_object('source', 'cache', 'result', result) from ai.cache
     where user_id = p_user and action = p_action and input_hash = p_hash and expires_at > now()))
$$;

create function public.ai_reserve(p_user uuid, p_action text, p_key text, p_hash text, p_advanced boolean, p_images int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s ai.settings; a ai.actions; m ai.models; e ai.entitlements; r ai.reservations;
  plan text; kind text; ext boolean; est bigint; price int; rid uuid;
  today date := ai.today(); month date := date_trunc('month', ai.today()::timestamp)::date;
begin
  -- One lock for all reservations: two requests can never both pass the same limit.
  perform pg_advisory_xact_lock(hashtextextended('cv-ai-budget', 0));
  if not exists (select 1 from public.profiles where id = p_user and not suspended) then return jsonb_build_object('ok', false, 'reason', 'account_unavailable'); end if;
  if p_key is null or p_hash is null or length(p_key) not between 1 and 100 then return jsonb_build_object('ok', false, 'reason', 'invalid_request'); end if;
  select * into r from ai.reservations where user_id = p_user and idempotency_key = p_key;
  if found then
    if r.input_hash is distinct from p_hash then return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict'); end if;
    return jsonb_build_object('ok', true, 'replay', true, 'id', r.id, 'status', r.status);
  end if;
  select * into s from ai.settings;
  if s.kill_switch is not false then return jsonb_build_object('ok', false, 'reason', 'kill_switch'); end if;
  select * into a from ai.actions x where x.id = p_action and x.enabled and x.kind = 'ai';
  if not found or coalesce(p_images, -1) not between 0 and a.max_images then return jsonb_build_object('ok', false, 'reason', 'invalid_request'); end if;
  perform ai.expire_stale();
  if exists (select 1 from ai.reservations where user_id = p_user and status = 'reserved') then
    return jsonb_build_object('ok', false, 'reason', 'request_in_flight');
  end if;

  perform ai.grant_monthly(p_user);
  select plan_id into plan from public.subscriptions where user_id = p_user;
  kind := case when plan is not null then plan
    when exists (select 1 from public.discovery_passes where user_id = p_user and expires_at > now()) then 'discovery'
    when public.credit_balance(p_user) > 0 then 'granted' end;
  if kind is null then
    return jsonb_build_object('ok', false, 'reason', case when exists (select 1 from public.discovery_passes where user_id = p_user) then 'trial_expired' else 'no_entitlement' end);
  end if;
  select * into e from ai.entitlements where key = kind;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_entitlement'); end if;
  if coalesce(p_advanced, false) and e.max_tier < 2 then return jsonb_build_object('ok', false, 'reason', 'advanced_not_permitted'); end if;

  -- The cheapest validated model that is strong enough.
  select x.* into m from ai.models x join ai.providers pr on pr.id = x.provider_id
   where x.enabled and x.validated and pr.enabled
     and x.tier >= greatest(a.min_tier, case when p_advanced then 2 else 1 end) and x.tier <= e.max_tier
   order by ai.cost(x.id, x.max_input_tokens, x.max_output_tokens, p_images), x.id limit 1;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_model'); end if;
  price := a.credits * case when m.tier = 2 then 3 else 1 end;
  if public.credit_balance(p_user) < price then return jsonb_build_object('ok', false, 'reason', 'insufficient_credits'); end if;

  est := ai.cost(m.id, m.max_input_tokens, m.max_output_tokens, p_images, a.max_attempts);
  if est is null then return jsonb_build_object('ok', false, 'reason', 'cost_unknown'); end if;
  select external into ext from ai.providers where id = m.provider_id;
  -- A real provider also needs a real budget. That budget is zero by constraint in this phase.
  if ext and not exists (select 1 from ai.budgets where scope_key = 'global' and period_key = 'all'
      and not kill_switch and cap_micro_eur - reserved_micro_eur - settled_micro_eur >= est) then
    return jsonb_build_object('ok', false, 'reason', 'external_budget_zero');
  end if;
  if ai.committed(today) + est > s.global_daily_cap_micro then return jsonb_build_object('ok', false, 'reason', 'global_daily_limit'); end if;
  if ai.committed(month) + est > s.global_monthly_cap_micro then return jsonb_build_object('ok', false, 'reason', 'global_monthly_limit'); end if;
  if ai.committed(today, p_user) + est > least(s.user_daily_cap_micro, e.daily_cap_micro) then return jsonb_build_object('ok', false, 'reason', 'user_daily_limit'); end if;
  if ai.committed(month, p_user) + est > least(s.user_monthly_cap_micro, e.monthly_cap_micro) then return jsonb_build_object('ok', false, 'reason', 'user_monthly_limit'); end if;
  if kind = 'discovery' then
    if ai.committed('epoch', p_user, true) + est > s.trial_total_cap_micro then return jsonb_build_object('ok', false, 'reason', 'trial_limit'); end if;
    if ai.committed(month, null, true) + est > s.trial_pool_monthly_micro then return jsonb_build_object('ok', false, 'reason', 'trial_budget_unavailable'); end if;
  end if;

  insert into ai.reservations (user_id, idempotency_key, reserved_micro_eur, status, action, model_id, provider_id, input_hash, entitlement, credits, day, expires_at)
  values (p_user, p_key, est, 'reserved', a.id, m.id, m.provider_id, p_hash, kind, price, today, now() + make_interval(secs => s.reservation_ttl_seconds))
  returning id into rid;
  insert into ai.spend_ledger (reservation_id, user_id, entry, amount_micro, day, is_trial, provider_id)
  values (rid, p_user, 'reserve', est, today, kind = 'discovery', m.provider_id);
  perform ai.spend_credits(p_user, price, rid, a.id);
  return jsonb_build_object('ok', true, 'replay', false, 'id', rid, 'model', m.id, 'provider', m.provider_id, 'credits', price,
    'reserved_micro', est, 'timeout_ms', a.timeout_ms, 'max_attempts', a.max_attempts,
    'max_input_tokens', m.max_input_tokens, 'max_output_tokens', m.max_output_tokens);
end $$;

-- p_outcome: ok (answer received), failed_unbilled (the provider did not charge), unknown (it may have charged).
-- p_billed_retries: earlier attempts that may have been charged.
create function public.ai_settle(p_id uuid, p_outcome text, p_input_tokens int, p_output_tokens int, p_images int,
  p_billed_retries int, p_latency_ms int, p_result jsonb, p_error text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r ai.reservations; m ai.models; actual bigint; state text;
begin
  perform pg_advisory_xact_lock(hashtextextended('cv-ai-budget', 0));
  select * into r from ai.reservations where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown_reservation'); end if;
  if r.status <> 'reserved' then return jsonb_build_object('ok', true, 'status', r.status); end if;
  select * into m from ai.models where id = r.model_id;
  if p_outcome = 'ok' and p_input_tokens >= 0 and p_output_tokens >= 0 and p_images >= 0 and p_billed_retries >= 0 then
    state := 'settled';
    actual := ai.cost(m.id, p_input_tokens, p_output_tokens, p_images)
            + p_billed_retries * ai.cost(m.id, m.max_input_tokens, m.max_output_tokens, p_images);
  elsif p_outcome = 'failed_unbilled' then state := 'released'; actual := 0;
  else state := 'unknown'; actual := r.reserved_micro_eur; -- missing or bad usage counts as the worst case
  end if;
  update ai.reservations set status = state, settled_micro_eur = actual, latency_ms = p_latency_ms,
    error_code = left(p_error, 100), finished_at = now() where id = r.id;
  if actual <> r.reserved_micro_eur then
    insert into ai.spend_ledger (reservation_id, user_id, entry, amount_micro, day, is_trial, provider_id)
    values (r.id, r.user_id, case when state = 'released' then 'release' else 'settle' end, actual - r.reserved_micro_eur,
            r.day, r.entitlement = 'discovery', r.provider_id);
  end if;
  if state <> 'settled' then perform ai.refund_credits(r.user_id, r.id);
  elsif p_result is not null then
    insert into ai.cache (user_id, action, input_hash, result) values (r.user_id, r.action, r.input_hash, p_result)
    on conflict (user_id, action, input_hash) do update set result = excluded.result, expires_at = now() + interval '30 days';
  end if;
  if actual > r.reserved_micro_eur then
    -- The estimate was wrong, so no further spending until a person looks.
    update ai.settings set kill_switch = true where id = 1;
    insert into audit.log (action, detail) values ('ai_cost_overrun', jsonb_build_object('reservation', r.id, 'reserved', r.reserved_micro_eur, 'actual', actual));
  end if;
  return jsonb_build_object('ok', true, 'status', state, 'actual_micro', actual, 'credits', case when state = 'settled' then r.credits else 0 end);
end $$;

-- ---------- registration rate limit (enable as the "Before User Created" hook before opening sign-up) ----------
create function public.before_user_created(event jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare h text := encode(sha256(convert_to(coalesce(event -> 'metadata' ->> 'ip_address', 'none'), 'UTF8')), 'hex');
begin
  perform pg_advisory_xact_lock(hashtextextended('cv-signup', 0));
  delete from ai.signup_attempts where at < now() - interval '1 day';
  if (select count(*) from ai.signup_attempts where ip_hash = h and at > now() - interval '1 hour') >= 3
     or (select count(*) from ai.signup_attempts) >= 100 then
    return jsonb_build_object('error', jsonb_build_object('http_code', 429, 'message', 'over_request_rate_limit'));
  end if;
  insert into ai.signup_attempts (ip_hash) values (h);
  return '{}'::jsonb;
end $$;

-- ---------- administrator ----------
create function public.admin_ai_configure(p_settings jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin(); s ai.settings;
begin
  if p_settings is null or exists (select 1 from jsonb_object_keys(p_settings) k where k not in (
      'kill_switch','global_daily_cap_micro','global_monthly_cap_micro','user_daily_cap_micro','user_monthly_cap_micro',
      'trial_total_cap_micro','trial_pool_monthly_micro','trial_starts_per_day','currency_buffer_bp','overhead_bp'))
     or exists (select 1 from jsonb_each(p_settings) v where jsonb_typeof(v.value) = 'null') then
    raise exception 'invalid_setting' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cv-ai-budget', 0));
  select * into s from jsonb_populate_record((select x from ai.settings x), p_settings);
  update ai.settings set (kill_switch, global_daily_cap_micro, global_monthly_cap_micro, user_daily_cap_micro, user_monthly_cap_micro,
    trial_total_cap_micro, trial_pool_monthly_micro, trial_starts_per_day, currency_buffer_bp, overhead_bp)
  = (s.kill_switch, s.global_daily_cap_micro, s.global_monthly_cap_micro, s.user_daily_cap_micro, s.user_monthly_cap_micro,
    s.trial_total_cap_micro, s.trial_pool_monthly_micro, s.trial_starts_per_day, s.currency_buffer_bp, s.overhead_bp) where id = 1;
  insert into audit.log (actor_id, action, detail) values (a, 'ai_configure', p_settings);
end $$;

create function public.admin_ai_entitlement(p_key text, p_daily_micro bigint, p_monthly_micro bigint, p_max_tier int) returns void
language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin();
begin
  update ai.entitlements set daily_cap_micro = p_daily_micro, monthly_cap_micro = p_monthly_micro, max_tier = p_max_tier where key = p_key;
  if not found then raise exception 'invalid_setting' using errcode = '22023'; end if;
  insert into audit.log (actor_id, action, detail) values (a, 'ai_entitlement', jsonb_build_object('key', p_key, 'daily', p_daily_micro, 'monthly', p_monthly_micro, 'tier', p_max_tier));
end $$;

-- Prices and credits. Plans stay not purchasable (table constraint).
create function public.admin_ai_plan(p_id text, p_monthly_cents int, p_annual_cents int, p_monthly_credits int) returns void
language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin();
begin
  if p_monthly_cents is null or p_annual_cents is null or p_monthly_credits is null or p_monthly_cents not between 1 and 100000
     or p_annual_cents not between 1 and 1000000 or p_monthly_credits not between 0 and 10000 then
    raise exception 'invalid_setting' using errcode = '22023';
  end if;
  update public.plans set monthly_cents = p_monthly_cents, annual_cents = p_annual_cents, monthly_credits = p_monthly_credits where id = p_id;
  if not found then raise exception 'invalid_setting' using errcode = '22023'; end if;
  insert into audit.log (actor_id, action, detail) values (a, 'ai_plan', jsonb_build_object('plan', p_id, 'monthly', p_monthly_cents, 'annual', p_annual_cents, 'credits', p_monthly_credits));
end $$;

-- The provider's invoice is the truth: the difference goes into the ledger.
create function public.admin_ai_reconcile(p_provider text, p_month date, p_invoice_micro bigint, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin(); diff bigint; month date := date_trunc('month', p_month::timestamp)::date;
begin
  perform pg_advisory_xact_lock(hashtextextended('cv-ai-budget', 0));
  if p_invoice_micro is null or p_invoice_micro < 0 or month > ai.today() or not exists (select 1 from ai.providers where id = p_provider) then
    raise exception 'invalid_setting' using errcode = '22023';
  end if;
  select p_invoice_micro - coalesce(sum(amount_micro), 0) into diff from ai.spend_ledger
  where provider_id = p_provider and day >= month and day < month + interval '1 month';
  insert into ai.spend_ledger (entry, amount_micro, day, provider_id)
  values ('reconcile', diff, least(ai.today(), (month + interval '1 month' - interval '1 day')::date), p_provider);
  insert into ai.reconciliations (provider_id, month, invoice_micro, difference_micro, note) values (p_provider, month, p_invoice_micro, diff, left(coalesce(p_note, ''), 200));
  insert into audit.log (actor_id, action, detail) values (a, 'ai_reconcile', jsonb_build_object('provider', p_provider, 'month', month, 'difference', diff));
  return diff;
end $$;

create function public.admin_ai_dashboard() returns jsonb language plpgsql security definer set search_path = '' as $$
declare today date := ai.today(); month date := date_trunc('month', ai.today()::timestamp)::date; since timestamptz;
begin
  perform public.require_admin();
  perform pg_advisory_xact_lock(hashtextextended('cv-ai-budget', 0));
  perform ai.expire_stale();
  since := month::timestamp at time zone 'utc';
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from ai.settings s),
    'users', jsonb_build_object('total', (select count(*) from auth.users),
      'active_30d', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days')),
    'subscriptions', coalesce((select jsonb_object_agg(plan_id, n) from (select plan_id, count(*) n from public.subscriptions group by plan_id) x), '{}'::jsonb),
    'plans', (select jsonb_agg(to_jsonb(p) order by monthly_cents) from public.plans p),
    'entitlements', (select jsonb_agg(to_jsonb(e) order by monthly_cap_micro) from ai.entitlements e),
    'credits', jsonb_build_object(
      'used_month', (select coalesce(-sum(delta), 0) from public.credit_ledger where created_at >= since and (reason like 'ai:%' or reason = 'ai_refund')),
      'granted_month', (select coalesce(sum(delta), 0) from public.credit_ledger where created_at >= since and delta > 0 and reason <> 'ai_refund')),
    'spend', jsonb_build_object('today_micro', ai.committed(today), 'month_micro', ai.committed(month),
      'trial_month_micro', ai.committed(month, null, true),
      'external_month_micro', (select coalesce(sum(l.amount_micro), 0) from ai.spend_ledger l join ai.providers p on p.id = l.provider_id where p.external and l.day >= month),
      'open_micro', (select coalesce(sum(reserved_micro_eur), 0) from ai.reservations where status = 'reserved'),
      'unknown_requests', (select count(*) from ai.reservations where status = 'unknown' and created_at >= since)),
    'limits', (select jsonb_build_object('daily_left_micro', greatest(s.global_daily_cap_micro - ai.committed(today), 0),
      'monthly_left_micro', greatest(s.global_monthly_cap_micro - ai.committed(month), 0),
      'trial_pool_left_micro', greatest(s.trial_pool_monthly_micro - ai.committed(month, null, true), 0),
      'external_budget_micro', (select coalesce(sum(cap_micro_eur), 0) from ai.budgets)) from ai.settings s),
    'per_user', coalesce((select jsonb_agg(x) from (select u.email, sum(l.amount_micro) as cost_micro from ai.spend_ledger l
      join auth.users u on u.id = l.user_id where l.day >= month group by u.email order by 2 desc limit 20) x), '[]'::jsonb),
    'trials', jsonb_build_object('started', (select count(*) from public.discovery_passes),
      'active', (select count(*) from public.discovery_passes where expires_at > now()),
      'converted', (select count(*) from public.discovery_passes d where exists (select 1 from public.subscriptions s where s.user_id = d.user_id))),
    'providers', (select jsonb_agg(jsonb_build_object('id', p.id, 'external', p.external, 'enabled', p.enabled,
        'requests', coalesce(x.requests, 0), 'settled', coalesce(x.settled, 0), 'unknown', coalesce(x.unknown, 0), 'released', coalesce(x.released, 0),
        'avg_latency_ms', x.latency, 'estimated_micro', coalesce(x.estimated, 0), 'actual_micro', coalesce(x.actual, 0)) order by p.id)
      from ai.providers p left join (select provider_id, count(*) requests, count(*) filter (where status = 'settled') settled,
        count(*) filter (where status = 'unknown') unknown, count(*) filter (where status = 'released') released,
        round(avg(latency_ms)) latency, sum(reserved_micro_eur) estimated, sum(settled_micro_eur) actual
        from ai.reservations where created_at >= since group by provider_id) x on x.provider_id = p.id),
    'reconciliations', coalesce((select jsonb_agg(to_jsonb(x)) from (select * from ai.reconciliations order by id desc limit 12) x), '[]'::jsonb));
end $$;

-- ---------- who may call what ----------
revoke execute on function public.start_discovery_pass(), public.ai_access(), public.export_my_data(),
  public.ai_lookup(uuid,text,text), public.ai_reserve(uuid,text,text,text,boolean,int),
  public.ai_settle(uuid,text,int,int,int,int,int,jsonb,text), public.before_user_created(jsonb),
  public.admin_ai_configure(jsonb), public.admin_ai_entitlement(text,bigint,bigint,int), public.admin_ai_plan(text,int,int,int),
  public.admin_ai_reconcile(text,date,bigint,text), public.admin_ai_dashboard() from public, anon, authenticated;
grant execute on function public.start_discovery_pass(), public.ai_access(), public.export_my_data(),
  public.admin_ai_configure(jsonb), public.admin_ai_entitlement(text,bigint,bigint,int), public.admin_ai_plan(text,int,int,int),
  public.admin_ai_reconcile(text,date,bigint,text), public.admin_ai_dashboard() to authenticated;
grant execute on function public.ai_lookup(uuid,text,text), public.ai_reserve(uuid,text,text,text,boolean,int),
  public.ai_settle(uuid,text,int,int,int,int,int,jsonb,text) to service_role;
grant execute on function public.before_user_created(jsonb) to supabase_auth_admin;
