-- Phase 5, part A: antiquities and cultural objects are allowed in the sandbox, with a warning and only after review.
-- Greek or unknown origin: the administrator must see a permit first. Foreign origin: review always, a document when asked.
-- Still test listings only (sandbox_only stays), no payments. The files are for tests and are deleted at the decision.

alter table market.listings
  drop constraint listings_made_year_check,
  add constraint listings_made_year_check check (made_year between -10000 and 2100 and made_year <> 0),
  add column is_cultural boolean not null default false,
  add column origin text not null default '' check (origin in ('', 'greece', 'foreign', 'unknown')),
  add column origin_country text not null default '' check (length(origin_country) <= 60),
  add column permit_status text not null default 'none' check (permit_status in ('none', 'requested', 'submitted', 'verified', 'rejected')),
  add constraint old_items_are_cultural check (made_year is null or made_year > 1830 or is_cultural),
  add constraint cultural_origin check (is_cultural = (origin <> '')),
  add constraint cultural_permit check (status not in ('published', 'sold') or origin not in ('greece', 'unknown') or permit_status = 'verified');

-- One file per listing, in the database: it is erased together with the listing, the profile or the account.
create table market.documents (
  listing_id uuid primary key references market.listings(id) on delete cascade,
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png')),
  content bytea not null check (length(content) between 100 and 3145728),
  created_at timestamptz not null default now()
);
alter table market.documents enable row level security;

create or replace function market.card(l market.listings, s market.sellers) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'is_test', l.is_test, 'title', l.title, 'description', l.description, 'category', l.category, 'made_year', l.made_year,
    'condition', l.condition, 'certificate', l.certificate, 'asking_cents', l.asking_cents, 'at', l.created_at,
    'seller', s.public_name, 'trader', s.trader_status, 'identity', s.identity_status, 'possession', l.possession_status, 'authentication', l.authentication_status,
    'cultural', l.is_cultural, 'origin', l.origin, 'origin_country', l.origin_country, 'permit', l.permit_status)
$$;

