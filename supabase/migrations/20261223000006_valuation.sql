-- Phase 4: comparable prices typed by the user and the estimate made from them.
-- Additive: no existing row changes. No external price source is read, copied or paid for.
-- The estimate is computed only here, so a device cannot send a finished result.

-- ---------- tables (schema valuation is not exposed by the API) ----------
create table valuation.currencies (
  code char(3) primary key,
  minor_units integer not null check (minor_units in (1, 100)) -- 100 cents in a euro, no subunit in a yen
);
insert into valuation.currencies values ('EUR',100),('USD',100),('GBP',100),('CHF',100),('CAD',100),('AUD',100),('SEK',100),
  ('NOK',100),('DKK',100),('PLN',100),('CZK',100),('HUF',100),('RON',100),('BGN',100),('TRY',100),('JPY',1);

create table valuation.user_comparables (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  item_id text not null,
  kind text not null check (kind in ('sold','asking')), -- shown and counted apart, never mixed
  source_type text not null check (source_type in ('auction','dealer','marketplace','private','other')),
  source_name text not null check (length(btrim(source_name)) between 1 and 120),
  source_url text check (length(source_url) <= 500 and source_url ~ '^https://[^\s/?#@:]+(:[0-9]{1,5})?([/?#]\S*)?$'),
  -- Why the user may keep this fact. Private notes only: nothing here is shown to other members.
  rights_basis text not null check (rights_basis in ('own_record','public_page','permission')),
  amount bigint not null check (amount between 1 and 10000000000), -- minor units of the currency
  currency char(3) not null references valuation.currencies(code),
  price_basis text not null check (price_basis in ('total','hammer')), -- hammer = before the buyer's premium
  premium_percent numeric(5,2) check (premium_percent between 0 and 100),
  fx_rate numeric(14,6) check (fx_rate between 0.0001 and 1000000), -- units of the currency for 1 euro
  fx_date date,
  observed_on date not null check (observed_on >= date '1900-01-01'), -- sale date, or the date the asking price was seen
  grade text check (length(grade) <= 60),
  grade_match text not null check (grade_match in ('same','better','worse','unknown')), -- judged by the user
  note text check (length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (user_id, item_id) references public.vault_items(user_id, id) on delete cascade,
  check ((fx_rate is null) = (fx_date is null)),
  check (currency <> 'EUR' or fx_rate is null),
  check (price_basis = 'hammer' or premium_percent is null)
);
create index user_comparables_item_idx on valuation.user_comparables (user_id, item_id);

-- Every saved valuation is a new row with the prices it was made from.
create table valuation.revisions (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  item_id text not null,
  estimate jsonb not null,
  evidence jsonb not null,
  created_at timestamptz not null default now(),
  foreign key (user_id, item_id) references public.vault_items(user_id, id) on delete cascade
);
create index revisions_item_idx on valuation.revisions (user_id, item_id, id desc);

-- Register of external sources. A shared price needs a source whose written permission was reviewed.
alter table valuation.sources
  add column rights_holder text not null default '',
  add column attribution text not null default '',
  add column allowed_use text not null default 'none' check (allowed_use in ('none','internal','display')),
  add column retention_days integer check (retention_days between 1 and 36500),
  add constraint sources_text check (length(btrim(name)) between 1 and 120 and length(btrim(licence)) between 1 and 500
    and length(rights_holder) <= 200 and length(attribution) <= 300),
  add constraint sources_url check (length(url) <= 500 and url ~ '^https://[^\s/?#@:]+(:[0-9]{1,5})?([/?#]\S*)?$'),
  add constraint sources_reviewed check (not usage_allowed or (reviewed_at is not null and allowed_use <> 'none' and length(btrim(rights_holder)) > 0));

create function valuation.source_must_be_licensed() returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from valuation.sources where id = new.source_id and usage_allowed) then
    raise exception 'source_not_licensed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger licensed_source_only before insert or update on valuation.comparables
  for each row execute function valuation.source_must_be_licensed();
create index comparables_source_id_idx on valuation.comparables (source_id);

