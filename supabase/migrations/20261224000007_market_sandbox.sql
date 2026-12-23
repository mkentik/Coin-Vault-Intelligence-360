-- Phase 5, part A: a closed marketplace sandbox. Test listings only, no payments, no uploads.
-- Additive: the market tables of Phase 2 were never used and are empty.
do $$ begin
  if exists (select 1 from market.sellers) or exists (select 1 from market.listings) then raise exception 'market tables are not empty'; end if;
end $$;

-- ---------- tables (schema market is not exposed by the API) ----------
create table market.settings (
  id integer primary key default 1 check (id = 1),
  is_open boolean not null default false -- opened and closed by the administrator
);
insert into market.settings default values;

alter table market.sellers
  add column joined_rules text not null default '2026-12-sandbox',
  add constraint seller_name check (length(btrim(public_name)) between 1 and 40);
create unique index sellers_name_idx on market.sellers (lower(btrim(public_name)));

alter table market.listings
  add column is_test boolean not null default true,
  add column description text not null default '' check (length(description) <= 2000),
  add column category text not null default 'Άλλα' check (category in ('Νομίσματα','Χαρτονομίσματα','Γραμματόσημα','Κάρτες TCG','Μετάλλια','Ρολόγια','Μπάρες','Συλλεκτικές πένες','Ορυκτά & πολύτιμοι λίθοι','Καρτ ποστάλ','Άλλα')),
  -- Full ban on antiquities, with or without a permit: nothing made up to 1830 can be stored.
  add column made_year integer check (made_year between 1831 and 2100),
  add column condition text not null default '' check (length(condition) <= 120),
  add column certificate text not null default '' check (length(certificate) <= 120),
  add column declared_at timestamptz not null default now(), -- the seller stated that the item is not on the prohibited list
  add column flags text[] not null default '{}',
  add column version integer not null default 1,
  add column note text not null default '' check (length(note) <= 500),
  add column reviewed_at timestamptz,
  add column reviewed_by uuid references auth.users(id) on delete set null,
  add column updated_at timestamptz not null default now(),
  add constraint sandbox_only check (is_test), -- a real listing takes a new reviewed migration
  add constraint listing_title check (length(btrim(title)) between 1 and 120),
  add constraint listing_price check (asking_cents between 1 and 10000000000 and currency = 'EUR');
create index listings_seller_idx on market.listings (seller_id);
create index listings_status_idx on market.listings (status, created_at desc);
create index listings_reviewed_by_idx on market.listings (reviewed_by);

create table market.conversations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references market.listings(id) on delete cascade,
  buyer_id uuid not null references market.sellers(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (listing_id, buyer_id)
);
create index conversations_buyer_idx on market.conversations (buyer_id);

alter table market.messages
  add column conversation_id uuid not null references market.conversations(id) on delete cascade,
  add constraint message_body check (length(btrim(body)) between 1 and 2000);
create index messages_conversation_idx on market.messages (conversation_id, id);
create index messages_listing_idx on market.messages (listing_id);
create index messages_sender_idx on market.messages (sender_id);
create index messages_recipient_idx on market.messages (recipient_id);

alter table market.offers
  add constraint offer_buyer_joined foreign key (buyer_id) references market.sellers(user_id) on delete cascade,
  add constraint offer_amount check (amount_cents <= 10000000000);
create unique index offers_one_open_idx on market.offers (listing_id, buyer_id) where status = 'open';
create index offers_buyer_idx on market.offers (buyer_id);

create table market.blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references market.sellers(user_id) on delete cascade,
  blocked_id uuid not null references market.sellers(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (blocker_id, blocked_id)
);
create index blocks_blocked_idx on market.blocks (blocked_id);

alter table market.reports
  add column code text not null check (code in ('prohibited','counterfeit','fraud','abuse','other')),
  add column about_id uuid not null references market.sellers(user_id) on delete cascade,
  add column evidence jsonb not null default '[]', -- only messages written by the reported side
  add column closed_at timestamptz,
  add column resolution text not null default '' check (length(resolution) <= 500);
create index reports_listing_idx on market.reports (listing_id);
create index reports_reporter_idx on market.reports (reporter_id);
create index reports_about_idx on market.reports (about_id);

