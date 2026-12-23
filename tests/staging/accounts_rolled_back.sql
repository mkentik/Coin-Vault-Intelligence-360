-- Step 1 of public accounts, checks for a REAL project (staging). It ends with an exception, so the database undoes everything.
-- The "error" it returns is the report: {"pass": n, "failed": [...]}.
do $test$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); u uuid; x text; checks jsonb := '[]'; before_md5 text;
begin
  select md5(coalesce(string_agg(to_jsonb(v)::text, '' order by v.user_id, v.id), '')) into before_md5 from public.vault_items v;
  create function pg_temp.call(who uuid, role_name text, q text) returns text language plpgsql as $f$
  declare res text; me text := current_user;
  begin
    begin
      perform set_config('request.jwt.claims', case when who is null then '' else json_build_object('sub', who, 'role', role_name, 'aal', 'aal1')::text end, true);
      execute format('set local role %I', role_name);
      execute q into res;
      execute format('set local role %I', me);
    exception when others then res := 'ERR:' || sqlerrm; end;
    perform set_config('request.jwt.claims', '', true);
    return res;
  end $f$;
  foreach u in array array[a, b] loop
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at, raw_user_meta_data)
    values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'tmp-' || u || '@example.test', now(), now(), now(),
      case when u = a then '{"terms_version":"t1"}'::jsonb else '{}'::jsonb end);
  end loop;
  checks := checks || jsonb_build_object('terms recorded', (select count(*) = 1 from public.consents where user_id = a and purpose = 'terms' and granted and policy_version = 't1'));
  checks := checks || jsonb_build_object('no terms, no record', not exists (select 1 from public.consents where user_id = b));
  x := pg_temp.call(a, 'authenticated', $q$select public.sync_vault_changes('[]', '{}')::text$q$);
  checks := checks || jsonb_build_object('consent needed', x = 'ERR:consent_required');
  perform pg_temp.call(a, 'authenticated', $q$select public.set_consent('cloud_storage', true, 't')::text$q$);
  perform pg_temp.call(b, 'authenticated', $q$select public.set_consent('cloud_storage', true, 't')::text$q$);
  x := pg_temp.call(a, 'authenticated', $q$select public.sync_vault_changes('[{"id":"tmp-1","base":0,"deleted":false,"name":"secret of A","category":"Νομίσματα","cost_cents":1,"value_cents":1,"notes":"","details":{}},{"id":"tmp-2","base":0,"deleted":false,"name":"two","category":"Νομίσματα","cost_cents":1,"value_cents":1,"notes":"","details":{}}]', '{}')::text$q$);
  checks := checks || jsonb_build_object('two items stored', jsonb_array_length(x::jsonb->'items') = 2);
  x := pg_temp.call(a, 'authenticated', $q$select public.sync_vault_changes('[]', '{"tmp-1":1,"tmp-2":1}')::text$q$);
  checks := checks || jsonb_build_object('nothing new', x::jsonb = '{"items":[],"conflicts":[],"gone":[]}');
  x := pg_temp.call(a, 'authenticated', $q$select public.sync_vault_changes('[]', '{"tmp-1":1}')::text$q$);
  checks := checks || jsonb_build_object('only the missing one', x::jsonb #>> '{items,0,id}' = 'tmp-2' and jsonb_array_length(x::jsonb->'items') = 1);
  x := pg_temp.call(b, 'authenticated', $q$select public.sync_vault_changes('[]', '{"tmp-1":9}')::text$q$);
  checks := checks || jsonb_build_object('another member sees nothing', x::jsonb = '{"items":[],"conflicts":[],"gone":["tmp-1"]}');
  x := pg_temp.call(null, 'anon', $q$select public.sync_vault_changes('[]', '{}')::text$q$);
  checks := checks || jsonb_build_object('visitor refused', x like 'ERR:permission denied%');
  checks := checks || jsonb_build_object('other data unchanged', before_md5 = (select md5(coalesce(string_agg(to_jsonb(v)::text, '' order by v.user_id, v.id), '')) from public.vault_items v where user_id not in (a, b)));
  raise exception '%', (select jsonb_build_object('pass', count(*) filter (where t.value = 'true'), 'failed', coalesce(jsonb_agg(t.key) filter (where t.value is distinct from 'true'), '[]'))
    from jsonb_array_elements(checks) c, jsonb_each_text(c.value) t);
end $test$;
