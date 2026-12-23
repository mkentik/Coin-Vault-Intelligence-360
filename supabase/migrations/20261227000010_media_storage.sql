-- Phase 5A.1: photographs, storage allowances and their limits. Nothing here can cost money: paid providers cannot be switched on.
-- Sizes are whole bytes. 1 MB = 1,000,000 bytes and 1 GB = 1,000,000,000 bytes everywhere.
-- Photographs live in a PRIVATE bucket without any access policy: only the server function "media" reaches it.
create schema media;
revoke all on schema media from public, anon, authenticated;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 6000000, array['image/webp', 'image/jpeg']) on conflict (id) do nothing;
do $$ begin
  if (select public from storage.buckets where id = 'media') then raise exception 'the media bucket must be private'; end if;
  if exists (select 1 from pg_policies where schemaname = 'storage') then raise exception 'unexpected storage policies'; end if;
end $$;

-- ---------- tables (the API does not expose this schema) ----------
create table media.providers (
  id text primary key, external boolean not null, enabled boolean not null default false,
  free_bytes bigint not null, free_download_bytes bigint, -- null: downloads are not charged
  storage_micro_per_gb bigint not null, download_micro_per_gb bigint not null, -- list prices, 1 USD counted as 1 EUR
  write_micro_per_million bigint not null, read_micro_per_million bigint not null,
  check (not (external and enabled)) -- a paid provider takes a new, reviewed migration
);
insert into media.providers values
  ('supabase', false, true, 1000000000, 5000000000, 21300, 90000, 0, 0),
  ('r2', true, false, 10000000000, null, 15000, 0, 4500000, 360000);

create table media.settings (
  id int primary key default 1 check (id = 1),
  uploads_open boolean not null default false, -- emergency switch for uploads
  sync_open boolean not null default false,    -- emergency switch for lists and downloads
  packages_open boolean not null default false, -- simulated purchases by members
  global_cap_bytes bigint not null default 800000000 check (global_cap_bytes between 0 and 900000000), -- below the free 1 GB
  trial_pool_bytes bigint not null default 200000000 check (trial_pool_bytes >= 0), -- all accounts without a plan together
  global_day_upload_bytes bigint not null default 300000000 check (global_day_upload_bytes >= 0),
  global_month_upload_bytes bigint not null default 3000000000 check (global_month_upload_bytes >= 0),
  global_month_download_bytes bigint not null default 2000000000 check (global_month_download_bytes between 0 and 2400000000), -- each download is counted once and may leave the provider twice
  user_day_upload_bytes bigint not null default 150000000 check (user_day_upload_bytes >= 0),
  user_month_upload_bytes bigint not null default 1000000000 check (user_month_upload_bytes >= 0),
  user_day_download_bytes bigint not null default 200000000 check (user_day_download_bytes >= 0),
  user_day_files int not null default 300 check (user_day_files >= 0),
  user_day_syncs int not null default 1000 check (user_day_syncs >= 0),
  reservation_minutes int not null default 10 check (reservation_minutes between 1 and 60),
  spend_cap_micro bigint not null default 0 check (spend_cap_micro >= 0)
);
insert into media.settings default values;

create table media.entitlements (key text primary key, bytes bigint not null check (bytes >= 0));
insert into media.entitlements values ('discovery', 25000000), ('starter', 100000000), ('collector', 500000000), ('intelligence', 2000000000), ('dealer', 5000000000);
create table media.packages (id text primary key, bytes bigint not null check (bytes > 0), monthly_cents int not null, annual_cents int not null);
insert into media.packages values ('plus2', 2000000000, 99, 999), ('plus5', 5000000000, 199, 1999), ('plus10', 10000000000, 299, 2999), ('plus25', 25000000000, 599, 5999);
create table media.package_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  package_id text not null references media.packages(id),
  period text not null check (period in ('month', 'year')),
  price_cents int not null,
  simulated boolean not null default true check (simulated), -- no payments exist
  agreed_at timestamptz not null default now(),
  ends_at timestamptz not null, -- never renews by itself
  cancelled_at timestamptz
);
create index on media.package_orders (user_id);
create index on media.package_orders (package_id);

-- Which parts of the site may store photographs today. The rest wait for their own phase.
create table media.modules (id text primary key, enabled boolean not null, max_per_ref int not null);
insert into media.modules values ('vault', true, 12), ('market', true, 8), ('profile', true, 1),
  ('trade', false, 8), ('blog', false, 20), ('valuation', false, 4), ('message', false, 4), ('ai', false, 2);

