-- Undoes 20261227000010_media_storage.sql. Run by the owner only, never automatically.
-- Publish pages built with "media": false first and remove the Edge Function `media`.
-- It REFUSES to run while members have photographs: they must export and delete them first, and the clean-up in
-- the administrator page must have erased the files at the provider. The empty private bucket `media` stays;
-- remove it on the Storage page, because Supabase does not allow deleting it with SQL.
begin;
do $$ begin
  if exists (select 1 from media.assets where status <> 'deleted') or exists (select 1 from media.trash)
    or exists (select 1 from storage.objects where bucket_id = 'media') then
    raise exception 'members still have photographs';
  end if;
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
    'valuations', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.id) from valuation.revisions x where x.user_id = v), '[]'::jsonb),
    'market', jsonb_build_object(
      'profile', (select to_jsonb(s) - 'user_id' from market.sellers s where s.user_id = v),
      'listings', coalesce((select jsonb_agg(to_jsonb(l) - 'seller_id' - 'reviewed_by' - 'flags' order by l.created_at) from market.listings l where l.seller_id = v), '[]'::jsonb),
      'offers', coalesce((select jsonb_agg(jsonb_build_object('listing', l.title, 'amount_cents', o.amount_cents, 'status', o.status, 'at', o.created_at) order by o.created_at)
                          from market.offers o join market.listings l on l.id = o.listing_id where o.buyer_id = v), '[]'::jsonb),
      'documents', coalesce((select jsonb_agg(jsonb_build_object('listing', l.title, 'type', d.mime, 'bytes', length(d.content), 'at', d.created_at) order by d.created_at)
                             from market.documents d join market.listings l on l.id = d.listing_id where l.seller_id = v), '[]'::jsonb),
      'messages_sent', coalesce((select jsonb_agg(jsonb_build_object('at', m.created_at, 'body', m.body) order by m.id) from market.messages m where m.sender_id = v), '[]'::jsonb),
      'reports_made', coalesce((select jsonb_agg(jsonb_build_object('at', r.created_at, 'code', r.code, 'reason', r.reason) order by r.created_at) from market.reports r where r.reporter_id = v), '[]'::jsonb)));
end $$;
grant execute on function public.export_my_data() to service_role; -- as it was before
drop trigger media_follow on public.vault_items;
drop trigger media_follow on market.listings;
drop function public.media_begin();
drop function public.media_open(uuid, text);
drop function public.media_reserve(uuid, jsonb);
drop function public.media_finalize(uuid, uuid, uuid);
drop function public.media_fail(uuid, uuid);
drop function public.media_trash();
drop function public.media_ping();
drop function public.media_erased(uuid[]);
drop function public.media_changes(bigint);
drop function public.media_remove(uuid[]);
drop function public.media_drop_high(uuid[]);
drop function public.media_set_role(uuid, int, text);
drop function public.media_listings(uuid[]);
drop function public.media_storage();
drop function public.media_order(text, text, boolean, uuid);
drop function public.media_cancel_order(uuid);
drop function public.admin_media();
drop function public.admin_media_settings(jsonb);
drop function public.admin_media_package(uuid, text);
drop schema media cascade;
commit;