alter table valuation.currencies enable row level security;
alter table valuation.user_comparables enable row level security;
alter table valuation.revisions enable row level security;

-- An item deleted on a device is emptied but its row stays for sync. Its prices go with its contents.
create function valuation.forget_deleted_item() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from valuation.user_comparables where user_id = new.user_id and item_id = new.id;
  delete from valuation.revisions where user_id = new.user_id and item_id = new.id;
  return null;
end $$;
create trigger forget_prices after update of deleted on public.vault_items
  for each row when (new.deleted and not old.deleted) execute function valuation.forget_deleted_item();

-- ---------- the estimate ----------
-- Rules (method cv-1): only completed sales, same condition, full price in euros, up to 5 years old, each sale once.
-- Fewer than 3 such sales: no estimate. 3 to 7: lowest to highest price. 8 or more: the middle half of the prices.
create function valuation.report(p_user uuid, p_item text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with today as (select (now() at time zone 'utc')::date as d),
  priced as (
    select c.*, case
        when c.price_basis = 'hammer' and c.premium_percent is null then null
        when c.currency <> 'EUR' and c.fx_rate is null then null
        else round(c.amount * (1 + coalesce(c.premium_percent, 0) / 100) * 100 / m.minor_units / coalesce(c.fx_rate, 1))::bigint
      end as eur_cents
    from valuation.user_comparables c join valuation.currencies m on m.code = c.currency
    where c.user_id = p_user and c.item_id = p_item
  ), judged as (
    select p.*, case
        when p.grade_match <> 'same' then 'other_grade'
        when p.price_basis = 'hammer' and p.premium_percent is null then 'fees_unknown'
        when p.currency <> 'EUR' and p.fx_rate is null then 'fx_missing'
        when abs(p.fx_date - p.observed_on) > 31 then 'fx_far'
        when p.observed_on < (select d - 1826 from today) then 'too_old'
        else 'used'
      end as reason
    from priced p
  ), marked as (
    select j.*, case when reason = 'used' and row_number() over (
        partition by reason, kind, observed_on, amount, currency, coalesce(source_url, lower(btrim(source_name))) order by created_at, id) > 1
      then 'duplicate' else reason end as status
    from judged j
  ), sold as (select * from marked where kind = 'sold' and status = 'used'),
  asked as (select * from marked where kind = 'asking' and status = 'used'),
  figures as (
    select count(*)::int as n, count(distinct lower(btrim(source_name)))::int as sources, max(observed_on) as newest, min(observed_on) as oldest,
      round(percentile_cont(0.5) within group (order by eur_cents))::bigint as median,
      (case when count(*) >= 8 then round(percentile_cont(0.25) within group (order by eur_cents)) else min(eur_cents) end)::bigint as low,
      (case when count(*) >= 8 then round(percentile_cont(0.75) within group (order by eur_cents)) else max(eur_cents) end)::bigint as high
    from sold
  ), rated as (
    select f.*, n >= 3 as enough, (high - low)::numeric / nullif(median, 0) as spread, (select d from today) - newest as age from figures f
  )
  select jsonb_build_object(
    'comparables', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' - 'item_id' - 'reason' order by x.observed_on desc, x.created_at desc, x.id) from marked x), '[]'::jsonb),
    'estimate', (select jsonb_build_object(
      'method', 'cv-1', 'state', case when enough then 'ok' else 'insufficient' end, 'needed', 3, 'sold_count', n, 'source_count', sources,
      'median_cents', case when enough then median end, 'low_cents', case when enough then low end, 'high_cents', case when enough then high end,
      'oldest_on', oldest, 'newest_on', newest,
      'confidence', case when not enough then null
        when n >= 8 and sources >= 3 and age <= 365 and spread <= 0.35 then 'high'
        when n >= 5 and sources >= 2 and age <= 730 and spread <= 0.6 then 'medium' else 'low' end,
      'warnings', case when enough then to_jsonb(array_remove(array[
        case when age > 365 then 'stale' end, case when sources = 1 then 'one_source' end, case when spread > 0.6 then 'wide_range' end], null)) else '[]'::jsonb end)
      from rated),
    'asking', (select jsonb_build_object('count', count(*)::int, 'low_cents', min(eur_cents), 'high_cents', max(eur_cents),
      'median_cents', round(percentile_cont(0.5) within group (order by eur_cents))::bigint) from asked))
$$;

-- ---------- user functions ----------
create function valuation.own_item(p_user uuid, p_item text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.vault_items where user_id = p_user and id = p_item and not deleted) then
    raise exception 'unknown_item' using errcode = '22023';
  end if;
end $$;

create function public.save_comparable(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user(); c record; result uuid;
begin
  if not public.has_consent(v, 'cloud_storage') then raise exception 'consent_required' using errcode = '42501'; end if;
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'invalid_comparable' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v::text, 0)); -- same lock as sync_vault
  perform valuation.own_item(v, p ->> 'item_id');
  begin
    select * into c from jsonb_to_record(p) as x(id uuid, item_id text, kind text, source_type text, source_name text, source_url text, rights_basis text,
      amount bigint, currency text, price_basis text, premium_percent numeric, fx_rate numeric, fx_date date, observed_on date, grade text, grade_match text, note text);
    if c.observed_on > (now() at time zone 'utc')::date + 1 or c.fx_date > (now() at time zone 'utc')::date + 1 -- a user east of UTC may already be in tomorrow
       or length(c.currency) <> 3 then
      raise exception 'invalid_comparable' using errcode = '22023';
    end if;
    if c.id is not null then
      update valuation.user_comparables set kind = c.kind, source_type = c.source_type, source_name = btrim(c.source_name), source_url = nullif(btrim(c.source_url), ''),
        rights_basis = c.rights_basis, amount = c.amount, currency = c.currency, price_basis = c.price_basis, premium_percent = c.premium_percent,
        fx_rate = c.fx_rate, fx_date = c.fx_date, observed_on = c.observed_on, grade = nullif(btrim(c.grade), ''), grade_match = c.grade_match,
        note = nullif(btrim(c.note), ''), updated_at = now()
      where id = c.id and user_id = v and item_id = c.item_id returning id into result;
    else
      insert into valuation.user_comparables (user_id, item_id, kind, source_type, source_name, source_url, rights_basis, amount, currency, price_basis,
        premium_percent, fx_rate, fx_date, observed_on, grade, grade_match, note)
      values (v, c.item_id, c.kind, c.source_type, btrim(c.source_name), nullif(btrim(c.source_url), ''), c.rights_basis, c.amount, c.currency, c.price_basis,
        c.premium_percent, c.fx_rate, c.fx_date, c.observed_on, nullif(btrim(c.grade), ''), c.grade_match, nullif(btrim(c.note), ''))
      returning id into result;
    end if;
  exception when data_exception or invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_datetime_format
      or invalid_parameter_value or check_violation or not_null_violation or foreign_key_violation then
    raise exception 'invalid_comparable' using errcode = '22023';
  end;
  if result is null then raise exception 'unknown_comparable' using errcode = '22023'; end if;
  if (select count(*) from valuation.user_comparables where user_id = v and item_id = c.item_id) > 60
     or (select count(*) from valuation.user_comparables where user_id = v) > 2000 then
    raise exception 'comparable_limit' using errcode = '54000';
  end if;
  return result;