create sequence media.seq;
create table media.assets (
  id uuid primary key, -- chosen by the device, so a repeated upload is recognised
  user_id uuid not null references auth.users(id) on delete cascade,
  module text not null references media.modules(id),
  ref text not null default '' check (length(ref) <= 100), -- vault item or listing
  role text not null default 'front' check (role in ('front', 'reverse', 'edge', 'certificate', 'detail', 'profile')),
  status text not null check (status in ('reserved', 'stored', 'deleted')), -- deleted: only the id stays, so other devices learn it
  sha256 text not null default '',
  width int not null default 0, height int not null default 0,
  version int not null default 1,
  seq bigint not null default nextval('media.seq'),
  reserved_until timestamptz,
  created_at timestamptz not null default now()
);
create index on media.assets (user_id, seq);
create index on media.assets (module, ref);
create index on media.assets (reserved_until) where status = 'reserved';
create table media.files (
  id uuid primary key default gen_random_uuid(), -- the object name: says nothing about the member or the item
  asset_id uuid not null references media.assets(id) on delete cascade,
  kind text not null check (kind in ('thumb', 'hd', 'high')),
  mime text not null check (mime in ('image/webp', 'image/jpeg')),
  bytes bigint not null check (bytes > 0),
  unique (asset_id, kind)
);
-- Objects to erase. They count as occupied until the provider confirms.
create table media.trash (object uuid primary key, bytes bigint not null, at timestamptz not null default now());

create table media.usage (
  user_id uuid not null references auth.users(id) on delete cascade, day date not null default (now() at time zone 'utc')::date,
  up_files int not null default 0, up_bytes bigint not null default 0, down_files int not null default 0, down_bytes bigint not null default 0,
  failed int not null default 0, syncs int not null default 0,
  primary key (user_id, day)
);
-- The same counters for the platform. They stay when an account is deleted.
create table media.totals (
  day date primary key default (now() at time zone 'utc')::date,
  up_files int not null default 0, up_bytes bigint not null default 0, down_files int not null default 0, down_bytes bigint not null default 0,
  failed int not null default 0, syncs int not null default 0
);

-- ---------- helpers ----------
create function media.today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'utc')::date $$;
create function media.lock() returns void language sql set search_path = '' as $$ select pg_advisory_xact_lock(hashtextextended('media', 10)) $$;

