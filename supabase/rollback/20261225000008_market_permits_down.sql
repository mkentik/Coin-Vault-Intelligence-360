-- Undoes 20261225000008_market_permits.sql. Run by the owner only, never automatically, and before 20261224000007_market_sandbox_down.sql.
-- It DELETES the permit files and the test listings of items made up to 1830. The full ban applies again.
begin;
drop function public.market_send_permit(uuid,text), public.admin_market_ask_permit(uuid,integer,text), public.admin_market_permit(uuid);
drop table market.documents;
delete from market.listings where is_cultural;
create or replace function market.card(l market.listings, s market.sellers) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'is_test', l.is_test, 'title', l.title, 'description', l.description, 'category', l.category, 'made_year', l.made_year,
    'condition', l.condition, 'certificate', l.certificate, 'asking_cents', l.asking_cents, 'at', l.created_at,
    'seller', s.public_name, 'trader', s.trader_status, 'identity', s.identity_status, 'possession', l.possession_status, 'authentication', l.authentication_status)
$$;

create or replace function public.market_save_listing(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := market.require_member(); x record; result uuid; f text[]; auth_mark text;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'invalid_listing' using errcode = '22023'; end if;
  perform market.hit(v, 'listing', 20, interval '1 day');
  begin
    select * into x from jsonb_to_record(p) as r(id uuid, title text, description text, category text, made_year integer, condition text, asking_cents bigint, certificate text, declared boolean);
  exception when data_exception then raise exception 'invalid_listing' using errcode = '22023'; end;
  if x.declared is not true then raise exception 'declaration_required' using errcode = '22023'; end if;
  if x.made_year <= 1830 then raise exception 'prohibited_item' using errcode = '22023'; end if;
  x.certificate := btrim(coalesce(x.certificate, '')); x.description := btrim(coalesce(x.description, '')); x.condition := btrim(coalesce(x.condition, ''));
  f := market.flags_for(concat_ws(' ', x.title, x.description, x.condition, x.certificate), x.made_year, x.category);
  auth_mark := case when x.certificate = '' then 'none' else 'third_party_claimed' end; -- a statement of the seller, never a check
  begin
    if x.id is null then
      insert into market.listings (seller_id, title, description, category, made_year, condition, certificate, asking_cents, authentication_status, flags, status)
      values (v, btrim(x.title), x.description, x.category, x.made_year, x.condition, x.certificate, x.asking_cents, auth_mark, f, 'review') returning id into result;
    else
      update market.listings set title = btrim(x.title), description = x.description, category = x.category, made_year = x.made_year, condition = x.condition,
        certificate = x.certificate, asking_cents = x.asking_cents, authentication_status = auth_mark, possession_status = 'unproven', flags = f, status = 'review',
        version = version + 1, note = '', declared_at = now(), updated_at = now(), reviewed_at = null, reviewed_by = null
      where id = x.id and seller_id = v and status in ('draft', 'review', 'published', 'withdrawn') returning id into result;
      if result is null then raise exception 'unknown_listing' using errcode = 'P0002'; end if;
      update market.offers set status = 'declined' where listing_id = result and status = 'open'; -- they were made for the old text
    end if;
  exception
    when check_violation or not_null_violation then raise exception 'invalid_listing' using errcode = '22023';
    when no_data_found then raise exception 'unknown_listing' using errcode = '22023';
  end;
  if (select count(*) from market.listings where seller_id = v) > 100 then raise exception 'listing_limit' using errcode = '54000'; end if;
  return result;
end $$;

create or replace function public.admin_market_decide(p_listing uuid, p_version integer, p_action text, p_note text, p_checked boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin(); l market.listings;
begin
  select * into l from market.listings where id = p_listing for update;
  if l.id is null or p_action is null or not ((p_action in ('approve', 'reject') and l.status = 'review') or (p_action = 'remove' and l.status in ('review', 'published', 'sold'))) then
    raise exception 'unknown_listing' using errcode = '22023';
  end if;
  if l.version is distinct from p_version then raise exception 'listing_changed' using errcode = '22023'; end if;
  if p_action <> 'approve' and length(btrim(coalesce(p_note, ''))) not between 1 and 500 then raise exception 'note_required' using errcode = '22023'; end if;
  if p_action = 'approve' and cardinality(l.flags) > 0 and p_checked is not true then raise exception 'check_flags' using errcode = '22023'; end if;
  update market.listings set status = case p_action when 'approve' then 'published' when 'reject' then 'draft' else 'removed' end,
    note = case when p_action = 'approve' then '' else btrim(p_note) end, reviewed_at = now(), reviewed_by = a, updated_at = now() where id = l.id;
  if p_action = 'remove' then update market.offers set status = 'declined' where listing_id = l.id and status = 'open'; end if;
  insert into audit.log (actor_id, action, target_id, detail) values (a, 'market_' || p_action, l.id, jsonb_build_object('version', l.version, 'flags', l.flags));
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
      'messages_sent', coalesce((select jsonb_agg(jsonb_build_object('at', m.created_at, 'body', m.body) order by m.id) from market.messages m where m.sender_id = v), '[]'::jsonb),
      'reports_made', coalesce((select jsonb_agg(jsonb_build_object('at', r.created_at, 'code', r.code, 'reason', r.reason) order by r.created_at) from market.reports r where r.reporter_id = v), '[]'::jsonb)));
end $$;

create or replace function public.market_withdraw(p_listing uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  update market.listings set status = 'withdrawn', updated_at = now() where id = p_listing and seller_id = v and status in ('draft', 'review', 'published');
  if not found then raise exception 'unknown_listing' using errcode = '22023'; end if;
  update market.offers set status = 'declined' where listing_id = p_listing and status = 'open';
end $$;

alter table market.listings drop constraint cultural_permit, drop constraint cultural_origin, drop constraint old_items_are_cultural, drop constraint listings_made_year_check,
  add constraint listings_made_year_check check (made_year between 1831 and 2100),
  drop column permit_status, drop column origin_country, drop column origin, drop column is_cultural;
commit;
