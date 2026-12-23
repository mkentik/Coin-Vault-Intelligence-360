-- Hybrid storage: thumbnails live in the cloud, normal photographs on the device, larger copies in the cloud only while there is room.
-- Verified on 2026-12-23 in the provider's documentation: the free plan has 1 GB of storage and 5 GB of traffic a month FOR THE WHOLE ORGANISATION
-- (all projects and buckets together), and 500 MB of database for each project. Nothing here deletes a photograph or can cost money.
--
-- The numbers. 1 MB = 1,000,000 bytes.
--   950 MB  absolute block: files, unfinished uploads, files waiting to be erased, other buckets and other projects together
--   900 MB  above it only thumbnails enter
--   800 MB  notice to the administrator
--   1,000 places x 0.6 MB (20 thumbnails of 30 KB) = 600 MB are always kept free for thumbnails.
--   The other 300 MB are shared: larger copies and thumbnails above each member's 0.6 MB. The last 50 MB take thumbnails only.
alter table media.settings
  drop constraint settings_global_cap_bytes_check,
  add constraint settings_global_cap_bytes_check check (global_cap_bytes between 0 and 950000000),
  alter column global_cap_bytes set default 950000000,
  alter column community_reserved_bytes set default 600000,
  drop column community_pool_bytes,
  add column notice_bytes bigint not null default 800000000 check (notice_bytes between 0 and 800000000),
  add column restrict_bytes bigint not null default 900000000 check (restrict_bytes between 0 and 900000000),
  add column target_accounts int not null default 1000 check (target_accounts between 1 and 1000), -- the space is planned for so many
  add column other_projects_bytes bigint not null default 1000000 check (other_projects_bytes between 0 and 1000000000); -- typed by the administrator: this database cannot see other projects
update media.settings set global_cap_bytes = 950000000, community_reserved_bytes = 600000;
alter table media.settings add constraint thumbnails_fit check (target_accounts * community_reserved_bytes <= 900000000),
  add constraint pilot_within_target check (community_accounts <= target_accounts); -- community_accounts stays at 100: it grows step by step

-- ---------- counters instead of adding up every file ----------
alter table media.files add column user_id uuid, add column reserved_until timestamptz, -- the bytes have not been confirmed yet
  add column sha256 text; -- how the same photograph is recognised, whichever copies a device sends
update media.files f set user_id = a.user_id, reserved_until = case when a.status = 'reserved' then a.reserved_until end, sha256 = case when f.kind = 'hd' then a.sha256 end from media.assets a where a.id = f.asset_id;
alter table media.files alter column user_id set not null;
create index on media.files (user_id, sha256);
create index on media.files (reserved_until) where reserved_until is not null;
alter table media.assets add column wiped boolean not null default false; -- the whole cloud copy was removed: devices keep their own files
alter table media.usage add column sync_bytes bigint not null default 0;
alter table media.totals add column sync_bytes bigint not null default 0;

create table media.space (
  user_id uuid primary key references auth.users(id) on delete cascade,
  thumb_bytes bigint not null default 0 check (thumb_bytes >= 0), full_bytes bigint not null default 0 check (full_bytes >= 0)
);
insert into media.space select user_id, coalesce(sum(bytes) filter (where kind = 'thumb'), 0), coalesce(sum(bytes) filter (where kind <> 'thumb'), 0) from media.files group by user_id;
-- drift: what the provider holds and our own list does not know, such as another bucket.
create table media.provider_state (id int primary key default 1 check (id = 1), drift bigint not null default 0, checked_at timestamptz not null default '-infinity', level text not null default 'open');
insert into media.provider_state default values;
create table media.alerts (id bigint generated always as identity primary key, at timestamptz not null default now(), level text not null check (level in ('open', 'notice', 'restricted', 'blocked')), bytes bigint not null);

create function media.file_owner() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select user_id into new.user_id from media.assets where id = new.asset_id; return new;
end $$;
create trigger file_owner before insert on media.files for each row execute function media.file_owner();
create function media.count_space() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then -- an erased account has no row any more
    update media.space set thumb_bytes = thumb_bytes - case when old.kind = 'thumb' then old.bytes else 0 end, full_bytes = full_bytes - case when old.kind <> 'thumb' then old.bytes else 0 end where user_id = old.user_id;
  end if;
  if tg_op <> 'DELETE' then
    insert into media.space as x values (new.user_id, case when new.kind = 'thumb' then new.bytes else 0 end, case when new.kind <> 'thumb' then new.bytes else 0 end)
    on conflict (user_id) do update set thumb_bytes = x.thumb_bytes + excluded.thumb_bytes, full_bytes = x.full_bytes + excluded.full_bytes;
  end if;
  return null;
