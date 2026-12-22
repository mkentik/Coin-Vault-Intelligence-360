-- Phase 2: accounts, cloud vault, consents, plans, credits, admin.
-- Rule: the browser never writes a protected table directly. It calls the functions below.

-- Nothing is reachable unless a grant in this file says so.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;

create schema audit;
create table audit.log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  action text not null,
  target_id uuid,
  detail jsonb not null default '{}'
);
alter table audit.log enable row level security;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (length(display_name) <= 80),
  locale text not null default 'el' check (locale in ('el', 'en')),
  suspended boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role = 'admin'),
  created_at timestamptz not null default now()
);

-- Append-only history. The newest row per purpose is the current choice.
create table public.consents (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (purpose in ('cloud_storage', 'marketing_email')),
  granted boolean not null,
  policy_version text not null check (length(policy_version) between 1 and 40),
  created_at timestamptz not null default now()
);
create index consents_user on public.consents (user_id, purpose, id desc);

create table public.vault_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 100),
  version bigint not null default 1,
  deleted boolean not null default false,
  name text not null default '',
  category text not null default '',
  cost_cents bigint not null default 0 check (cost_cents between 0 and 10000000000),
  value_cents bigint not null default 0 check (value_cents between 0 and 10000000000),
  notes text not null default '' check (length(notes) <= 1000),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  -- A deleted row keeps only its id and version, so other devices learn about the deletion.
  check (case when deleted
    then name = '' and category = '' and cost_cents = 0 and value_cents = 0 and notes = ''
    else length(btrim(name)) > 0 and length(name) <= 120
      and category in ('Νομίσματα','Χαρτονομίσματα','Γραμματόσημα','Κάρτες TCG','Μετάλλια','Καρτ ποστάλ','Ρολόγια','Άλλα')
  end)
);

create table public.plans (
  id text primary key,
  name text not null,
  monthly_cents integer not null check (monthly_cents >= 0),
  annual_cents integer not null check (annual_cents >= 0),
  monthly_credits integer not null check (monthly_credits >= 0),
  currency char(3) not null default 'EUR',
  purchasable boolean not null default false check (not purchasable) -- no payments in this phase
);
insert into public.plans (id, name, monthly_cents, annual_cents, monthly_credits) values
  ('starter', 'Starter', 299, 2999, 15),
  ('collector', 'Collector', 499, 4999, 35),
  ('intelligence', 'Intelligence', 899, 8999, 80),
  ('dealer', 'Dealer', 1999, 19999, 180);

-- Only test assignments exist until a payment provider is approved.
create table public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id),
  status text not null check (status = 'test'),
  updated_at timestamptz not null default now()
);

create table public.credit_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  delta integer not null check (delta <> 0),
  reason text not null,
  idempotency_key text not null,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create function public.ledger_is_append_only() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'credit_ledger is append-only'; end $$;
create trigger ledger_immutable before update on public.credit_ledger
  for each row execute function public.ledger_is_append_only();

create table public.discovery_passes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.consents enable row level security;
alter table public.vault_items enable row level security;
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.discovery_passes enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on public.profiles, public.user_roles, public.consents, public.vault_items,
  public.plans, public.subscriptions, public.credit_ledger, public.discovery_passes to authenticated;
grant update (display_name, locale) on public.profiles to authenticated;

create policy own_profile_read on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy own_profile_edit on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy own_role on public.user_roles for select to authenticated using (user_id = (select auth.uid()));
create policy own_consents on public.consents for select to authenticated using (user_id = (select auth.uid()));
create policy own_items on public.vault_items for select to authenticated using (user_id = (select auth.uid()));
create policy all_plans on public.plans for select to authenticated using (true);
create policy own_subscription on public.subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy own_ledger on public.credit_ledger for select to authenticated using (user_id = (select auth.uid()));
create policy own_pass on public.discovery_passes for select to authenticated using (user_id = (select auth.uid()));

-- ---------- helpers (not callable from the browser) ----------
create function public.require_user() returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

create function public.require_active_user() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  if (select suspended from public.profiles where id = v) then raise exception 'account_suspended' using errcode = '42501'; end if;
  return v;
end $$;