-- Counters for the limits. They stay when a member leaves, so leaving does not reset them.
create table market.events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  at timestamptz not null default now()
);
create index events_idx on market.events (user_id, action, at);

alter table market.settings enable row level security;
alter table market.conversations enable row level security;
alter table market.blocks enable row level security;
alter table market.events enable row level security;

-- ---------- helpers ----------
create function market.require_open() returns void language plpgsql stable security definer set search_path = '' as $$
begin if not (select is_open from market.settings) then raise exception 'market_closed' using errcode = '42501'; end if; end $$;

-- An active member of an open marketplace.
create function market.require_member() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.require_active_user();
begin
  perform market.require_open();
  if not exists (select 1 from market.sellers where user_id = v) then raise exception 'join_first' using errcode = '42501'; end if;
  return v;
end $$;

create function market.hit(p_user uuid, p_action text, p_max integer, p_window interval) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 1));
  delete from market.events where user_id = p_user and at < now() - interval '2 days';
  if (select count(*) from market.events where user_id = p_user and action = p_action and at > now() - p_window) >= p_max then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  insert into market.events (user_id, action) values (p_user, p_action);
end $$;

-- True when two members may not deal: a block on either side, or a suspended account.
create function market.barred(p_a uuid, p_b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from market.blocks where (blocker_id, blocked_id) in ((p_a, p_b), (p_b, p_a)))
      or exists (select 1 from public.profiles where id in (p_a, p_b) and suspended)
$$;

-- Hints for the administrator, never a decision.
create function market.flags_for(p_text text, p_year integer, p_category text) returns text[] language sql immutable set search_path = '' as $$
  select array_remove(array[
    case when p_year is null then 'year_unknown' end,
    case when p_category = 'Ορυκτά & πολύτιμοι λίθοι' then 'mineral_or_fossil' end,
    case when translate(lower(p_text), 'άέήίόύώϊϋΐΰς', 'αεηιουωιυιυσ') ~
      '(αρχαι|βυζαντ|ρωμαικ|ελληνιστικ|ανασκαφ|απολιθωμ|τυμβ|ανιχνευτ|π\.χ\.|ancient|byzantin|roman|hellenistic|excavat|antiquit|hoard|fossil|metal detector)' then 'suspicious_words' end], null)
$$;

create function market.offer_status(p_status text, p_at timestamptz) returns text language sql stable set search_path = '' as $$
  select case when p_status = 'open' and p_at < now() - interval '7 days' then 'expired' else p_status end
$$;

create function market.card(l market.listings, s market.sellers) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'is_test', l.is_test, 'title', l.title, 'description', l.description, 'category', l.category, 'made_year', l.made_year,
    'condition', l.condition, 'certificate', l.certificate, 'asking_cents', l.asking_cents, 'at', l.created_at,
    'seller', s.public_name, 'trader', s.trader_status, 'identity', s.identity_status, 'possession', l.possession_status, 'authentication', l.authentication_status)
$$;