end $$;
create trigger count_space after insert or delete or update of bytes, kind on media.files for each row execute function media.count_space();

-- ---------- how much is occupied ----------
create function media.own_bytes() returns bigint language sql stable security definer set search_path = '' as $$
  select ((select coalesce(sum(thumb_bytes + full_bytes), 0) from media.space) + (select coalesce(sum(bytes), 0) from media.trash))::bigint
$$;
create or replace function media.used(p_user uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce((select thumb_bytes + full_bytes from media.space where user_id = p_user), 0)::bigint
$$;
-- Every bucket of this project, with the parts of unfinished uploads.
create function media.provider_bytes() returns bigint language sql stable security definer set search_path = '' as $$
  select ((select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects) + (select coalesce(sum(in_progress_size), 0) from storage.s3_multipart_uploads))::bigint
$$;
create or replace function media.occupied() returns bigint language sql stable security definer set search_path = '' as $$
  select (media.own_bytes() + p.drift + s.other_projects_bytes)::bigint from media.provider_state p, media.settings s
$$;
-- Everything except the part of each member that is kept for thumbnails.
create function media.shared() returns bigint language sql stable security definer set search_path = '' as $$
  select (media.occupied() - coalesce((select sum(least(x.thumb_bytes, s.community_reserved_bytes)) from media.space x), 0))::bigint from media.settings s
$$;
create function media.held() returns bigint language sql stable security definer set search_path = '' as $$
  select greatest(s.target_accounts, (select count(*) from public.profiles)) * s.community_reserved_bytes from media.settings s
$$;
create function media.level() returns text language sql stable security definer set search_path = '' as $$
  select case when o + 30000 > s.global_cap_bytes then 'blocked' when o >= s.restrict_bytes then 'restricted' when o >= s.notice_bytes then 'notice' else 'open' end from media.settings s, media.occupied() o
$$;
-- One line for every change of level. The caller holds the lock.
create function media.note_level() returns void language plpgsql security definer set search_path = '' as $$
declare l text := media.level();
begin
  update media.provider_state set level = l where id = 1 and level <> l;
  if found then insert into media.alerts (level, bytes) values (l, media.occupied()); end if;
end $$;
-- Compares our counters with the provider. Reading every object is slow, so it happens every five minutes, and at every reservation from 800 MB up.
create function media.check_provider(p_force boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare late boolean := p_force or (select checked_at < now() - interval '5 minutes' from media.provider_state); near boolean;
begin
  if late then
    insert into media.trash (object, bytes)
      select o.name::uuid, coalesce((o.metadata->>'size')::bigint, 0) from storage.objects o
      where o.bucket_id = 'media' and o.created_at < now() - interval '30 minutes' and o.name ~ '^[0-9a-f-]{36}$'
        and not exists (select 1 from media.files f where f.id::text = o.name)
    on conflict do nothing;
  end if;
  select media.occupied() >= least(s.notice_bytes, s.global_cap_bytes) into near from media.settings s;
  if late or near then
    update media.provider_state set checked_at = case when late then now() else checked_at end, drift = greatest(0, media.provider_bytes() - media.own_bytes()
      + coalesce((select sum(f.bytes) from media.files f where f.reserved_until is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'media' and o.name = f.id::text)), 0)) where id = 1;
  end if;
end $$;
create or replace function media.tidy() returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from media.assets where status = 'reserved' and reserved_until < now();
  delete from media.files where reserved_until < now(); -- a larger copy that never arrived: its thumbnail stays
  perform media.check_provider();
end $$;

drop function media.room(uuid);
-- What this member can add now: another thumbnail, or a larger copy.
create function media.room(p_user uuid) returns table (thumb bigint, larger bigint) language sql stable security definer set search_path = '' as $$
  select greatest(0, least(q.included - m.used, s.global_cap_bytes - o, greatest(s.community_reserved_bytes - m.thumbs, 0) + greatest(s.global_cap_bytes - h - x, 0)))::bigint,
    greatest(0, least(q.included - m.used, least(s.restrict_bytes, s.global_cap_bytes) - greatest(o, h + x)))::bigint
  from media.settings s, media.quota(p_user) q, media.occupied() o, media.shared() x, media.held() h,
    (select media.used(p_user) as used, coalesce((select thumb_bytes from media.space where user_id = p_user), 0) as thumbs) m
$$;
create or replace function media.has_place() returns boolean language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.profiles) < s.community_accounts from media.settings s
$$;

