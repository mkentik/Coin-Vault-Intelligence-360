-- Returns to the structure after migration 11. No account, item or photograph is touched. Photographs with only a thumbnail in the cloud stay, and members keep their files on their devices.
-- Install the Edge Function `media` of that version too. Uploads stop until the platform holds less than the old limit of 800 MB.
begin;
drop trigger file_owner on media.files; drop trigger count_space on media.files;
drop function public.admin_media_check(); drop function media.room(uuid);
alter table media.settings drop constraint thumbnails_fit, drop constraint pilot_within_target, drop constraint settings_global_cap_bytes_check,
  drop column notice_bytes, drop column restrict_bytes, drop column target_accounts, drop column other_projects_bytes,
  add column community_pool_bytes bigint not null default 600000000 check (community_pool_bytes between 0 and 900000000), alter column community_reserved_bytes set default 5000000, alter column global_cap_bytes set default 800000000;
update media.settings set global_cap_bytes = least(global_cap_bytes, 800000000), community_reserved_bytes = 5000000;
alter table media.settings add constraint settings_global_cap_bytes_check check (global_cap_bytes between 0 and 900000000);
create or replace function media.used(p_user uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(f.bytes), 0)::bigint from media.files f join media.assets a on a.id = f.asset_id where a.user_id = p_user
$$;

create or replace function media.occupied() returns bigint language sql stable security definer set search_path = '' as $$
  select greatest((select coalesce(sum(bytes), 0) from media.files) + (select coalesce(sum(bytes), 0) from media.trash),
    (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects) + (select coalesce(sum(f.bytes), 0) from media.files f join media.assets a on a.id = f.asset_id where a.status = 'reserved'))::bigint
$$;

create or replace function media.tidy() returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from media.assets where status = 'reserved' and reserved_until < now();
  insert into media.trash (object, bytes)
    select o.name::uuid, coalesce((o.metadata->>'size')::bigint, 0) from storage.objects o
    where o.bucket_id = 'media' and o.created_at < now() - interval '30 minutes' and o.name ~ '^[0-9a-f-]{36}$'
      and not exists (select 1 from media.files f where f.id::text = o.name)
  on conflict do nothing;
end $$;

create or replace function media.committed(p_except uuid default null) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(greatest(coalesce(u.bytes, 0), s.community_reserved_bytes)), 0)::bigint
  from media.settings s cross join public.profiles p
    left join (select a.user_id, sum(f.bytes) as bytes from media.files f join media.assets a on a.id = f.asset_id group by a.user_id) u on u.user_id = p.id
  where p.id is distinct from p_except
$$;

create or replace function media.room(p_user uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select greatest(0, least(q.included - m.used, s.global_cap_bytes - media.occupied(),
    greatest(s.community_reserved_bytes - m.used, 0) + greatest(s.community_pool_bytes - media.committed(p_user) - greatest(m.used, s.community_reserved_bytes), 0)))::bigint
  from media.settings s, media.quota(p_user) q, (select media.used(p_user) as used) m
$$;

create or replace function media.has_place() returns boolean language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.profiles) < s.community_accounts and media.committed() + s.community_reserved_bytes <= s.community_pool_bytes from media.settings s
$$;

create or replace function public.media_reserve(p_user uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s media.settings; a media.assets; q record; m media.modules; fresh bigint; twin uuid; main jsonb;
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
  if fresh > media.room(p_user) then return jsonb_build_object('ok', false, 'reason', 'platform_limit'); end if;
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

create or replace function public.media_finalize(p_user uuid, p_id uuid, p_object uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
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

create or replace function public.media_fail(p_user uuid, p_object uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform media.lock();
  delete from media.assets where user_id = p_user and status = 'reserved' and id = (select asset_id from media.files where id = p_object);
  perform media.count(p_user, 0, 0, 0, 0, 1, 0);
end $$;

create or replace function public.media_erased(p_objects uuid[]) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform media.lock();
  delete from media.trash t where object = any (p_objects) and not exists (select 1 from storage.objects o where o.bucket_id = 'media' and o.name = t.object::text);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.media_open(p_id uuid, p_kind text) returns jsonb language plpgsql security definer set search_path = '' as $$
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

create or replace function public.media_changes(p_since bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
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

create or replace function media.follow_item() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or new.deleted then
    perform media.drop(array(select id from media.assets where user_id = old.user_id and module = 'vault' and ref = old.id and status <> 'deleted'));
  end if;
  return null;
end $$;

create or replace function public.community_space() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  return (select jsonb_build_object('limit', q.included, 'reserved', s.community_reserved_bytes, 'available', media.room(v)) from media.settings s, media.quota(v) q);
end $$;

create or replace function public.admin_community() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s media.settings; n bigint; c bigint := media.committed();
begin
  perform public.require_admin();
  select * into s from media.settings; select count(*) into n from public.profiles;
  return jsonb_build_object('accounts', n, 'account_limit', s.community_accounts, 'pool', s.community_pool_bytes, 'reserved_each', s.community_reserved_bytes, 'committed', c,
    'places', greatest(0, least(s.community_accounts - n, case when s.community_reserved_bytes = 0 then s.community_accounts - n else floor((s.community_pool_bytes - c)::numeric / s.community_reserved_bytes)::bigint end)),
    'over_limit', (select count(*) from public.profiles p cross join lateral media.quota(p.id) q where media.used(p.id) > q.included),
    'database_bytes', pg_database_size(current_database()));
end $$;

drop function media.check_provider(boolean); drop function media.note_level(); drop function media.level(); drop function media.held(); drop function media.shared(); drop function media.provider_bytes(); drop function media.own_bytes();
drop function media.count_space(); drop function media.file_owner();
drop table media.space; drop table media.provider_state; drop table media.alerts;
alter table media.files drop column user_id, drop column reserved_until, drop column sha256; alter table media.assets drop column wiped;
alter table media.usage drop column sync_bytes; alter table media.totals drop column sync_bytes;
revoke execute on all functions in schema media from public, anon, authenticated, service_role;
commit;
