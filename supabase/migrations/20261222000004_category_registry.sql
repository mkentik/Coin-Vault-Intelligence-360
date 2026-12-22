-- Categories from config/categories.json, and category-specific registration fields.
-- Only adds: existing rows keep their values and get empty details. Older clients keep working.
alter table public.vault_items
  add column details jsonb not null default '{}'::jsonb
  constraint vault_items_details_check check (
    jsonb_typeof(details) = 'object' and length(details::text) <= 4000
    and not jsonb_path_exists(details, 'strict $.* ? (@.type() != "string" && @.type() != "number")'));

alter table public.vault_items drop constraint vault_items_check;
alter table public.vault_items add constraint vault_items_check check (case when deleted
  then name = '' and category = '' and cost_cents = 0 and value_cents = 0 and notes = '' and details = '{}'::jsonb
  else length(btrim(name)) > 0 and length(name) <= 120
    and category in ('Νομίσματα','Χαρτονομίσματα','Γραμματόσημα','Κάρτες TCG','Μετάλλια','Ρολόγια','Μπάρες','Συλλεκτικές πένες','Ορυκτά & πολύτιμοι λίθοι','Καρτ ποστάλ','Άλλα')
end);

create or replace function public.sync_vault(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v uuid := public.require_active_user();
  c record;
  cur public.vault_items;
  conflicts text[] := '{}'::text[];
  n_name text; n_category text; n_cost bigint; n_value bigint; n_notes text; n_details jsonb;
begin
  if not public.has_consent(v, 'cloud_storage') then raise exception 'consent_required' using errcode = '42501'; end if;
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) > 1000 then
    raise exception 'invalid_changes' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v::text, 0));

  for c in select * from jsonb_to_recordset(p_changes)
    as x(id text, base bigint, deleted boolean, name text, category text, cost_cents bigint, value_cents bigint, notes text, details jsonb)
  loop
    if c.id is null or c.base is null or c.deleted is null then raise exception 'invalid_changes' using errcode = '22023'; end if;
    n_name := case when c.deleted then '' else c.name end;
    n_category := case when c.deleted then '' else c.category end;
    n_cost := case when c.deleted then 0 else c.cost_cents end;
    n_value := case when c.deleted then 0 else c.value_cents end;
    n_notes := case when c.deleted then '' else coalesce(c.notes, '') end;

    select * into cur from public.vault_items where user_id = v and id = c.id;
    -- A client from before this column sends no details: keep the stored ones unless the category changed.
    n_details := case when c.deleted then '{}'::jsonb
      else coalesce(c.details, case when cur.category = c.category then cur.details end, '{}'::jsonb) end;
    if not found then
      if not c.deleted then
        insert into public.vault_items (user_id, id, name, category, cost_cents, value_cents, notes, details)
        values (v, c.id, n_name, n_category, n_cost, n_value, n_notes, n_details);
      end if;
    elsif (cur.deleted, cur.name, cur.category, cur.cost_cents, cur.value_cents, cur.notes, cur.details)
          is not distinct from (c.deleted, n_name, n_category, n_cost, n_value, n_notes, n_details) then
      null; -- already there: a resend after a lost reply, or the same edit on two devices
    elsif cur.version = c.base then
      update public.vault_items set version = cur.version + 1, deleted = c.deleted, name = n_name, category = n_category,
        cost_cents = n_cost, value_cents = n_value, notes = n_notes, details = n_details, updated_at = now()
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
        'category', category, 'cost_cents', cost_cents, 'value_cents', value_cents, 'notes', notes, 'details', details) order by id)
      from public.vault_items where user_id = v), '[]'::jsonb));
end $$;