-- Admin = role row AND a session that passed a second factor (aal2).
create function public.require_admin() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.require_active_user();
begin
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2'
     or not exists (select 1 from public.user_roles where user_id = v and role = 'admin') then
    raise exception 'admin_requires_role_and_mfa' using errcode = '42501';
  end if;
  return v;
end $$;

create function public.has_consent(p_user uuid, p_purpose text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select granted from public.consents where user_id = p_user and purpose = p_purpose order by id desc limit 1), false)
$$;

create function public.credit_balance(p_user uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(delta), 0)::integer from public.credit_ledger where user_id = p_user and (expires_at is null or expires_at > now())
$$;

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.profiles (id) values (new.id); return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- user functions ----------
create function public.set_consent(p_purpose text, p_granted boolean, p_policy_version text) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  perform pg_advisory_xact_lock(hashtextextended(v::text, 0));
  if (select (granted, policy_version) = (p_granted, p_policy_version) from public.consents
      where user_id = v and purpose = p_purpose order by id desc limit 1) then
    return; -- unchanged
  end if;
  if (select count(*) from public.consents where user_id = v) >= 200 then
    raise exception 'too_many_changes' using errcode = '54000';
  end if;
  insert into public.consents (user_id, purpose, granted, policy_version) values (v, p_purpose, p_granted, p_policy_version);
end $$;

-- p_changes: [{id, base, deleted, name, category, cost_cents, value_cents, notes}]
-- base = the server version this device last saw (0 = never). A change whose base is old is not applied.
create function public.sync_vault(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v uuid := public.require_active_user();
  c record;
  cur public.vault_items;
  conflicts text[] := '{}'::text[];
  n_name text; n_category text; n_cost bigint; n_value bigint; n_notes text;
begin
  if not public.has_consent(v, 'cloud_storage') then raise exception 'consent_required' using errcode = '42501'; end if;
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) > 1000 then
    raise exception 'invalid_changes' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v::text, 0));

  for c in select * from jsonb_to_recordset(p_changes)
    as x(id text, base bigint, deleted boolean, name text, category text, cost_cents bigint, value_cents bigint, notes text)
  loop
    if c.id is null or c.base is null or c.deleted is null then raise exception 'invalid_changes' using errcode = '22023'; end if;
    n_name := case when c.deleted then '' else c.name end;
    n_category := case when c.deleted then '' else c.category end;
    n_cost := case when c.deleted then 0 else c.cost_cents end;
    n_value := case when c.deleted then 0 else c.value_cents end;
    n_notes := case when c.deleted then '' else coalesce(c.notes, '') end;

    select * into cur from public.vault_items where user_id = v and id = c.id;
    if not found then
      if not c.deleted then
        insert into public.vault_items (user_id, id, name, category, cost_cents, value_cents, notes)
        values (v, c.id, n_name, n_category, n_cost, n_value, n_notes);
      end if;
    elsif (cur.deleted, cur.name, cur.category, cur.cost_cents, cur.value_cents, cur.notes)
          is not distinct from (c.deleted, n_name, n_category, n_cost, n_value, n_notes) then
      null; -- already there: a resend after a lost reply, or the same edit on two devices
    elsif cur.version = c.base then
      update public.vault_items set version = cur.version + 1, deleted = c.deleted, name = n_name, category = n_category,
        cost_cents = n_cost, value_cents = n_value, notes = n_notes, updated_at = now()
      where user_id = v and id = c.id;
    else
      conflicts := conflicts || c.id;
    end if;
  end loop;

  if (select count(*) from public.vault_items where user_id = v and not deleted) > 1000
     or (select count(*) from public.vault_items where user_id = v) > 5000 then
    raise exception 'item_limit' using errcode = '54000';
  end if;

  return jsonb_build_object(
    'conflicts', to_jsonb(conflicts),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'version', version, 'deleted', deleted, 'name', name,
        'category', category, 'cost_cents', cost_cents, 'value_cents', value_cents, 'notes', notes) order by id)
      from public.vault_items where user_id = v), '[]'::jsonb));
end $$;

-- Deletes the cloud copy and withdraws consent, so another device does not upload it again by itself.
create function public.delete_my_cloud_vault() returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  perform pg_advisory_xact_lock(hashtextextended(v::text, 0));
  delete from public.vault_items where user_id = v;
  insert into public.consents (user_id, purpose, granted, policy_version) values (v, 'cloud_storage', false, 'cloud-deleted');
  insert into audit.log (actor_id, action, target_id) values (v, 'delete_cloud_vault', v);
