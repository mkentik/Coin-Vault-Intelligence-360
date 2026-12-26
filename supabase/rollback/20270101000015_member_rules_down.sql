-- Undo migration 15. The reasons of suspensions and the details of the person responsible are lost: copy them first.
-- Publish the earlier version of the site first. The extension pg_cron stays, because another job may use it.
select cron.unschedule('collectvista-clean');
drop function access.clean(), public.service_info(), public.admin_service_info(jsonb), public.admin_set_suspended(uuid, boolean, text);
drop table access.service;
alter table public.profiles drop column suspended_reason;
create function public.admin_set_suspended(p_user uuid, p_suspended boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin();
begin
  if p_user = a then raise exception 'not_on_yourself' using errcode = '22023'; end if;
  update public.profiles set suspended = p_suspended where id = p_user;
  if not found then raise exception 'unknown_user' using errcode = '22023'; end if;
  insert into audit.log (actor_id, action, target_id, detail) values (a, 'set_suspended', p_user, jsonb_build_object('suspended', p_suspended));
end $$;
revoke execute on function public.admin_set_suspended(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_suspended(uuid, boolean) to authenticated;
