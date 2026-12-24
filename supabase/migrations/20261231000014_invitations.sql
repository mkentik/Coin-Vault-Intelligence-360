-- Personal links that the administrator hands over: an invitation (7 days) or a new password (24 hours).
-- Registration stays closed. No email is sent. The database keeps only the hash of a link, so nobody can read a link back from it.
create schema access;
revoke all on schema access from public, anon, authenticated, service_role;
create table access.links (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('invite', 'reset')),
  email text unique check (length(email) between 6 and 254 and email = lower(email)),
  user_id uuid unique references auth.users(id) on delete cascade,
  token_hash bytea not null unique,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  claimed_at timestamptz,
  check ((kind = 'invite') = (email is not null) and (kind = 'reset') = (user_id is not null))
);
create index links_created_by on access.links (created_by);
alter table access.links enable row level security;

create function access.hash(p_token text) returns bytea language sql immutable set search_path = '' as $$ select sha256(convert_to(coalesce(p_token, ''), 'UTF8')) $$;
create function access.new_token() returns text language sql volatile set search_path = '' as $$ select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') $$; -- 244 random bits
create function access.tidy() returns void language sql security definer set search_path = '' as $$ delete from access.links where expires_at <= now() $$;

-- ---------- administrator ----------
create function public.admin_invite(p_email text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin(); e text := lower(btrim(coalesce(p_email, ''))); t text := access.new_token(); until timestamptz := now() + interval '7 days';
begin
  if length(e) not between 6 and 254 or e !~ '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$' then raise exception 'invalid_email' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('cv-signup', 0));
  perform access.tidy();
  if exists (select 1 from auth.users where lower(email) = e) then raise exception 'already_member' using errcode = '22023'; end if;
  delete from access.links where email = e; -- a new link replaces the old one
  if (select count(*) from public.profiles) + (select count(*) from access.links where kind = 'invite') >= (select community_accounts from media.settings) then
    raise exception 'community_full' using errcode = '54000';
  end if;
  insert into access.links (kind, email, token_hash, created_by, expires_at) values ('invite', e, access.hash(t), a, until);
  insert into audit.log (actor_id, action) values (a, 'invite_created');
  return jsonb_build_object('token', t, 'expires_at', until);
end $$;

create function public.admin_reset_link(p_user uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin(); t text := access.new_token(); until timestamptz := now() + interval '24 hours';
begin
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'unknown_user' using errcode = '22023'; end if;
  if exists (select 1 from public.user_roles where user_id = p_user) then raise exception 'not_for_admin' using errcode = '22023'; end if;
  perform access.tidy();
  insert into access.links (kind, user_id, token_hash, created_by, expires_at) values ('reset', p_user, access.hash(t), a, until)
    on conflict (user_id) do update set token_hash = excluded.token_hash, created_by = a, created_at = now(), expires_at = until, claimed_at = null;
  insert into audit.log (actor_id, action, target_id) values (a, 'reset_link_created', p_user);
  return jsonb_build_object('token', t, 'expires_at', until);
end $$;

create function public.admin_invitations() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin(); perform access.tidy();
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'email', email, 'expires_at', expires_at) order by created_at) from access.links where kind = 'invite'), '[]'::jsonb);
end $$;

create function public.admin_cancel_invite(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin();
begin
  delete from access.links where id = p_id and kind = 'invite';
  if found then insert into audit.log (actor_id, action) values (a, 'invite_cancelled'); end if;
end $$;

-- ---------- the Edge Function "access" only ----------
-- Looking does not use the link up, so a preview or a reload costs nothing.
create function public.access_look(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', l.kind, 'email', coalesce(l.email, u.email)) from access.links l left join auth.users u on u.id = l.user_id
  where l.token_hash = access.hash(p_token) and l.expires_at > now()
$$;
-- One caller at a time holds a link. A claim that never finished is free again after two minutes.
create function public.access_claim(p_token text, p_kind text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare l access.links;
begin
  update access.links set claimed_at = now() where token_hash = access.hash(p_token) and kind = p_kind and expires_at > now()
    and (claimed_at is null or claimed_at < now() - interval '2 minutes') returning * into l;
  if l.id is null then return null; end if;
  return jsonb_build_object('id', l.id, 'email', coalesce(l.email, (select email from auth.users where id = l.user_id)));
end $$;
create function public.access_release(p_id uuid) returns void language sql security definer set search_path = '' as $$ update access.links set claimed_at = null where id = p_id $$;
-- The link and its email are deleted as soon as they have served.
create function public.access_finish(p_id uuid, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  delete from access.links where id = p_id returning kind into k;
  if k is not null then insert into audit.log (action, target_id) values (case k when 'invite' then 'invite_used' else 'reset_link_used' end, p_user); end if;
  perform access.tidy();
end $$;

revoke execute on all functions in schema access from public, anon, authenticated, service_role;
revoke execute on function public.admin_invite(text), public.admin_reset_link(uuid), public.admin_invitations(), public.admin_cancel_invite(uuid),
  public.access_look(text), public.access_claim(text, text), public.access_release(uuid), public.access_finish(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_invite(text), public.admin_reset_link(uuid), public.admin_invitations(), public.admin_cancel_invite(uuid) to authenticated;
grant execute on function public.access_look(text), public.access_claim(text, text), public.access_release(uuid), public.access_finish(uuid, uuid) to service_role;