-- The conversation of a member, and who is on the other side.
create function market.side(p_user uuid, p_conversation uuid, out listing uuid, out buyer uuid, out seller uuid, out other uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  select c.listing_id, c.buyer_id, l.seller_id into listing, buyer, seller
    from market.conversations c join market.listings l on l.id = c.listing_id where c.id = p_conversation and p_user in (c.buyer_id, l.seller_id);
  if listing is null then raise exception 'unknown_conversation' using errcode = '22023'; end if;
  other := case when p_user = buyer then seller else buyer end;
end $$;

-- A published listing of somebody else, locked until the end of the transaction.
create function market.open_listing(p_user uuid, p_listing uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare s uuid; st text;
begin
  select seller_id, status into s, st from market.listings where id = p_listing for update;
  if s = p_user then raise exception 'own_listing' using errcode = '22023'; end if;
  if s is null or st <> 'published' or market.barred(p_user, s) then raise exception 'unknown_listing' using errcode = '22023'; end if;
  return s;
end $$;

-- ---------- member functions ----------
create function public.market_join(p_name text, p_trader text, p_agree boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user();
begin
  perform market.require_open();
  if p_agree is not true or coalesce(p_trader, '') not in ('private', 'business') or length(btrim(coalesce(p_name, ''))) not between 1 and 40 then
    raise exception 'invalid_profile' using errcode = '22023';
  end if;
  perform market.hit(v, 'join', 10, interval '1 day');
  begin
    insert into market.sellers as s (user_id, public_name, trader_status) values (v, btrim(p_name), p_trader)
    on conflict (user_id) do update set public_name = excluded.public_name, trader_status = excluded.trader_status,
      identity_status = case when s.public_name = excluded.public_name and s.trader_status = excluded.trader_status then s.identity_status else 'unverified' end;
  exception when unique_violation then raise exception 'name_taken' using errcode = '23505'; end;
end $$;

create function public.market_leave() returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin delete from market.sellers where user_id = v; end $$;

create function public.market_home() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.require_user(); is_on boolean := (select is_open from market.settings);
begin
  return jsonb_build_object('open', is_on,
    'me', (select jsonb_build_object('name', public_name, 'trader', trader_status, 'identity', identity_status) from market.sellers where user_id = v),
    'listings', case when is_on then coalesce((select jsonb_agg(x.c order by x.at desc) from (
        select market.card(l, s) as c, l.created_at as at from market.listings l join market.sellers s on s.user_id = l.seller_id
        where l.status = 'published' and l.seller_id <> v and not market.barred(v, l.seller_id) order by l.created_at desc limit 100) x), '[]'::jsonb) else '[]'::jsonb end,
    'mine', coalesce((select jsonb_agg(market.card(l, s) || jsonb_build_object('status', l.status, 'note', l.note) order by l.created_at desc)
        from market.listings l join market.sellers s on s.user_id = l.seller_id where l.seller_id = v), '[]'::jsonb),
    'conversations', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'other', x.other, 'selling', x.selling, 'at', x.at) order by x.at desc) from (
        select c.id, l.title, o.public_name as other, l.seller_id = v as selling,
          greatest(c.created_at, (select max(created_at) from market.messages m where m.conversation_id = c.id),
            (select max(created_at) from market.offers f where f.listing_id = c.listing_id and f.buyer_id = c.buyer_id)) as at
        from market.conversations c join market.listings l on l.id = c.listing_id
          join market.sellers o on o.user_id = case when c.buyer_id = v then l.seller_id else c.buyer_id end
        where v in (c.buyer_id, l.seller_id) order by at desc limit 100) x), '[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', s.public_name) order by b.created_at) from market.blocks b join market.sellers s on s.user_id = b.blocked_id where b.blocker_id = v), '[]'::jsonb));
end $$;

