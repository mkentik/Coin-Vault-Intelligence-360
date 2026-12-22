-- An account that has a verified second factor gets nothing with a password-only session.
create function public.session_is_strong() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified')
$$;
revoke all on function public.session_is_strong() from public, anon;
grant execute on function public.session_is_strong() to authenticated; -- used by the policies below

-- Every user function goes through require_user().
create or replace function public.require_user() returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if not public.session_is_strong() then raise exception 'mfa_required' using errcode = '42501'; end if;
  return auth.uid();
end $$;

-- Direct table reads (and the profile update) follow the same rule.
do $$
declare t text;
begin
  foreach t in array array['profiles','user_roles','consents','vault_items','subscriptions','credit_ledger','discovery_passes'] loop
    execute format('create policy second_factor on public.%I as restrictive for all to authenticated using ((select public.session_is_strong()))', t);
  end loop;
end $$;
