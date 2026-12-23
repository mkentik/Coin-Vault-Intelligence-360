-- Returns to the structure after migration 10. No account, item, photograph, plan, credit or ledger row is touched.
begin;
create or replace function media.quota(p_user uuid) returns table (key text, included bigint, extra bigint) language sql stable security definer set search_path = '' as $$
  select k.key, coalesce(e.bytes, 0), case when s.plan_id is null then 0 else coalesce((select sum(p.bytes) from media.package_orders o join media.packages p on p.id = o.package_id
      where o.user_id = p_user and o.ends_at > now()), 0)::bigint end
  from (select 1) one
    left join public.subscriptions s on s.user_id = p_user
    left join public.discovery_passes d on d.user_id = p_user and d.expires_at > now()
    cross join lateral (select coalesce(s.plan_id, case when d.user_id is not null then 'discovery' else 'none' end) as key) k
    left join media.entitlements e on e.key = k.key
$$;

create or replace function public.media_reserve(p_user uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s media.settings; a media.assets; q record; m media.modules; fresh bigint; twin uuid; main jsonb; is_trial boolean;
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
  is_trial := q.key = 'discovery';
  if is_trial and (select coalesce(sum(f.bytes), 0) from media.files f join media.assets x on x.id = f.asset_id
      where not exists (select 1 from public.subscriptions b where b.user_id = x.user_id)) + fresh > s.trial_pool_bytes then
    return jsonb_build_object('ok', false, 'reason', 'platform_limit');
  end if;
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

create or replace function public.ai_reserve(p_user uuid, p_action text, p_key text, p_hash text, p_advanced boolean, p_images int)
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

create or replace function public.ai_access() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user();
begin
  perform ai.grant_monthly(v);
  return jsonb_build_object('user_id', v, 'credits', public.credit_balance(v),
    'plan', (select plan_id from public.subscriptions where user_id = v),
    'pass', (select jsonb_build_object('started_at', started_at, 'expires_at', expires_at) from public.discovery_passes where user_id = v));
end $$;

create or replace function public.before_user_created(event jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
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

grant execute on function public.start_discovery_pass(), public.media_order(text, text, boolean, uuid), public.admin_set_test_plan(uuid, text),
  public.admin_grant_credits(uuid, integer, text), public.admin_ai_plan(text, int, int, int), public.admin_media_package(uuid, text) to authenticated;
drop function public.community_space();
drop function public.admin_community();
drop function media.has_place();
drop function media.room(uuid);
drop function media.committed(uuid);
alter table media.settings drop constraint nothing_for_sale, drop column community_pool_bytes, drop column community_reserved_bytes, drop column community_accounts;
delete from media.entitlements where key = 'community';
delete from ai.entitlements where key = 'community';
commit;