-- ---------- reservation ----------
-- One short lock for the platform. Nothing under it reads all files, so its time does not grow with the number of members.
-- For a photograph that is already stored, the call adds only the copies that are missing.
create or replace function public.media_reserve(p_user uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s media.settings; a media.assets; q record; m media.modules; r record; twin uuid; main jsonb; list jsonb := p->'files'; small bigint; large bigint; over bigint; had bigint; until timestamptz;
  v_id uuid := (p->>'id')::uuid; v_module text := p->>'module'; v_ref text := coalesce(p->>'ref', ''); v_role text := p->>'role';
begin
  perform media.lock();
  perform media.tidy();
  select * into s from media.settings;
  if not s.uploads_open then return jsonb_build_object('ok', false, 'reason', 'uploads_closed'); end if;
  select * into a from media.assets where id = v_id;
  if a.id is not null then
    if a.user_id <> p_user or a.status = 'deleted' then return jsonb_build_object('ok', false, 'reason', 'photo_deleted'); end if;
    if a.status = 'reserved' then delete from media.assets where id = a.id; a := null; -- a new try replaces the unfinished one
    else
      delete from media.files where asset_id = a.id and reserved_until is not null;
      select jsonb_agg(f) into list from jsonb_array_elements(list) f where not exists (select 1 from media.files x where x.asset_id = a.id and x.kind = f->>'kind');
      if list is null then return jsonb_build_object('ok', true, 'state', 'stored', 'id', a.id); end if;
      v_module := a.module; v_ref := a.ref;
    end if;
  end if;
  select * into m from media.modules where id = v_module and enabled;
  select f into main from jsonb_array_elements(list) f order by array_position(array['hd', 'thumb', 'high'], f->>'kind') limit 1;
  if m.id is null or main is null
     or (a.id is null and not exists (select 1 from jsonb_array_elements(list) f where f->>'kind' = 'thumb'))
     -- the largest copy never stands without the normal one
     or (exists (select 1 from jsonb_array_elements(list) f where f->>'kind' = 'high') and main->>'kind' <> 'hd' and not exists (select 1 from media.files where asset_id = a.id and kind = 'hd'))
     or exists (select 1 from jsonb_array_elements(list) f where (f->>'bytes')::bigint > case f->>'kind' when 'thumb' then 30000 when 'hd' then 900000 when 'high' then 6000000 else 0 end)
     or (v_module = 'vault' and not exists (select 1 from public.vault_items where user_id = p_user and id = v_ref and not deleted))
     or (v_module = 'market' and not exists (select 1 from market.listings where id::text = v_ref and seller_id = p_user and status in ('draft', 'review', 'published', 'withdrawn')))
     or (a.id is null and v_module = 'profile' and (v_ref <> '' or v_role <> 'profile')) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_photo');
  end if;
  if a.id is null then
    -- The same photograph on the same item is kept once. Only the member's own photographs are compared.
    select x.id into twin from media.files f join media.assets x on x.id = f.asset_id
      where f.user_id = p_user and f.sha256 in (select e->>'sha256' from jsonb_array_elements(list) e) and f.reserved_until is null and x.module = v_module and x.ref = v_ref and x.status = 'stored' limit 1;
    if twin is not null then
      if not exists (select 1 from jsonb_array_elements(list) e where not exists (select 1 from media.files f where f.asset_id = twin and f.kind = e->>'kind')) then return jsonb_build_object('ok', true, 'state', 'stored', 'id', twin); end if;
      return public.media_reserve(p_user, p || jsonb_build_object('id', twin)); -- its larger copy is missing
    end if;
    if v_module <> 'profile' and (select count(*) from media.assets where user_id = p_user and module = v_module and ref = v_ref and status <> 'deleted') >= m.max_per_ref then
      return jsonb_build_object('ok', false, 'reason', 'photo_limit');
    end if;
  end if;
  select coalesce(sum((f->>'bytes')::bigint) filter (where f->>'kind' = 'thumb'), 0), coalesce(sum((f->>'bytes')::bigint) filter (where f->>'kind' <> 'thumb'), 0) into small, large from jsonb_array_elements(list) f;
  select * into q from media.quota(p_user);
  if q.included + q.extra = 0 then return jsonb_build_object('ok', false, 'reason', 'no_storage'); end if;
  if media.used(p_user) + small + large > q.included + q.extra then return jsonb_build_object('ok', false, 'reason', 'storage_full'); end if;
  if coalesce((select up_bytes from media.usage where user_id = p_user and day = media.today()), 0) + small + large > s.user_day_upload_bytes
     or (select coalesce(sum(up_bytes), 0) from media.usage where user_id = p_user and day >= date_trunc('month', media.today())) + small + large > s.user_month_upload_bytes then
    return jsonb_build_object('ok', false, 'reason', 'upload_limit');
  end if;
  select * into r from media.room(p_user);
  if small > r.thumb then return jsonb_build_object('ok', false, 'reason', 'platform_limit'); end if;
  if large > 0 then
    had := coalesce((select thumb_bytes from media.space where user_id = p_user), 0);
    over := greatest(had + small - s.community_reserved_bytes, 0) - greatest(had - s.community_reserved_bytes, 0); -- thumbnails that use the shared part
    if media.occupied() + small + large > least(s.restrict_bytes, s.global_cap_bytes) or media.held() + media.shared() + over + large > least(s.restrict_bytes, s.global_cap_bytes) then
      return jsonb_build_object('ok', false, 'reason', 'full_closed');
    end if;
  end if;
  if media.occupied() + small + large > s.global_cap_bytes -- the absolute block, whatever the lines above decided
     or coalesce((select up_bytes from media.totals where day = media.today()), 0) + small + large > s.global_day_upload_bytes
     or (select coalesce(sum(up_bytes), 0) from media.totals where day >= date_trunc('month', media.today())) + small + large > s.global_month_upload_bytes
     or coalesce(media.projected_micro(media.occupied() + small + large), 1) > s.spend_cap_micro then
    return jsonb_build_object('ok', false, 'reason', 'platform_limit');
  end if;
  until := now() + make_interval(mins => s.reservation_minutes);
  if a.id is null then
    insert into media.assets (id, user_id, module, ref, role, status, sha256, width, height, reserved_until)
      values (v_id, p_user, v_module, v_ref, v_role, 'reserved', main->>'sha256', (main->>'width')::int, (main->>'height')::int, until);
  end if;
  insert into media.files (asset_id, kind, mime, bytes, sha256, reserved_until) select v_id, f->>'kind', f->>'mime', (f->>'bytes')::bigint, f->>'sha256', until from jsonb_array_elements(list) f;
  perform media.count(p_user, 1, small + large, 0, 0, 0, 0);
  perform media.note_level();
  return jsonb_build_object('ok', true, 'state', 'reserved', 'id', v_id, 'files', (select jsonb_object_agg(kind, id) from media.files where asset_id = v_id and reserved_until is not null));
end $$;

-- p_object: any object of the reservation that the caller holds.
create or replace function public.media_finalize(p_user uuid, p_id uuid, p_object uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a media.assets;
begin
  perform media.lock();
  select * into a from media.assets where id = p_id and user_id = p_user;
  if a.status = 'stored' and not exists (select 1 from media.files where asset_id = a.id and reserved_until is not null) then return jsonb_build_object('ok', true, 'id', a.id); end if;
  if a.id is null or not exists (select 1 from media.files where id = p_object and asset_id = a.id and reserved_until is not null) then return jsonb_build_object('ok', false, 'reason', 'upload_failed'); end if;
  if exists (select 1 from media.files f where f.asset_id = a.id and f.reserved_until is not null
      and not exists (select 1 from storage.objects o where o.bucket_id = 'media' and o.name = f.id::text and (o.metadata->>'size')::bigint = f.bytes)) then
    if a.status = 'reserved' then delete from media.assets where id = a.id; else delete from media.files where asset_id = a.id and reserved_until is not null; end if;
    perform media.count(p_user, 0, 0, 0, 0, 1, 0);
    return jsonb_build_object('ok', false, 'reason', 'upload_failed');
  end if;
  if a.module = 'profile' and a.status = 'reserved' then perform media.drop(array(select id from media.assets where user_id = p_user and module = 'profile' and status = 'stored')); end if;
  update media.files set reserved_until = null where asset_id = a.id and reserved_until is not null;
  update media.assets set status = 'stored', reserved_until = null, seq = nextval('media.seq') where id = a.id;
  if a.module = 'market' then -- new photographs are reviewed like new text
    update market.listings set status = case when status = 'published' then 'review' else status end, version = version + 1, updated_at = now() where id::text = a.ref;
    update market.offers set status = 'declined' where listing_id::text = a.ref and status = 'open';
  end if;
  return jsonb_build_object('ok', true, 'id', a.id);
end $$;
create or replace function public.media_fail(p_user uuid, p_object uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform media.lock();
  select f.asset_id into v from media.files f where f.id = p_object and f.user_id = p_user and f.reserved_until is not null;
  delete from media.assets where id = v and status = 'reserved';
  delete from media.files where asset_id = v and reserved_until is not null;
  perform media.count(p_user, 0, 0, 0, 0, 1, 0);
end $$;
create or replace function public.media_erased(p_objects uuid[]) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform media.lock();
  delete from media.trash t where object = any (p_objects) and not exists (select 1 from storage.objects o where o.bucket_id = 'media' and o.name = t.object::text);
  get diagnostics n = row_count;
  perform media.note_level();
  return n;
end $$;

-- ---------- reading: members no longer wait for each other ----------
create or replace function public.media_open(p_id uuid, p_kind text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user(); a media.assets; f media.files; s media.settings;
begin
  select * into s from media.settings;
  if not s.sync_open then raise exception 'media_sync_closed' using errcode = '42501'; end if;
  select * into a from media.assets where id = p_id;
  if a.id is not null and media.visible(a) then
    -- Others never receive the high-detail copy.
    select * into f from media.files where asset_id = a.id and kind = p_kind and reserved_until is null and (kind <> 'high' or a.user_id = v);
  end if;
  if f.id is null then raise exception 'unknown_photo' using errcode = 'P0002'; end if;
  -- Counted first: the counter rows stay locked until the end, so two requests cannot both take the last bytes. A refusal undoes the count.
  perform media.count(v, 0, 0, 1, f.bytes, 0, 0);
  if (select down_bytes from media.usage where user_id = v and day = media.today()) > s.user_day_download_bytes then raise exception 'download_limit' using errcode = '54000'; end if;
  if (select sum(down_bytes) from media.totals where day >= date_trunc('month', media.today())) > s.global_month_download_bytes then raise exception 'platform_limit' using errcode = '54000'; end if;
  return jsonb_build_object('object', f.id, 'mime', f.mime, 'bytes', f.bytes);
end $$;
create or replace function public.media_changes(p_since bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user(); s media.settings; result jsonb; n bigint;
begin
  select * into s from media.settings;
  if not s.sync_open then raise exception 'media_sync_closed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('media', 10)); -- waits only for a change that is still being written
  perform media.count(v, 0, 0, 0, 0, 0, 1);
  if (select syncs from media.usage where user_id = v and day = media.today()) > s.user_day_syncs then raise exception 'rate_limited' using errcode = '54000'; end if;
  with page as (select * from media.assets where user_id = v and status <> 'reserved' and seq > coalesce(p_since, 0) order by seq limit 500)
    select jsonb_build_object('seq', coalesce(max(seq), p_since, 0), 'more', count(*) = 500, 'assets', coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'deleted', status = 'deleted', 'wiped', wiped, 'module', module, 'ref', ref, 'role', role, 'version', version, 'width', width, 'height', height, 'sha256', sha256, 'at', created_at,
      'files', (select coalesce(jsonb_object_agg(kind, bytes), '{}'::jsonb) from media.files f where f.asset_id = page.id and f.reserved_until is null)) order by seq), '[]'::jsonb)) into result from page;
  n := octet_length(result::text);
  update media.usage set sync_bytes = sync_bytes + n where user_id = v and day = media.today();
  update media.totals set sync_bytes = sync_bytes + n where day = media.today();
  return result;
end $$;

-- A removed row is a removed cloud copy; an item that the member deleted stays as a row marked as deleted.
create or replace function media.follow_item() returns trigger language plpgsql security definer set search_path = '' as $$
declare ids uuid[];
begin
  if tg_op = 'DELETE' or new.deleted then
    ids := array(select id from media.assets where user_id = old.user_id and module = 'vault' and ref = old.id and status <> 'deleted');
    perform media.drop(ids);
    if tg_op = 'DELETE' then update media.assets set wiped = true where id = any (ids); end if;
  end if;
  return null;
end $$;

create or replace function public.community_space() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  return (select jsonb_build_object('limit', q.included, 'reserved', s.community_reserved_bytes, 'available', r.thumb, 'available_full', r.larger, 'level', media.level())
    from media.settings s, media.quota(v) q, media.room(v) r);
end $$;

-- ---------- administrator ----------
create or replace function public.admin_community() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s media.settings; n bigint; first date := date_trunc('month', media.today())::date;
begin
  perform public.require_admin();
  select * into s from media.settings; select count(*) into n from public.profiles;
  return jsonb_build_object('accounts', n, 'account_limit', s.community_accounts, 'target', s.target_accounts, 'reserved_each', s.community_reserved_bytes,
    'places', greatest(0, s.community_accounts - n), 'over_limit', (select count(*) from media.space x, media.entitlements e where e.key = 'community' and x.thumb_bytes + x.full_bytes > e.bytes),
    'level', media.level(), 'occupied', media.occupied(), 'notice', s.notice_bytes, 'restrict', s.restrict_bytes, 'cap', s.global_cap_bytes, 'free_bytes', (select free_bytes from media.providers where enabled),
    'checked_at', (select nullif(checked_at, '-infinity') from media.provider_state),
    'parts', (select jsonb_build_object('thumb', coalesce(sum(bytes) filter (where kind = 'thumb' and reserved_until is null), 0), 'hd', coalesce(sum(bytes) filter (where kind = 'hd' and reserved_until is null), 0),
        'high', coalesce(sum(bytes) filter (where kind = 'high' and reserved_until is null), 0), 'reserved', coalesce(sum(bytes) filter (where reserved_until is not null), 0)) from media.files)
      || jsonb_build_object('trash', (select coalesce(sum(bytes), 0) from media.trash), 'other_files', (select drift from media.provider_state), 'other_projects', s.other_projects_bytes),
    'shared_used', media.shared(), 'shared_limit', greatest(0, s.restrict_bytes - media.held()),
    'buckets', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'files', x.files, 'bytes', x.bytes) order by x.bytes desc) from storage.buckets b
      cross join lateral (select count(*) as files, coalesce(sum((o.metadata->>'size')::bigint), 0) as bytes from storage.objects o where o.bucket_id = b.id) x), '[]'::jsonb),
    'month', (select jsonb_build_object('down_bytes', coalesce(sum(down_bytes), 0), 'sync_bytes', coalesce(sum(sync_bytes), 0), 'up_bytes', coalesce(sum(up_bytes), 0), 'syncs', coalesce(sum(syncs), 0),
        'failed', coalesce(sum(failed), 0), 'calls', coalesce(sum(up_files + down_files + failed), 0)) from media.totals where day >= first),
    'active_30', (select count(distinct user_id) from media.usage where day > media.today() - 30),
    'syncing_now', (select count(distinct f.asset_id) from media.files f where f.reserved_until is not null),
    'database_bytes', pg_database_size(current_database()),
    'tables', (select jsonb_agg(jsonb_build_object('name', t.name, 'bytes', t.bytes)) from (select c.oid::regclass::text as name, pg_total_relation_size(c.oid) as bytes from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
      where c.relkind = 'r' and ns.nspname in ('public', 'media', 'market', 'valuation', 'ai', 'audit', 'storage', 'auth') order by 2 desc limit 8) t),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'level', x.level, 'bytes', x.bytes) order by x.id desc) from (select * from media.alerts order by id desc limit 10) x), '[]'::jsonb));
end $$;
-- Compares with the provider at once instead of waiting for the next five minutes.
create function public.admin_media_check() returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin(); perform media.lock(); perform media.check_provider(true); perform media.note_level();
end $$;
drop function media.committed(uuid);

-- ---------- rights ----------
do $$ declare t text; begin
  foreach t in array array['space', 'provider_state', 'alerts'] loop
    execute format('alter table media.%I enable row level security', t); execute format('revoke all on media.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;
revoke execute on all functions in schema media from public, anon, authenticated, service_role;
revoke execute on function public.admin_media_check() from public, anon, authenticated, service_role;
grant execute on function public.admin_media_check() to authenticated;
select media.check_provider(true);