end $$;

create function public.my_credits() returns integer language sql stable security definer set search_path = '' as $$
  select public.credit_balance(public.require_user())
$$;

create function public.start_discovery_pass() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_active_user(); ends timestamptz := now() + interval '7 days';
begin
  insert into public.discovery_passes (user_id, expires_at) values (v, ends) on conflict do nothing;
  if not found then raise exception 'pass_already_used' using errcode = '23505'; end if;
  insert into public.credit_ledger (user_id, delta, reason, idempotency_key, expires_at)
  values (v, 3, 'discovery_pass', 'discovery_pass', ends);
  return jsonb_build_object('credits', 3, 'expires_at', ends);
end $$;

create function public.export_my_data() returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
    'discovery_pass', (select to_jsonb(d) - 'user_id' from public.discovery_passes d where user_id = v));
end $$;

create function public.delete_my_account(p_confirm text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.require_user();
begin
  if p_confirm is distinct from 'DELETE' then raise exception 'confirmation_required' using errcode = '22023'; end if;
  if exists (select 1 from auth.mfa_factors where user_id = v and status = 'verified')
     and coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  insert into audit.log (action) values ('account_deleted'); -- no personal data
  delete from auth.users where id = v;
end $$;

-- ---------- admin functions: counts only, never collection contents ----------
create function public.admin_list_users() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', u.id, 'email', u.email, 'created_at', u.created_at, 'suspended', p.suspended,
      'item_count', (select count(*) from public.vault_items i where i.user_id = u.id and not i.deleted),
      'credits', public.credit_balance(u.id),
      'plan', (select plan_id from public.subscriptions s where s.user_id = u.id)) order by u.created_at)
    from auth.users u join public.profiles p on p.id = u.id), '[]'::jsonb);
end $$;

create function public.admin_set_suspended(p_user uuid, p_suspended boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin();
begin
  if p_user = a then raise exception 'not_on_yourself' using errcode = '22023'; end if;
  update public.profiles set suspended = p_suspended where id = p_user;
  if not found then raise exception 'unknown_user' using errcode = '22023'; end if;
  insert into audit.log (actor_id, action, target_id, detail) values (a, 'set_suspended', p_user, jsonb_build_object('suspended', p_suspended));
end $$;

create function public.admin_grant_credits(p_user uuid, p_amount integer, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin();
begin
  if p_amount is null or p_amount < 1 or p_amount > 1000 or coalesce(length(p_key), 0) not between 1 and 100 then
    raise exception 'invalid_grant' using errcode = '22023';
  end if;
  insert into public.credit_ledger (user_id, delta, reason, idempotency_key)
  values (p_user, p_amount, 'admin_grant', 'admin:' || p_key) on conflict (user_id, idempotency_key) do nothing;
  if found then
    insert into audit.log (actor_id, action, target_id, detail) values (a, 'grant_credits', p_user, jsonb_build_object('amount', p_amount));
  end if;
end $$;

create function public.admin_set_test_plan(p_user uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare a uuid := public.require_admin();
begin
  if p_plan is null then delete from public.subscriptions where user_id = p_user;
  else
    insert into public.subscriptions (user_id, plan_id, status) values (p_user, p_plan, 'test')
    on conflict (user_id) do update set plan_id = excluded.plan_id, updated_at = now();
  end if;
  insert into audit.log (actor_id, action, target_id, detail) values (a, 'set_test_plan', p_user, jsonb_build_object('plan', p_plan));
end $$;

create function public.admin_audit(p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from
    (select * from audit.log order by id desc limit least(greatest(p_limit, 1), 500)) x), '[]'::jsonb);
end $$;

-- ---------- who may call what ----------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.set_consent(text, boolean, text), public.sync_vault(jsonb), public.delete_my_cloud_vault(), public.my_credits(),
  public.start_discovery_pass(), public.export_my_data(), public.delete_my_account(text),
  public.admin_list_users(), public.admin_set_suspended(uuid, boolean), public.admin_grant_credits(uuid, integer, text),
  public.admin_set_test_plan(uuid, text), public.admin_audit(integer)
to authenticated;