-- A new or changed listing always goes to the administrator before others see it.
create function public.market_save_listing(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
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

create function public.market_withdraw(p_listing uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  update market.listings set status = 'withdrawn', updated_at = now() where id = p_listing and seller_id = v and status in ('draft', 'review', 'published');
  if not found then raise exception 'unknown_listing' using errcode = '22023'; end if;
  update market.offers set status = 'declined' where listing_id = p_listing and status = 'open';
end $$;

create function public.market_offer(p_listing uuid, p_amount_cents bigint) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := market.require_member(); c uuid;
begin
  perform market.hit(v, 'offer', 20, interval '1 day');
  perform market.open_listing(v, p_listing);
  if p_amount_cents is null or p_amount_cents not between 1 and 10000000000 then raise exception 'invalid_offer' using errcode = '22023'; end if;
  update market.offers set status = 'expired' where listing_id = p_listing and buyer_id = v and status = 'open' and created_at < now() - interval '7 days';
  begin
    insert into market.offers (listing_id, buyer_id, amount_cents) values (p_listing, v, p_amount_cents);
  exception when unique_violation then raise exception 'offer_open' using errcode = '23505'; end;
  insert into market.conversations (listing_id, buyer_id) values (p_listing, v) on conflict do nothing;
  select id into c from market.conversations where listing_id = p_listing and buyer_id = v;
  return c;
end $$;

-- The seller accepts or declines, the buyer withdraws. Nothing here moves money or makes a contract.
create function public.market_answer(p_offer uuid, p_action text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := market.require_member(); l market.listings; o market.offers;
begin
  select x.* into l from market.listings x join market.offers f on f.listing_id = x.id where f.id = p_offer for update of x;
  select * into o from market.offers where id = p_offer;
  if o.id is null or market.offer_status(o.status, o.created_at) <> 'open'
     or not ((p_action in ('accept', 'decline') and l.seller_id = v) or (p_action = 'withdraw' and o.buyer_id = v)) then
    raise exception 'unknown_offer' using errcode = '22023';
  end if;
  if p_action = 'accept' then
    if market.barred(l.seller_id, o.buyer_id) then raise exception 'not_available' using errcode = '42501'; end if;
    if l.status <> 'published' then raise exception 'unknown_offer' using errcode = '22023'; end if;
    update market.offers set status = 'declined' where listing_id = l.id and status = 'open' and id <> o.id;
    update market.offers set status = 'accepted' where id = o.id;
    update market.listings set status = 'sold', updated_at = now() where id = l.id;
  else
    update market.offers set status = case p_action when 'decline' then 'declined' else 'withdrawn' end where id = o.id;
  end if;
end $$;

-- A buyer writes with p_listing the first time. After that both sides use the conversation.
create function public.market_send(p_listing uuid, p_conversation uuid, p_body text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := market.require_member(); c uuid := p_conversation; t record;
begin
  perform market.hit(v, 'message', 20, interval '10 minutes');
  perform market.hit(v, 'message_day', 200, interval '1 day');
  if length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then raise exception 'invalid_message' using errcode = '22023'; end if;
  if c is null then
    perform market.open_listing(v, p_listing);
    insert into market.conversations (listing_id, buyer_id) values (p_listing, v) on conflict do nothing;
    select id into c from market.conversations where listing_id = p_listing and buyer_id = v;
  end if;
  select * into t from market.side(v, c);
  if market.barred(v, t.other) then raise exception 'not_available' using errcode = '42501'; end if;
  insert into market.messages (listing_id, conversation_id, sender_id, recipient_id, body) values (t.listing, c, v, t.other, btrim(p_body));
  return c;
end $$;

create function public.market_conversation(p_conversation uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.require_user(); t record;
begin
  select * into t from market.side(v, p_conversation);
  return jsonb_build_object('id', p_conversation, 'selling', t.seller = v,
    'title', (select title from market.listings where id = t.listing), 'listing_status', (select status from market.listings where id = t.listing),
    'other', (select public_name from market.sellers where user_id = t.other),
    'offers', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'amount_cents', amount_cents, 'status', market.offer_status(status, created_at), 'at', created_at, 'mine', buyer_id = v) order by created_at desc)
      from market.offers where listing_id = t.listing and buyer_id = t.buyer), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('body', m.body, 'at', m.created_at, 'mine', m.sender_id = v) order by m.id)
      from (select * from market.messages where conversation_id = p_conversation order by id desc limit 200) m), '[]'::jsonb));
end $$;