end $$;

create function public.delete_comparable(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  delete from valuation.user_comparables where id = p_id and user_id = v;
  if not found then raise exception 'unknown_comparable' using errcode = '22023'; end if;
end $$;

create function public.item_valuation(p_item text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  perform valuation.own_item(v, p_item);
  return valuation.report(v, p_item) || jsonb_build_object('revisions', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'at', created_at,
    'estimate', estimate, 'evidence', evidence) order by id desc) from valuation.revisions where user_id = v and item_id = p_item), '[]'::jsonb));
end $$;

create function public.save_valuation(p_item text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user(); r jsonb; e jsonb; proof jsonb;
begin
  if not public.has_consent(v, 'cloud_storage') then raise exception 'consent_required' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v::text, 0));
  perform valuation.own_item(v, p_item);
  r := valuation.report(v, p_item); e := r -> 'estimate';
  if e ->> 'state' <> 'ok' then raise exception 'insufficient_evidence' using errcode = '22023'; end if;
  select jsonb_agg(c - 'created_at' - 'updated_at' - 'note' - 'status') into proof from jsonb_array_elements(r -> 'comparables') c
    where c ->> 'kind' = 'sold' and c ->> 'status' = 'used';
  if exists (select 1 from (select estimate, evidence from valuation.revisions where user_id = v and item_id = p_item order by id desc limit 1) last
             where last.estimate = e and last.evidence = proof) then return e; end if;
  insert into valuation.revisions (user_id, item_id, estimate, evidence) values (v, p_item, e, proof);
  if (select count(*) from valuation.revisions where user_id = v and item_id = p_item) > 30
     or (select count(*) from valuation.revisions where user_id = v) > 1000 then
    raise exception 'valuation_limit' using errcode = '54000';
  end if;
  return e;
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
    'ai_saved_answers', coalesce((select jsonb_agg(jsonb_build_object('action', c.action, 'result', c.result, 'until', c.expires_at)) from ai.cache c where c.user_id = v), '[]'::jsonb),
    'comparables', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.item_id, x.created_at) from valuation.user_comparables x where x.user_id = v), '[]'::jsonb),
    'valuations', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.id) from valuation.revisions x where x.user_id = v), '[]'::jsonb));
