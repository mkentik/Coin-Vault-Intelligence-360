-- Undoes 20261224000007_market_sandbox.sql. Run by the owner only, never automatically.
-- It DELETES all marketplace test data: profiles, listings, offers, messages, blocks and reports.
-- It keeps accounts, collections, prices, valuations, consents, credits and everything of Phases 1 to 4.
begin;
drop function public.market_join(text,text,boolean), public.market_leave(), public.market_home(), public.market_save_listing(jsonb), public.market_withdraw(uuid),
  public.market_offer(uuid,bigint), public.market_answer(uuid,text), public.market_send(uuid,uuid,text), public.market_conversation(uuid), public.market_block(uuid,uuid),
  public.market_unblock(uuid), public.market_report(uuid,uuid,text,text), public.admin_market(), public.admin_market_open(boolean),
  public.admin_market_decide(uuid,integer,text,text,boolean), public.admin_market_marks(uuid,text,text), public.admin_market_close_report(uuid,text);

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

drop function market.require_open(), market.require_member(), market.hit(uuid,text,integer,interval), market.barred(uuid,uuid), market.flags_for(text,integer,text),
  market.offer_status(text,timestamptz), market.card(market.listings,market.sellers), market.side(uuid,uuid), market.open_listing(uuid,uuid), market.target(uuid,uuid,uuid);
truncate market.sellers, market.listings, market.offers, market.messages, market.reports, market.conversations, market.blocks;
drop index market.messages_listing_idx, market.messages_sender_idx, market.messages_recipient_idx, market.reports_listing_idx, market.reports_reporter_idx,
  market.listings_seller_idx, market.listings_status_idx, market.offers_one_open_idx, market.offers_buyer_idx, market.sellers_name_idx;
alter table market.reports drop column code, drop column about_id, drop column evidence, drop column closed_at, drop column resolution;
alter table market.messages drop column conversation_id, drop constraint message_body;
alter table market.offers drop constraint offer_buyer_joined, drop constraint offer_amount;
drop table market.conversations, market.blocks, market.events, market.settings;
alter table market.listings drop constraint sandbox_only, drop constraint listing_title, drop constraint listing_price,
  drop column is_test, drop column description, drop column category, drop column made_year, drop column condition, drop column certificate, drop column declared_at,
  drop column flags, drop column version, drop column note, drop column reviewed_at, drop column reviewed_by, drop column updated_at;
alter table market.sellers drop constraint seller_name, drop column joined_rules;
commit;