create function market.target(p_user uuid, p_listing uuid, p_conversation uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare r uuid;
begin
  if p_conversation is not null then select other into r from market.side(p_user, p_conversation); return r; end if;
  select seller_id into r from market.listings l where id = p_listing and (status = 'published' or exists (select 1 from market.conversations c where c.listing_id = l.id and c.buyer_id = p_user));
  if r is null then raise exception 'unknown_listing' using errcode = '22023'; end if;
  if r = p_user then raise exception 'own_listing' using errcode = '22023'; end if;
  return r;
end $$;

create function public.market_block(p_listing uuid, p_conversation uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user(); t uuid;
begin
  if not exists (select 1 from market.sellers where user_id = v) then raise exception 'join_first' using errcode = '42501'; end if;
  t := market.target(v, p_listing, p_conversation);
  insert into market.blocks (blocker_id, blocked_id) values (v, t) on conflict do nothing;
end $$;

create function public.market_unblock(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  delete from market.blocks where id = p_id and blocker_id = v;
  if not found then raise exception 'unknown_block' using errcode = '22023'; end if;
end $$;

create function public.market_report(p_listing uuid, p_conversation uuid, p_code text, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user(); t uuid; l uuid := p_listing;
begin
  perform market.hit(v, 'report', 10, interval '1 day');
  t := market.target(v, p_listing, p_conversation);
  if p_conversation is not null then select listing into l from market.side(v, p_conversation); end if;
  begin
    insert into market.reports (listing_id, reporter_id, about_id, code, reason, evidence) values (l, v, t, p_code, btrim(p_reason),
      coalesce((select jsonb_agg(jsonb_build_object('at', m.created_at, 'body', m.body) order by m.id) from
        (select * from market.messages where conversation_id = p_conversation and sender_id = t order by id desc limit 10) m), '[]'::jsonb));
  exception when check_violation or not_null_violation then raise exception 'invalid_report' using errcode = '22023'; end;
end $$;

-- ---------- administrator ----------
create function public.admin_market() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return jsonb_build_object('open', (select is_open from market.settings),
    'members', (select count(*) from market.sellers),
    'listings', coalesce((select jsonb_agg(market.card(l, s) || jsonb_build_object('status', l.status, 'flags', l.flags, 'version', l.version, 'note', l.note)
        order by (l.status = 'review') desc, l.updated_at desc) from
        (select * from market.listings where status in ('review', 'published', 'sold') order by (status = 'review') desc, updated_at desc limit 200) l join market.sellers s on s.user_id = l.seller_id), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'at', r.created_at, 'code', r.code, 'reason', r.reason, 'about', s.public_name,
        'listing', l.title, 'listing_id', l.id, 'evidence', r.evidence) order by r.created_at)
        from market.reports r join market.sellers s on s.user_id = r.about_id left join market.listings l on l.id = r.listing_id where r.closed_at is null), '[]'::jsonb));
end $$;

create function public.admin_market_open(p_open boolean) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin();
begin
  update market.settings set is_open = coalesce(p_open, false) where id = 1;
  insert into audit.log (actor_id, action, detail) values (a, 'market_open', jsonb_build_object('open', coalesce(p_open, false)));
end $$;

create function public.admin_market_decide(p_listing uuid, p_version integer, p_action text, p_note text, p_checked boolean) returns void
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

-- Three separate marks. The authenticity mark follows the seller's statement and nobody can raise it here.
create function public.admin_market_marks(p_listing uuid, p_identity text, p_possession text) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin(); s uuid;
begin
  if coalesce(p_identity, '') not in ('unverified', 'verified') or coalesce(p_possession, '') not in ('unproven', 'reviewed') then raise exception 'invalid_marks' using errcode = '22023'; end if;
  update market.listings set possession_status = p_possession where id = p_listing returning seller_id into s;
  if s is null then raise exception 'unknown_listing' using errcode = '22023'; end if;
  update market.sellers set identity_status = p_identity where user_id = s;
  insert into audit.log (actor_id, action, target_id, detail) values (a, 'market_marks', p_listing, jsonb_build_object('identity', p_identity, 'possession', p_possession));
end $$;

create function public.admin_market_close_report(p_id uuid, p_resolution text) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin();
begin
  if length(btrim(coalesce(p_resolution, ''))) not between 1 and 500 then raise exception 'note_required' using errcode = '22023'; end if;
  update market.reports set closed_at = now(), resolution = btrim(p_resolution) where id = p_id and closed_at is null;
  if not found then raise exception 'unknown_report' using errcode = '22023'; end if;
  insert into audit.log (actor_id, action, target_id) values (a, 'market_close_report', p_id);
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

-- ---------- who may call what ----------
revoke all on all tables in schema market from public, anon, authenticated;
revoke all on all sequences in schema market from public, anon, authenticated;
revoke execute on all functions in schema market from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['market_join(text,text,boolean)', 'market_leave()', 'market_home()', 'market_save_listing(jsonb)', 'market_withdraw(uuid)', 'market_offer(uuid,bigint)',
    'market_answer(uuid,text)', 'market_send(uuid,uuid,text)', 'market_conversation(uuid)', 'market_block(uuid,uuid)', 'market_unblock(uuid)', 'market_report(uuid,uuid,text,text)',
    'admin_market()', 'admin_market_open(boolean)', 'admin_market_decide(uuid,integer,text,text,boolean)', 'admin_market_marks(uuid,text,text)', 'admin_market_close_report(uuid,text)', 'export_my_data()'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