end $$;

-- ---------- source registry (administrator) ----------
create function public.admin_sources() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(to_jsonb(s) order by s.name, s.id) from valuation.sources s), '[]'::jsonb);
end $$;

create function public.admin_save_source(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin(); s record; result uuid; ok boolean;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'invalid_source' using errcode = '22023'; end if;
  begin
    select * into s from jsonb_to_record(p) as x(id uuid, name text, url text, licence text, rights_holder text, attribution text, allowed_use text, retention_days integer, usage_allowed boolean);
    ok := coalesce(s.usage_allowed, false);
    if s.id is null then
      insert into valuation.sources (name, url, licence, rights_holder, attribution, allowed_use, retention_days, usage_allowed, reviewed_at)
      values (btrim(s.name), btrim(s.url), btrim(s.licence), coalesce(btrim(s.rights_holder), ''), coalesce(btrim(s.attribution), ''), s.allowed_use, s.retention_days, ok, case when ok then now() end)
      returning id into result;
    else
      update valuation.sources set name = btrim(s.name), url = btrim(s.url), licence = btrim(s.licence), rights_holder = coalesce(btrim(s.rights_holder), ''),
        attribution = coalesce(btrim(s.attribution), ''), allowed_use = s.allowed_use, retention_days = s.retention_days, usage_allowed = ok, reviewed_at = case when ok then now() end
      where id = s.id returning id into result;
    end if;
  exception when data_exception or invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value or check_violation or not_null_violation then
    raise exception 'invalid_source' using errcode = '22023';
  end;
  if result is null then raise exception 'invalid_source' using errcode = '22023'; end if;
  insert into audit.log (actor_id, action, target_id, detail) values (a, 'save_source', result, jsonb_build_object('usage_allowed', ok));
  return result;
end $$;

-- ---------- who may call what ----------
revoke all on all tables in schema valuation from public, anon, authenticated;
revoke execute on all functions in schema valuation from public, anon, authenticated;
revoke execute on function public.save_comparable(jsonb), public.delete_comparable(uuid), public.item_valuation(text), public.save_valuation(text),
  public.admin_sources(), public.admin_save_source(jsonb), public.export_my_data() from public, anon, authenticated;
grant execute on function public.save_comparable(jsonb), public.delete_comparable(uuid), public.item_valuation(text), public.save_valuation(text),
  public.admin_sources(), public.admin_save_source(jsonb), public.export_my_data() to authenticated;
