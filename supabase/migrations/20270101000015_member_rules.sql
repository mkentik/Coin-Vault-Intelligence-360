-- What the final terms promise to members: who is responsible, a notice on the site, the reason of a suspension,
-- and an action log that is really deleted after 12 months.

-- ---------- who is responsible, and a notice for everyone ----------
-- The administrator types these in the panel. They never enter the public code repository.
create table access.service (
  id integer primary key default 1 check (id = 1),
  name text not null check (length(name) between 3 and 120),
  address text not null check (length(address) between 5 and 200),
  contact text not null check (length(contact) between 6 and 254),
  data_contact text not null check (length(data_contact) between 6 and 254),
  notice_el text not null default '' check (length(notice_el) <= 500),
  notice_en text not null default '' check (length(notice_en) <= 500),
  updated_at timestamptz not null default now(),
  check ((notice_el = '') = (notice_en = ''))
);
alter table access.service enable row level security;

-- Public on purpose: the terms and the privacy policy show it before anyone has an account.
create function public.service_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(s) - 'id' from access.service s
$$;
create function public.admin_service_info(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin(); f text; mail constant text := '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$'; v jsonb := '{}';
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'invalid_details' using errcode = '22023'; end if;
  foreach f in array array['name', 'address', 'contact', 'data_contact', 'notice_el', 'notice_en'] loop v := v || jsonb_build_object(f, btrim(coalesce(p ->> f, ''))); end loop;
  if v ->> 'contact' !~ mail or v ->> 'data_contact' !~ mail then raise exception 'invalid_email' using errcode = '22023'; end if;
  begin
    insert into access.service (name, address, contact, data_contact, notice_el, notice_en)
      values (v ->> 'name', v ->> 'address', v ->> 'contact', v ->> 'data_contact', v ->> 'notice_el', v ->> 'notice_en')
      on conflict (id) do update set name = excluded.name, address = excluded.address, contact = excluded.contact, data_contact = excluded.data_contact,
        notice_el = excluded.notice_el, notice_en = excluded.notice_en, updated_at = now();
  exception when check_violation then raise exception 'invalid_details' using errcode = '22023'; end;
  insert into audit.log (actor_id, action) values (a, 'service_info');
end $$;

-- ---------- a suspension always has a reason, and the member reads it ----------
alter table public.profiles add column suspended_reason text not null default '' check (length(suspended_reason) <= 500);
drop function public.admin_set_suspended(uuid, boolean);
create function public.admin_set_suspended(p_user uuid, p_suspended boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin(); r text := btrim(coalesce(p_reason, ''));
begin
  if p_user = a then raise exception 'not_on_yourself' using errcode = '22023'; end if;
  if p_suspended is null or (p_suspended and length(r) not between 5 and 500) then raise exception 'reason_required' using errcode = '22023'; end if;
  update public.profiles set suspended = p_suspended, suspended_reason = case when p_suspended then r else '' end where id = p_user;
  if not found then raise exception 'unknown_user' using errcode = '22023'; end if;
  insert into audit.log (actor_id, action, target_id, detail) values (a, 'set_suspended', p_user, jsonb_build_object('suspended', p_suspended)); -- not the reason
end $$;

-- ---------- deletion on time, every night ----------
create extension if not exists pg_cron with schema pg_catalog;
create function access.clean() returns void language sql security definer set search_path = '' as $$
  delete from audit.log where at < now() - interval '12 months';
  delete from access.links where expires_at <= now();
  delete from cron.job_run_details where end_time < now() - interval '30 days';
$$;
select cron.schedule('collectvista-clean', '17 3 * * *', 'select access.clean()');

revoke execute on function access.clean(), public.service_info(), public.admin_service_info(jsonb), public.admin_set_suspended(uuid, boolean, text) from public, anon, authenticated, service_role;
grant execute on function public.service_info() to anon, authenticated;
grant execute on function public.admin_service_info(jsonb), public.admin_set_suspended(uuid, boolean, text) to authenticated;
