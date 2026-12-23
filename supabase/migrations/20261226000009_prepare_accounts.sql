-- Step 1 before public accounts: a sync that returns only what changed, and a record of the accepted terms.
-- Registration stays closed. sync_vault is unchanged, so pages that are already open keep working.

-- p_known: {item id: version} that the device holds. It only filters the member's own rows.
-- items: rows the device does not hold in that version, plus every row it just sent or that is in conflict.
-- gone: ids the device holds that no longer exist here (the cloud copy was wiped).
create function public.sync_vault_changes(p_changes jsonb, p_known jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  if jsonb_typeof(p_known) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_known)) > 5000 then
    raise exception 'invalid_changes' using errcode = '22023';
  end if;
  r := public.sync_vault(p_changes); -- checks the account, the consent and the changes, and locks the member's rows
  return jsonb_build_object(
    'conflicts', r->'conflicts',
    'items', coalesce((select jsonb_agg(i order by n) from jsonb_array_elements(r->'items') with ordinality as x(i, n)
      where r->'conflicts' ? (i->>'id')
         or exists (select 1 from jsonb_array_elements(p_changes) c where c->>'id' = i->>'id')
         or (p_known ? (i->>'id') and p_known->>(i->>'id') is distinct from i->>'version')
         or (not p_known ? (i->>'id') and not (i->>'deleted')::boolean)), '[]'::jsonb),
    'gone', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(p_known) k
      where not exists (select 1 from jsonb_array_elements(r->'items') i where i->>'id' = k)), '[]'::jsonb));
end $$;
revoke all on function public.sync_vault_changes(jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.sync_vault_changes(jsonb, jsonb) to authenticated;

-- The sign-up form sends the version of the terms the person accepted. The server adds the time.
alter table public.consents drop constraint consents_purpose_check;
alter table public.consents add constraint consents_purpose_check check (purpose in ('cloud_storage', 'marketing_email', 'terms'));
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  if jsonb_typeof(new.raw_user_meta_data->'terms_version') = 'string' and length(new.raw_user_meta_data->>'terms_version') between 1 and 40 then
    insert into public.consents (user_id, purpose, granted, policy_version) values (new.id, 'terms', true, new.raw_user_meta_data->>'terms_version');
  end if;
  return new;
end $$;
