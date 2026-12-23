-- Undoes 20261223000005_profit_protection.sql. Run by the owner only, never automatically.
-- It removes the Phase 3 tables (AI requests, simulated costs, limits). It keeps accounts, collections,
-- consents, plans, subscriptions, passes and the whole credit ledger.
begin;
drop function public.admin_ai_dashboard(), public.admin_ai_reconcile(text,date,bigint,text), public.admin_ai_plan(text,int,int,int),
  public.admin_ai_entitlement(text,bigint,bigint,int), public.admin_ai_configure(jsonb), public.before_user_created(jsonb),
  public.ai_settle(uuid,text,int,int,int,int,int,jsonb,text), public.ai_reserve(uuid,text,text,text,boolean,int),
  public.ai_lookup(uuid,text,text), public.ai_access();

create or replace function public.start_discovery_pass() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user(); ends timestamptz := now() + interval '7 days';
begin
  insert into public.discovery_passes (user_id, expires_at) values (v, ends) on conflict do nothing;
  if not found then raise exception 'pass_already_used' using errcode = '23505'; end if;
  insert into public.credit_ledger (user_id, delta, reason, idempotency_key, expires_at)
  values (v, 3, 'discovery_pass', 'discovery_pass', ends);
  return jsonb_build_object('credits', 3, 'expires_at', ends);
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
    'discovery_pass', (select to_jsonb(d) - 'user_id' from public.discovery_passes d where user_id = v));
end $$;

drop function ai.email_hash(text), ai.expire_stale(), ai.refund_credits(uuid,uuid), ai.spend_credits(uuid,int,uuid,text),
  ai.grant_monthly(uuid), ai.cost(text,int,int,int,int), ai.committed(date,uuid,boolean), ai.today();
drop table ai.reconciliations, ai.signup_attempts, ai.trial_claims, ai.catalog, ai.cache, ai.spend_ledger,
  ai.actions, ai.models, ai.providers, ai.entitlements, ai.settings;
drop function ai.ledger_is_immutable();
delete from ai.reservations where tariff_id is null; -- Phase 3 requests
drop index ai.reservations_user_id_idx;
alter table ai.reservations
  drop column action, drop column model_id, drop column provider_id, drop column input_hash, drop column entitlement, drop column credits,
  drop column day, drop column latency_ms, drop column error_code, drop column expires_at, drop column finished_at,
  alter column tariff_id set not null;
commit;
