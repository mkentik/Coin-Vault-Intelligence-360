-- Community Free Edition: one free entitlement for every account. Nothing is sold, assigned or tried for a limited time.
-- Kept unchanged as history: plans, subscriptions, discovery passes, credit and spend ledgers, package orders, trial claims, photographs.
-- Kept unchanged as protection: roles, second factor, row security, kill switches, global limits, the external budget of zero, R2 off.

-- ---------- capacity ----------
-- 1 MB = 1,000,000 bytes. The space is shared: a small part is reserved for every account and the rest goes to whoever comes first,
-- up to 25 MB each. 600 MB hold the 100 reserved parts of 5 MB and 100 MB more. They cannot hold 100 times 25 MB, and the pages say so.
insert into media.entitlements values ('community', 25000000);
alter table media.settings
  add column community_pool_bytes bigint not null default 600000000 check (community_pool_bytes between 0 and 900000000),
  add column community_reserved_bytes bigint not null default 5000000 check (community_reserved_bytes between 0 and 25000000),
  add column community_accounts int not null default 100 check (community_accounts between 0 and 1000);
update media.settings set packages_open = false where id = 1;
alter table media.settings add constraint nothing_for_sale check (not packages_open);

-- Old plans, passes and packages no longer change the allowance.
create or replace function media.quota(p_user uuid) returns table (key text, included bigint, extra bigint) language sql stable security definer set search_path = '' as $$
  select e.key, e.bytes, 0::bigint from media.entitlements e where e.key = 'community'
$$;
-- What the accounts occupy or have reserved. p_except leaves one account out.
create function media.committed(p_except uuid default null) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(greatest(coalesce(u.bytes, 0), s.community_reserved_bytes)), 0)::bigint
  from media.settings s cross join public.profiles p
    left join (select a.user_id, sum(f.bytes) as bytes from media.files f join media.assets a on a.id = f.asset_id group by a.user_id) u on u.user_id = p.id
  where p.id is distinct from p_except
$$;
-- How much one account can add now: what is left of its reserved part, plus the free shared space, up to its own limit and the platform cap.
create function media.room(p_user uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select greatest(0, least(q.included - m.used, s.global_cap_bytes - media.occupied(),
    greatest(s.community_reserved_bytes - m.used, 0) + greatest(s.community_pool_bytes - media.committed(p_user) - greatest(m.used, s.community_reserved_bytes), 0)))::bigint
  from media.settings s, media.quota(p_user) q, (select media.used(p_user) as used) m
$$;
-- Is there a place, with its reserved part, for one more account?
create function media.has_place() returns boolean language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.profiles) < s.community_accounts and media.committed() + s.community_reserved_bytes <= s.community_pool_bytes from media.settings s
$$;

create function public.community_space() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  return (select jsonb_build_object('limit', q.included, 'reserved', s.community_reserved_bytes, 'available', media.room(v)) from media.settings s, media.quota(v) q);
end $$;
-- Numbers only. The provider's own dashboard shows function calls and total traffic; the database cannot see them.
create function public.admin_community() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s media.settings; n bigint; c bigint := media.committed();
begin
  perform public.require_admin();
  select * into s from media.settings; select count(*) into n from public.profiles;
  return jsonb_build_object('accounts', n, 'account_limit', s.community_accounts, 'pool', s.community_pool_bytes, 'reserved_each', s.community_reserved_bytes, 'committed', c,
    'places', greatest(0, least(s.community_accounts - n, case when s.community_reserved_bytes = 0 then s.community_accounts - n else floor((s.community_pool_bytes - c)::numeric / s.community_reserved_bytes)::bigint end)),
    'over_limit', (select count(*) from public.profiles p cross join lateral media.quota(p.id) q where media.used(p.id) > q.included),
    'database_bytes', pg_database_size(current_database()));
end $$;

