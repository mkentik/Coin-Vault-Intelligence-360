-- Undoes 20261223000006_valuation.sql. Run by the owner only, never automatically.
-- It DELETES the prices and valuations that users typed. Export them first (public.export_my_data).
-- It keeps accounts, collections, consents, credits and everything of Phase 3.
begin;
drop function public.admin_save_source(jsonb), public.admin_sources(), public.save_valuation(text), public.item_valuation(text),
  public.delete_comparable(uuid), public.save_comparable(jsonb);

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

drop trigger forget_prices on public.vault_items;
drop trigger licensed_source_only on valuation.comparables;
drop index valuation.comparables_source_id_idx;
drop function valuation.forget_deleted_item(), valuation.source_must_be_licensed(), valuation.own_item(uuid,text), valuation.report(uuid,text);
drop table valuation.revisions, valuation.user_comparables, valuation.currencies;
alter table valuation.sources drop constraint sources_reviewed, drop constraint sources_url, drop constraint sources_text,
  drop column retention_days, drop column allowed_use, drop column attribution, drop column rights_holder;
commit;