-- The listing form also takes: cultural, origin, origin_country.
create or replace function public.market_save_listing(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := market.require_member(); x record; result uuid; f text[]; auth_mark text; permit text;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'invalid_listing' using errcode = '22023'; end if;
  perform market.hit(v, 'listing', 20, interval '1 day');
  begin
    select * into x from jsonb_to_record(p) as r(id uuid, title text, description text, category text, made_year integer, condition text, asking_cents bigint, certificate text, declared boolean, cultural boolean, origin text, origin_country text);
  exception when data_exception then raise exception 'invalid_listing' using errcode = '22023'; end;
  if x.declared is not true then raise exception 'declaration_required' using errcode = '22023'; end if;
  x.cultural := coalesce(x.cultural, false) or coalesce(x.made_year <= 1830, false); -- the year decides even when the seller did not say so
  x.origin := coalesce(x.origin, ''); x.origin_country := btrim(coalesce(x.origin_country, ''));
  if not x.cultural then x.origin := ''; end if;
  if x.cultural and x.origin not in ('greece', 'foreign', 'unknown') then raise exception 'origin_required' using errcode = '22023'; end if;
  if x.origin <> 'foreign' then x.origin_country := ''; elsif x.origin_country = '' then raise exception 'origin_required' using errcode = '22023'; end if;
  -- Greek or unknown origin: the permit is asked for at once. Foreign: the administrator decides whether to ask for a document.
  permit := case when x.origin in ('greece', 'unknown') then 'requested' else 'none' end;
  x.certificate := btrim(coalesce(x.certificate, '')); x.description := btrim(coalesce(x.description, '')); x.condition := btrim(coalesce(x.condition, ''));
  f := market.flags_for(concat_ws(' ', x.title, x.description, x.condition, x.certificate), x.made_year, x.category) || case when x.cultural then array['cultural_' || x.origin] else '{}'::text[] end;
  auth_mark := case when x.certificate = '' then 'none' else 'third_party_claimed' end; -- a statement of the seller, never a check
  begin
    if x.id is null then
      insert into market.listings (seller_id, title, description, category, made_year, condition, certificate, asking_cents, authentication_status, flags, status, is_cultural, origin, origin_country, permit_status)
      values (v, btrim(x.title), x.description, x.category, x.made_year, x.condition, x.certificate, x.asking_cents, auth_mark, f, 'review', x.cultural, x.origin, x.origin_country, permit) returning id into result;
    else
      update market.listings set title = btrim(x.title), description = x.description, category = x.category, made_year = x.made_year, condition = x.condition,
        certificate = x.certificate, asking_cents = x.asking_cents, authentication_status = auth_mark, possession_status = 'unproven', flags = f, status = 'review',
        is_cultural = x.cultural, origin = x.origin, origin_country = x.origin_country, permit_status = permit,
        version = version + 1, note = '', declared_at = now(), updated_at = now(), reviewed_at = null, reviewed_by = null
      where id = x.id and seller_id = v and status in ('draft', 'review', 'published', 'withdrawn') returning id into result;
      if result is null then raise exception 'unknown_listing' using errcode = 'P0002'; end if;
      delete from market.documents where listing_id = result; -- it was sent for the old text
      update market.offers set status = 'declined' where listing_id = result and status = 'open'; -- they were made for the old text
    end if;
  exception
    when check_violation or not_null_violation then raise exception 'invalid_listing' using errcode = '22023';
    when no_data_found then raise exception 'unknown_listing' using errcode = '22023';
  end;
  if (select count(*) from market.listings where seller_id = v) > 100 then raise exception 'listing_limit' using errcode = '54000'; end if;
  return result;
end $$;

-- The seller sends the permit that was asked for. The type is read from the file itself, never from its name.
create function public.market_send_permit(p_listing uuid, p_file text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := market.require_member(); l market.listings; b bytea; t text;
begin
  perform market.hit(v, 'permit', 10, interval '1 day');
  select * into l from market.listings where id = p_listing and seller_id = v for update;
  if l.id is null or l.status <> 'review' or l.permit_status not in ('requested', 'submitted') then raise exception 'permit_not_asked' using errcode = '22023'; end if;
  if p_file is null or length(p_file) > 4300000 then raise exception 'invalid_file' using errcode = '22023'; end if;
  begin b := decode(p_file, 'base64'); exception when others then raise exception 'invalid_file' using errcode = '22023'; end;
  t := case when substr(b, 1, 5) = '\x255044462d'::bytea then 'application/pdf' when substr(b, 1, 3) = '\xffd8ff'::bytea then 'image/jpeg'
            when substr(b, 1, 8) = '\x89504e470d0a1a0a'::bytea then 'image/png' end;
  if t is null or length(b) not between 100 and 3145728 then raise exception 'invalid_file' using errcode = '22023'; end if;
  insert into market.documents (listing_id, mime, content) values (l.id, t, b)
  on conflict (listing_id) do update set mime = excluded.mime, content = excluded.content, created_at = now();
  -- A new version: an administrator who looked at the previous file cannot approve this one by mistake.
  update market.listings set permit_status = 'submitted', version = version + 1, updated_at = now() where id = l.id;
end $$;

create or replace function public.market_withdraw(p_listing uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  update market.listings set status = 'withdrawn', updated_at = now() where id = p_listing and seller_id = v and status in ('draft', 'review', 'published');
  if not found then raise exception 'unknown_listing' using errcode = '22023'; end if;
  delete from market.documents where listing_id = p_listing;
  update market.offers set status = 'declined' where listing_id = p_listing and status = 'open';
end $$;

-- The administrator asks for a document, for any listing under review.
create function public.admin_market_ask_permit(p_listing uuid, p_version integer, p_note text) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin(); l market.listings;
begin
  select * into l from market.listings where id = p_listing for update;
  if l.id is null or l.status <> 'review' then raise exception 'unknown_listing' using errcode = '22023'; end if;
  if l.version is distinct from p_version then raise exception 'listing_changed' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_note, ''))) not between 1 and 500 then raise exception 'note_required' using errcode = '22023'; end if;
  delete from market.documents where listing_id = l.id;
  update market.listings set permit_status = 'requested', note = btrim(p_note), version = version + 1, updated_at = now() where id = l.id;
  insert into audit.log (actor_id, action, target_id) values (a, 'market_ask_permit', l.id);
end $$;

-- Every opening of a document is written to the audit log.
create function public.admin_market_permit(p_listing uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin(); d market.documents;
begin
  select * into d from market.documents where listing_id = p_listing;
  if d.listing_id is null then raise exception 'permit_missing' using errcode = '22023'; end if;
  insert into audit.log (actor_id, action, target_id) values (a, 'market_view_permit', p_listing);
  return jsonb_build_object('mime', d.mime, 'content', translate(encode(d.content, 'base64'), E'\n', ''));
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
  if p_action = 'approve' and (l.permit_status not in ('none', 'submitted') or (l.permit_status = 'none' and l.origin in ('greece', 'unknown'))) then
    raise exception 'permit_missing' using errcode = '22023';
  end if;
  update market.listings set status = case p_action when 'approve' then 'published' when 'reject' then 'draft' else 'removed' end,
    note = case when p_action = 'approve' then '' else btrim(p_note) end,
    permit_status = case when l.permit_status = 'none' then 'none' when p_action = 'approve' then 'verified' when l.permit_status = 'verified' then 'verified' else 'rejected' end, reviewed_at = now(), reviewed_by = a, updated_at = now() where id = l.id;
  delete from market.documents where listing_id = l.id; -- kept only until the decision
  if p_action = 'remove' then update market.offers set status = 'declined' where listing_id = l.id and status = 'open'; end if;
  insert into audit.log (actor_id, action, target_id, detail) values (a, 'market_' || p_action, l.id, jsonb_build_object('version', l.version, 'flags', l.flags, 'permit', l.permit_status));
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

revoke all on market.documents from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['market_send_permit(uuid,text)', 'admin_market_ask_permit(uuid,integer,text)', 'admin_market_permit(uuid)', 'market_save_listing(jsonb)', 'market_withdraw(uuid)',
    'admin_market_decide(uuid,integer,text,text,boolean)', 'export_my_data()'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