-- As in migration 10, with the shared space in place of the trial pool.
create or replace function public.media_reserve(p_user uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s media.settings; a media.assets; q record; m media.modules; fresh bigint; twin uuid; main jsonb;
  v_id uuid := (p->>'id')::uuid; v_module text := p->>'module'; v_ref text := coalesce(p->>'ref', ''); v_role text := p->>'role';
begin
  perform media.lock();
  perform media.tidy();
  select * into s from media.settings;
  if not s.uploads_open then return jsonb_build_object('ok', false, 'reason', 'uploads_closed'); end if;
  select * into a from media.assets where id = v_id;
  if a.id is not null then
    if a.user_id <> p_user or a.status = 'deleted' then return jsonb_build_object('ok', false, 'reason', 'photo_deleted'); end if;
    if a.status = 'stored' then return jsonb_build_object('ok', true, 'state', 'stored', 'id', a.id); end if;
    delete from media.assets where id = a.id; -- a new try replaces the unfinished one
  end if;
  select * into m from media.modules where id = v_module and enabled;
  select f into main from jsonb_array_elements(p->'files') f where f->>'kind' = 'hd';
  if m.id is null or main is null or not exists (select 1 from jsonb_array_elements(p->'files') f where f->>'kind' = 'thumb')
     or exists (select 1 from jsonb_array_elements(p->'files') f where (f->>'bytes')::bigint > case f->>'kind' when 'thumb' then 60000 when 'hd' then 900000 when 'high' then 6000000 else 0 end)
     or (v_module = 'vault' and not exists (select 1 from public.vault_items where user_id = p_user and id = v_ref and not deleted))
     or (v_module = 'market' and not exists (select 1 from market.listings where id::text = v_ref and seller_id = p_user and status in ('draft', 'review', 'published', 'withdrawn')))
     or (v_module = 'profile' and (v_ref <> '' or v_role <> 'profile')) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_photo');
  end if;
  -- The same photograph on the same item is kept once. Only the member's own photographs are compared.
  select id into twin from media.assets where user_id = p_user and module = v_module and ref = v_ref and status = 'stored' and sha256 = main->>'sha256';
  if twin is not null then return jsonb_build_object('ok', true, 'state', 'stored', 'id', twin); end if;
  if v_module <> 'profile' and (select count(*) from media.assets where user_id = p_user and module = v_module and ref = v_ref and status <> 'deleted') >= m.max_per_ref then
    return jsonb_build_object('ok', false, 'reason', 'photo_limit');
  end if;
  select sum((f->>'bytes')::bigint) into fresh from jsonb_array_elements(p->'files') f;
  select * into q from media.quota(p_user);
  if q.included + q.extra = 0 then return jsonb_build_object('ok', false, 'reason', 'no_storage'); end if;
  if media.used(p_user) + fresh > q.included + q.extra then return jsonb_build_object('ok', false, 'reason', 'storage_full'); end if;
  if coalesce((select up_bytes from media.usage where user_id = p_user and day = media.today()), 0) + fresh > s.user_day_upload_bytes
     or (select coalesce(sum(up_bytes), 0) from media.usage where user_id = p_user and day >= date_trunc('month', media.today())) + fresh > s.user_month_upload_bytes then
    return jsonb_build_object('ok', false, 'reason', 'upload_limit');
  end if;
  if fresh > media.room(p_user) then return jsonb_build_object('ok', false, 'reason', 'platform_limit'); end if;
  if media.occupied() + fresh > s.global_cap_bytes
     or coalesce((select up_bytes from media.totals where day = media.today()), 0) + fresh > s.global_day_upload_bytes
     or (select coalesce(sum(up_bytes), 0) from media.totals where day >= date_trunc('month', media.today())) + fresh > s.global_month_upload_bytes
     or coalesce(media.projected_micro(media.occupied() + fresh), 1) > s.spend_cap_micro then
    return jsonb_build_object('ok', false, 'reason', 'platform_limit');
  end if;
  insert into media.assets (id, user_id, module, ref, role, status, sha256, width, height, reserved_until)
    values (v_id, p_user, v_module, v_ref, v_role, 'reserved', main->>'sha256', (main->>'width')::int, (main->>'height')::int, now() + make_interval(mins => s.reservation_minutes));
  insert into media.files (asset_id, kind, mime, bytes) select v_id, f->>'kind', f->>'mime', (f->>'bytes')::bigint from jsonb_array_elements(p->'files') f;
  perform media.count(p_user, 1, fresh, 0, 0, 0, 0);
  return jsonb_build_object('ok', true, 'state', 'reserved', 'id', v_id, 'files', (select jsonb_object_agg(kind, id) from media.files where asset_id = v_id));
end $$;

-- ---------- AI tools ----------
-- About 11 simulated requests a day for each account. The global limits, the kill switch and the zero external budget still apply.
insert into ai.entitlements values ('community', 30000, 200000, 1);
-- As in migration 5, with the one entitlement: no plan, no trial, no credits.
create or replace function public.ai_reserve(p_user uuid, p_action text, p_key text, p_hash text, p_advanced boolean, p_images int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s ai.settings; a ai.actions; m ai.models; e ai.entitlements; r ai.reservations;
  kind text := 'community'; ext boolean; est bigint; price int; rid uuid;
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

  select * into e from ai.entitlements where key = kind;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_entitlement'); end if;
  if coalesce(p_advanced, false) and e.max_tier < 2 then return jsonb_build_object('ok', false, 'reason', 'advanced_not_permitted'); end if;

  -- The cheapest validated model that is strong enough.
  select x.* into m from ai.models x join ai.providers pr on pr.id = x.provider_id
   where x.enabled and x.validated and pr.enabled
     and x.tier >= greatest(a.min_tier, case when p_advanced then 2 else 1 end) and x.tier <= e.max_tier
   order by ai.cost(x.id, x.max_input_tokens, x.max_output_tokens, p_images), x.id limit 1;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_model'); end if;
  price := 0; -- nothing is sold: the limits below protect the budget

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

  insert into ai.reservations (user_id, idempotency_key, reserved_micro_eur, status, action, model_id, provider_id, input_hash, entitlement, credits, day, expires_at)
  values (p_user, p_key, est, 'reserved', a.id, m.id, m.provider_id, p_hash, kind, price, today, now() + make_interval(secs => s.reservation_ttl_seconds))
  returning id into rid;
  insert into ai.spend_ledger (reservation_id, user_id, entry, amount_micro, day, is_trial, provider_id)
  values (rid, p_user, 'reserve', est, today, false, m.provider_id);
  return jsonb_build_object('ok', true, 'replay', false, 'id', rid, 'model', m.id, 'provider', m.provider_id, 'credits', price,
    'reserved_micro', est, 'timeout_ms', a.timeout_ms, 'max_attempts', a.max_attempts,
    'max_input_tokens', m.max_input_tokens, 'max_output_tokens', m.max_output_tokens);
end $$;

create or replace function public.ai_access() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user();
begin
  return jsonb_build_object('user_id', v, 'credits', public.credit_balance(v),
    'plan', 'community',
    'pass', null);
end $$;

-- ---------- new accounts ----------
-- Registration stays closed. When this hook is enabled it also keeps the pilot within its places.
create or replace function public.before_user_created(event jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare h text := encode(sha256(convert_to(coalesce(event -> 'metadata' ->> 'ip_address', 'none'), 'UTF8')), 'hex');
begin
  perform pg_advisory_xact_lock(hashtextextended('cv-signup', 0));
  delete from ai.signup_attempts where at < now() - interval '1 day';
  if (select count(*) from ai.signup_attempts where ip_hash = h and at > now() - interval '1 hour') >= 3
     or (select count(*) from ai.signup_attempts) >= 100 then
    return jsonb_build_object('error', jsonb_build_object('http_code', 429, 'message', 'over_request_rate_limit'));
  end if;
  if not media.has_place() then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'community_full'));
  end if;
  insert into ai.signup_attempts (ip_hash) values (h);
  return '{}'::jsonb;
end $$;

-- ---------- rights ----------
-- Closed, not removed: a later, reviewed migration could open them again.
revoke execute on function public.start_discovery_pass(), public.media_order(text, text, boolean, uuid), public.admin_set_test_plan(uuid, text),
  public.admin_grant_credits(uuid, integer, text), public.admin_ai_plan(text, int, int, int), public.admin_media_package(uuid, text) from authenticated;
revoke execute on function media.committed(uuid), media.room(uuid), media.has_place() from public, anon, authenticated, service_role;
revoke execute on function public.community_space(), public.admin_community() from public, anon, authenticated, service_role;
grant execute on function public.community_space(), public.admin_community() to authenticated;
