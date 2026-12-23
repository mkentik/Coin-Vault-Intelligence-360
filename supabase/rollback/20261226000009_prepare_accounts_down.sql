-- Undoes 20261226000009_prepare_accounts.sql. Run by the owner only, never automatically.
-- Publish the earlier pages first: the new pages call sync_vault_changes.
-- It DELETES the records of accepted terms.
begin;
drop function public.sync_vault_changes(jsonb, jsonb);
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.profiles (id) values (new.id); return new; end $$;
delete from public.consents where purpose = 'terms';
alter table public.consents drop constraint consents_purpose_check;
alter table public.consents add constraint consents_purpose_check check (purpose in ('cloud_storage', 'marketing_email'));
commit;