create function media.count(p_user uuid, p_up int, p_up_bytes bigint, p_down int, p_down_bytes bigint, p_failed int, p_syncs int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into media.usage values (p_user, media.today(), p_up, p_up_bytes, p_down, p_down_bytes, p_failed, p_syncs)
  on conflict (user_id, day) do update set up_files = media.usage.up_files + p_up, up_bytes = media.usage.up_bytes + p_up_bytes,
    down_files = media.usage.down_files + p_down, down_bytes = media.usage.down_bytes + p_down_bytes, failed = media.usage.failed + p_failed, syncs = media.usage.syncs + p_syncs;
  insert into media.totals values (media.today(), p_up, p_up_bytes, p_down, p_down_bytes, p_failed, p_syncs)
  on conflict (day) do update set up_files = media.totals.up_files + p_up, up_bytes = media.totals.up_bytes + p_up_bytes,
    down_files = media.totals.down_files + p_down, down_bytes = media.totals.down_bytes + p_down_bytes, failed = media.totals.failed + p_failed, syncs = media.totals.syncs + p_syncs;
end $$;

-- An allowance is what may be occupied at any moment. It does not reset every month. A package counts only next to a plan.
create function media.quota(p_user uuid) returns table (key text, included bigint, extra bigint) language sql stable security definer set search_path = '' as $$
  select k.key, coalesce(e.bytes, 0), case when s.plan_id is null then 0 else coalesce((select sum(p.bytes) from media.package_orders o join media.packages p on p.id = o.package_id
      where o.user_id = p_user and o.ends_at > now()), 0)::bigint end
  from (select 1) one
    left join public.subscriptions s on s.user_id = p_user
    left join public.discovery_passes d on d.user_id = p_user and d.expires_at > now()
    cross join lateral (select coalesce(s.plan_id, case when d.user_id is not null then 'discovery' else 'none' end) as key) k
    left join media.entitlements e on e.key = k.key
$$;
-- Everything that occupies space: ready photographs and reservations.
create function media.used(p_user uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(f.bytes), 0)::bigint from media.files f join media.assets a on a.id = f.asset_id where a.user_id = p_user
$$;
-- The larger of our own list and what the provider really holds.
create function media.occupied() returns bigint language sql stable security definer set search_path = '' as $$
  select greatest((select coalesce(sum(bytes), 0) from media.files) + (select coalesce(sum(bytes), 0) from media.trash),
    (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects) + (select coalesce(sum(f.bytes), 0) from media.files f join media.assets a on a.id = f.asset_id where a.status = 'reserved'))::bigint
$$;
-- Monthly cost of holding that many bytes at the active provider, above its free part.
create function media.projected_micro(p_bytes bigint) returns bigint language sql stable security definer set search_path = '' as $$
  select ceil(greatest(0, p_bytes - free_bytes) * storage_micro_per_gb / 1000000000.0)::bigint from media.providers where enabled
$$;

create function media.to_trash() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into media.trash (object, bytes) values (old.id, old.bytes) on conflict do nothing;
  return old;
end $$;
create trigger to_trash after delete on media.files for each row execute function media.to_trash();

create function media.drop(p_ids uuid[]) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from media.files where asset_id = any (p_ids);
  update media.assets set status = 'deleted', ref = '', sha256 = '', width = 0, height = 0, reserved_until = null, version = version + 1, seq = nextval('media.seq')
    where id = any (p_ids) and status <> 'deleted';
end $$;

-- Photographs follow their item or listing. This also covers wiping the cloud collection.
create function media.follow_item() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or new.deleted then
    perform media.drop(array(select id from media.assets where user_id = old.user_id and module = 'vault' and ref = old.id and status <> 'deleted'));
  end if;
  return null;
end $$;
create trigger media_follow after delete or update of deleted on public.vault_items for each row execute function media.follow_item();
create function media.follow_listing() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform media.drop(array(select id from media.assets where module = 'market' and ref = old.id::text and status <> 'deleted'));
  return null;
end $$;
create trigger media_follow after delete on market.listings for each row execute function media.follow_listing();

-- Late reservations are released, and objects nobody knows go to the list for erasing.
create function media.tidy() returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from media.assets where status = 'reserved' and reserved_until < now();
  insert into media.trash (object, bytes)
    select o.name::uuid, coalesce((o.metadata->>'size')::bigint, 0) from storage.objects o
    where o.bucket_id = 'media' and o.created_at < now() - interval '30 minutes' and o.name ~ '^[0-9a-f-]{36}$'
      and not exists (select 1 from media.files f where f.id::text = o.name)
  on conflict do nothing;
end $$;

-- Who may see a photograph: its owner; in the marketplace, members who can see the published listing, and the administrator who reviews it.
create function media.visible(p_asset media.assets) returns boolean language sql stable security definer set search_path = '' as $$
  select p_asset.status = 'stored' and (p_asset.user_id = auth.uid() or (p_asset.module = 'market' and exists (
    select 1 from market.listings l where l.id::text = p_asset.ref and (
      (l.status = 'published' and (select is_open from market.settings) and exists (select 1 from market.sellers where user_id = auth.uid())
        and not market.barred(auth.uid(), l.seller_id))
      or (l.status in ('review', 'published') and coalesce(auth.jwt() ->> 'aal', '') = 'aal2' and exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin'))))))
$$;

-- ---------- called by the server function with the member's own token ----------
-- The first question of every upload, before the bytes are read.
create function public.media_begin() returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user(); u media.usage; s media.settings;
begin
  select * into s from media.settings;
  if not s.uploads_open then raise exception 'uploads_closed' using errcode = '42501'; end if;
  if not public.has_consent(v, 'cloud_storage') then raise exception 'consent_required' using errcode = '42501'; end if;
  select * into u from media.usage where user_id = v and day = media.today();
  if coalesce(u.up_files, 0) + coalesce(u.failed, 0) >= s.user_day_files then raise exception 'upload_limit' using errcode = '54000'; end if;
  return v;
end $$;

-- Permission for one download. The answer names a private object that only the server function can read.
create function public.media_open(p_id uuid, p_kind text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user(); a media.assets; f media.files; s media.settings;
begin
  select * into s from media.settings;
  if not s.sync_open then raise exception 'media_sync_closed' using errcode = '42501'; end if;
  select * into a from media.assets where id = p_id;
  if a.id is not null and media.visible(a) then
    -- Others never receive the high-detail copy.
    select * into f from media.files where asset_id = a.id and kind = p_kind and (kind <> 'high' or a.user_id = v);
  end if;
  if f.id is null then raise exception 'unknown_photo' using errcode = 'P0002'; end if;
  perform media.lock();
  if coalesce((select down_bytes from media.usage where user_id = v and day = media.today()), 0) + f.bytes > s.user_day_download_bytes then raise exception 'download_limit' using errcode = '54000'; end if;
  if (select coalesce(sum(down_bytes), 0) from media.totals where day >= date_trunc('month', media.today())) + f.bytes > s.global_month_download_bytes then raise exception 'platform_limit' using errcode = '54000'; end if;
  perform media.count(v, 0, 0, 1, f.bytes, 0, 0);
  return jsonb_build_object('object', f.id, 'mime', f.mime, 'bytes', f.bytes);
end $$;

-- ---------- called only by the server function with the server key ----------
-- p.files carries the sizes that the server measured. One lock for the platform: parallel uploads cannot pass the limits together.
create function public.media_reserve(p_user uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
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

-- The sizes are read from the provider's own list, never from the caller.
-- p_object: the main object of the reservation that the caller holds. A newer try for the same photograph is left alone.
create function public.media_finalize(p_user uuid, p_id uuid, p_object uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a media.assets;
begin
  perform media.lock();
  select * into a from media.assets where id = p_id and user_id = p_user;
  if a.status = 'stored' then return jsonb_build_object('ok', true, 'id', a.id); end if;
  if not exists (select 1 from media.files where id = p_object and asset_id = a.id) then return jsonb_build_object('ok', false, 'reason', 'upload_failed'); end if;
  if a.status <> 'reserved' or exists (select 1 from media.files f where f.asset_id = a.id
      and not exists (select 1 from storage.objects o where o.bucket_id = 'media' and o.name = f.id::text and (o.metadata->>'size')::bigint = f.bytes)) then
    delete from media.assets where id = a.id;
    perform media.count(p_user, 0, 0, 0, 0, 1, 0);
    return jsonb_build_object('ok', false, 'reason', 'upload_failed');
  end if;
  if a.module = 'profile' then perform media.drop(array(select id from media.assets where user_id = p_user and module = 'profile' and status = 'stored')); end if;
  update media.assets set status = 'stored', reserved_until = null, seq = nextval('media.seq') where id = a.id;
  if a.module = 'market' then -- new photographs are reviewed like new text
    update market.listings set status = case when status = 'published' then 'review' else status end, version = version + 1, updated_at = now() where id::text = a.ref;
    update market.offers set status = 'declined' where listing_id::text = a.ref and status = 'open';
  end if;
  return jsonb_build_object('ok', true, 'id', a.id);
end $$;
create function public.media_fail(p_user uuid, p_object uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform media.lock();
  delete from media.assets where user_id = p_user and status = 'reserved' and id = (select asset_id from media.files where id = p_object);
  perform media.count(p_user, 0, 0, 0, 0, 1, 0);
end $$;
create function public.media_trash() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform media.lock(); perform media.tidy();
  return coalesce((select jsonb_agg(object) from (select object from media.trash order by at limit 100) x), '[]'::jsonb);
end $$;
-- Lets a signed-in device ask for the erasing, also right after it deleted its account.
create function public.media_ping() returns boolean language sql stable set search_path = '' as $$ select auth.uid() is not null $$;
create function public.media_erased(p_objects uuid[]) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform media.lock();
  delete from media.trash t where object = any (p_objects) and not exists (select 1 from storage.objects o where o.bucket_id = 'media' and o.name = t.object::text);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- member ----------
create function public.media_changes(p_since bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user(); s media.settings;
begin
  select * into s from media.settings;
  if not s.sync_open then raise exception 'media_sync_closed' using errcode = '42501'; end if;
  perform media.lock(); -- a change that is still being written is not skipped
  if coalesce((select syncs from media.usage where user_id = v and day = media.today()), 0) >= s.user_day_syncs then raise exception 'rate_limited' using errcode = '54000'; end if;
  perform media.count(v, 0, 0, 0, 0, 0, 1);
  return (with page as (select * from media.assets where user_id = v and status <> 'reserved' and seq > coalesce(p_since, 0) order by seq limit 500)
    select jsonb_build_object('seq', coalesce(max(seq), p_since, 0), 'more', count(*) = 500, 'assets', coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'deleted', status = 'deleted', 'module', module, 'ref', ref, 'role', role, 'version', version, 'width', width, 'height', height, 'sha256', sha256, 'at', created_at,
      'files', (select coalesce(jsonb_object_agg(kind, bytes), '{}'::jsonb) from media.files f where f.asset_id = page.id)) order by seq), '[]'::jsonb)) from page);
end $$;

-- Deleting always works: with closed switches, a full allowance or a suspended account.
create function public.media_remove(p_ids uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  if coalesce(cardinality(p_ids), 0) not between 1 and 500 then raise exception 'invalid_photo' using errcode = '22023'; end if;
  perform media.lock();
  perform media.drop(array(select id from media.assets where user_id = v and id = any (p_ids)));
end $$;
create function public.media_drop_high(p_ids uuid[]) returns bigint language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user(); ids uuid[]; freed bigint;
begin
  if coalesce(cardinality(p_ids), 0) not between 1 and 500 then raise exception 'invalid_photo' using errcode = '22023'; end if;
  perform media.lock();
  with gone as (delete from media.files f using media.assets a where a.id = f.asset_id and a.user_id = v and a.status = 'stored' and a.id = any (p_ids) and f.kind = 'high' returning f.asset_id, f.bytes)
    select array_agg(asset_id), coalesce(sum(bytes), 0) into ids, freed from gone;
  update media.assets set version = version + 1, seq = nextval('media.seq') where id = any (ids);
  return freed;
end $$;
-- Two devices that change the same photograph: the second one is told, and nothing is lost.
create function public.media_set_role(p_id uuid, p_version int, p_role text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user(); a media.assets;
begin
  perform media.lock();
  select * into a from media.assets where id = p_id and user_id = v and status = 'stored' and module <> 'profile';
  if a.id is null then raise exception 'unknown_photo' using errcode = 'P0002'; end if;
  if a.version is distinct from p_version then raise exception 'photo_changed' using errcode = '22023'; end if;
  if p_role is null or p_role not in ('front', 'reverse', 'edge', 'certificate', 'detail') then raise exception 'invalid_photo' using errcode = '22023'; end if;
  update media.assets set role = p_role, version = version + 1, seq = nextval('media.seq') where id = a.id;
end $$;

-- Photographs of listings that this member may see.
create function public.media_listings(p_listings uuid[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_user();
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'ref', a.ref, 'role', a.role, 'width', a.width, 'height', a.height) order by a.created_at)
    from media.assets a where a.module = 'market' and a.ref = any (select x::text from unnest(p_listings) x limit 300) and media.visible(a)), '[]'::jsonb);
end $$;

create function public.media_storage() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.require_user(); q record; s media.settings;
begin
  select * into q from media.quota(v); select * into s from media.settings;
  return (with mine as (select a.id, a.module, a.ref, a.role, a.sha256, a.created_at, a.status, i.category, f.bytes, f.high
      from media.assets a left join public.vault_items i on a.module = 'vault' and i.user_id = v and i.id = a.ref
        cross join lateral (select coalesce(sum(bytes), 0)::bigint as bytes, coalesce(sum(bytes) filter (where kind = 'high'), 0)::bigint as high from media.files where asset_id = a.id) f
      where a.user_id = v and a.status <> 'deleted')
    select jsonb_build_object('plan', q.key, 'included', q.included, 'extra', q.extra, 'used', media.used(v),
      'reserved', (select coalesce(sum(bytes), 0) from mine where status = 'reserved'),
      'photos', (select count(*) from mine where status = 'stored'),
      'high_bytes', (select coalesce(sum(high), 0) from mine),
      'modules', coalesce((select jsonb_agg(to_jsonb(x) order by x.bytes desc) from (select module, count(*) as photos, sum(bytes) as bytes from mine group by module) x), '[]'::jsonb),
      'categories', coalesce((select jsonb_agg(to_jsonb(x) order by x.bytes desc) from (select category, count(*) as photos, sum(bytes) as bytes from mine where category is not null group by category) x), '[]'::jsonb),
      'largest', coalesce((select jsonb_agg(to_jsonb(x) order by x.bytes desc) from (select id, module, ref, role, bytes, high from mine where status = 'stored' order by bytes desc limit 10) x), '[]'::jsonb),
      'duplicates', coalesce((select jsonb_agg(x.ids) from (select jsonb_agg(jsonb_build_object('id', id, 'module', module, 'ref', ref, 'bytes', bytes) order by created_at) as ids
        from mine where status = 'stored' group by sha256 having count(*) > 1 limit 50) x), '[]'::jsonb),
      -- Permits wait in the database for the administrator's decision and are then erased. They do not use the allowance.
      'permits', (select jsonb_build_object('files', count(*), 'bytes', coalesce(sum(length(d.content)), 0)) from market.documents d join market.listings l on l.id = d.listing_id where l.seller_id = v),
      'packages', (select jsonb_agg(to_jsonb(p) order by p.bytes) from media.packages p),
      'orders', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'package', o.package_id, 'period', o.period, 'price_cents', o.price_cents, 'agreed_at', o.agreed_at, 'ends_at', o.ends_at,
        'cancelled', o.cancelled_at is not null, 'active', o.ends_at > now()) order by o.agreed_at desc) from (select * from media.package_orders where user_id = v order by agreed_at desc limit 20) o), '[]'::jsonb),
      'open', jsonb_build_object('uploads', s.uploads_open, 'sync', s.sync_open, 'packages', s.packages_open)));
end $$;

-- A simulated purchase. The member agrees every time; nothing renews and nothing is charged.
create function public.media_order(p_package text, p_period text, p_agree boolean, p_replaces uuid default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user(); k media.packages; result uuid;
begin
  if not (select packages_open from media.settings) then raise exception 'packages_closed' using errcode = '42501'; end if;
  if p_agree is not true then raise exception 'agreement_required' using errcode = '22023'; end if;
  select * into k from media.packages where id = p_package;
  if k.id is null or p_period is null or p_period not in ('month', 'year') then raise exception 'invalid_package' using errcode = '22023'; end if;
  perform media.lock();
  if not exists (select 1 from public.subscriptions where user_id = v) then raise exception 'plan_required' using errcode = '42501'; end if;
  if p_replaces is not null then
    update media.package_orders set ends_at = now(), cancelled_at = coalesce(cancelled_at, now()) where id = p_replaces and user_id = v and ends_at > now();
    if not found then raise exception 'invalid_package' using errcode = '22023'; end if;
  end if;
  if (select count(*) from media.package_orders where user_id = v and ends_at > now()) >= 3
     or (select count(*) from media.package_orders where user_id = v and agreed_at > now() - interval '1 day') >= 20 then raise exception 'package_limit' using errcode = '54000'; end if;
  insert into media.package_orders (user_id, package_id, period, price_cents, ends_at)
    values (v, k.id, p_period, case p_period when 'month' then k.monthly_cents else k.annual_cents end, now() + case p_period when 'month' then interval '1 month' else interval '1 year' end) returning id into result;
  insert into audit.log (actor_id, action, target_id, detail) values (v, 'storage_package', v, jsonb_build_object('package', k.id, 'period', p_period, 'simulated', true));
  return result;
end $$;
create function public.media_cancel_order(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  update media.package_orders set cancelled_at = now() where id = p_id and user_id = v and cancelled_at is null and ends_at > now(); -- stays until the end of the period
  if not found then raise exception 'invalid_package' using errcode = '22023'; end if;
end $$;

-- ---------- administrator: numbers only, never a private photograph or what it shows ----------
create function public.admin_media() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return jsonb_build_object('settings', (select to_jsonb(s) - 'id' from media.settings s),
    'occupied', media.occupied(), 'provider_bytes', (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects),
    'waiting_erase', (select jsonb_build_object('files', count(*), 'bytes', coalesce(sum(bytes), 0)) from media.trash),
    'reserved', (select coalesce(sum(f.bytes), 0) from media.files f join media.assets a on a.id = f.asset_id where a.status = 'reserved'),
    'missing', (select count(*) from media.files f join media.assets a on a.id = f.asset_id where a.status = 'stored' and not exists (select 1 from storage.objects o where o.bucket_id = 'media' and o.name = f.id::text)),
    'unknown', (select count(*) from storage.objects o where not exists (select 1 from media.files f where f.id::text = o.name) and not exists (select 1 from media.trash t where t.object::text = o.name)),
    'providers', (select jsonb_agg(to_jsonb(p) order by p.enabled desc) from media.providers p),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'plan', q.key, 'included', q.included, 'extra', q.extra, 'used', media.used(p.id),
        'photos', (select count(*) from media.assets a where a.user_id = p.id and a.status = 'stored')) order by media.used(p.id) desc) from public.profiles p cross join lateral media.quota(p.id) q), '[]'::jsonb),
    'plans', (select jsonb_agg(jsonb_build_object('id', e.key, 'bytes', e.bytes, 'monthly_cents', p.monthly_cents) order by e.bytes) from media.entitlements e left join public.plans p on p.id = e.key),
    'packages', (select jsonb_agg(to_jsonb(k) order by k.bytes) from media.packages k),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'user', o.user_id, 'package', o.package_id, 'period', o.period, 'price_cents', o.price_cents, 'ends_at', o.ends_at) order by o.agreed_at desc)
        from media.package_orders o where o.ends_at > now()), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(to_jsonb(t) order by t.day desc) from (select * from media.totals order by day desc limit 31) t), '[]'::jsonb));
end $$;
create function public.admin_media_settings(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin(); s media.settings;
begin
  select * into s from media.settings;
  if jsonb_typeof(p) is distinct from 'object' or p = '{}'::jsonb or exists (select 1 from jsonb_object_keys(p) k where k = 'id' or not to_jsonb(s) ? k) then raise exception 'invalid_setting' using errcode = '22023'; end if;
  begin
    s := jsonb_populate_record(s, p);
    delete from media.settings where id = 1; insert into media.settings select s.*;
  exception when others then raise exception 'invalid_setting' using errcode = '22023'; end;
  insert into audit.log (actor_id, action, detail) values (a, 'media_settings', p);
end $$;
-- p_package null: simulate the expiry of every active package.
create function public.admin_media_package(p_user uuid, p_package text) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin();
begin
  if not exists (select 1 from public.profiles where id = p_user) or (p_package is not null and not exists (select 1 from media.packages where id = p_package)) then raise exception 'invalid_package' using errcode = '22023'; end if;
  if p_package is null then update media.package_orders set ends_at = now(), cancelled_at = coalesce(cancelled_at, now()) where user_id = p_user and ends_at > now();
  else insert into media.package_orders (user_id, package_id, period, price_cents, ends_at) values (p_user, p_package, 'month', 0, now() + interval '1 month'); end if;
  insert into audit.log (actor_id, action, target_id, detail) values (a, 'media_package', p_user, jsonb_build_object('package', p_package));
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
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'module', a.module, 'ref', a.ref, 'role', a.role, 'width', a.width, 'height', a.height, 'at', a.created_at,
      'files', (select jsonb_object_agg(kind, bytes) from media.files f where f.asset_id = a.id)) order by a.created_at) from media.assets a where a.user_id = v and a.status = 'stored'), '[]'::jsonb),
    'storage_packages', coalesce((select jsonb_agg(to_jsonb(o) - 'user_id' order by o.agreed_at) from media.package_orders o where o.user_id = v), '[]'::jsonb),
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

-- ---------- rights ----------
do $$
declare f text; t text;
begin
  for t in select tablename from pg_tables where schemaname = 'media' loop
    execute format('alter table media.%I enable row level security', t);
    execute format('revoke all on media.%I from public, anon, authenticated, service_role', t);
  end loop;
  revoke execute on all functions in schema media from public, anon, authenticated, service_role;
  foreach f in array array['media_begin()', 'media_ping()', 'media_open(uuid,text)', 'media_changes(bigint)', 'media_remove(uuid[])', 'media_drop_high(uuid[])', 'media_set_role(uuid,integer,text)',
    'media_listings(uuid[])', 'media_storage()', 'media_order(text,text,boolean,uuid)', 'media_cancel_order(uuid)', 'admin_media()', 'admin_media_settings(jsonb)', 'admin_media_package(uuid,text)', 'export_my_data()'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon, authenticated, service_role';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  foreach f in array array['media_reserve(uuid,jsonb)', 'media_finalize(uuid,uuid,uuid)', 'media_fail(uuid,uuid)', 'media_trash()', 'media_erased(uuid[])'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
