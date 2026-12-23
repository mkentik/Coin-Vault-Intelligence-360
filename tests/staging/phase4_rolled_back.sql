-- Phase 4 acceptance checks for a REAL project (staging). One statement: it creates temporary accounts,
-- checks everything as those accounts, and ends with an exception, so the database undoes every change.
-- The "error" it returns is the report: JSON {"pass": n, "fail": n, "failed": [...], "names": [...]}.
do $test$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); adm uuid := gen_random_uuid();
  u uuid; x text; y text; n bigint; h text; checks jsonb := '[]'; before_md5 text; other bigint;
begin
  select md5(coalesce(string_agg(to_jsonb(v)::text, '' order by v.user_id, v.id), '')), count(*) into before_md5, other from public.vault_items v;

  -- call(who, aal, role, sql) runs sql with that identity and returns its text or 'ERR:<message>'.
  create function pg_temp.call(who uuid, aal text, role_name text, q text) returns text language plpgsql as $f$
  declare res text; me text := current_user;
  begin
    begin
      perform set_config('request.jwt.claims', case when who is null then '' else json_build_object('sub', who, 'role', role_name, 'aal', aal)::text end, true);
      execute format('set local role %I', role_name);
      execute q into res;
      execute format('set local role %I', me);
    exception when others then res := 'ERR:' || sqlerrm; end;
    perform set_config('request.jwt.claims', '', true);
    return res;
  end $f$;

  foreach u in array array[a, b, adm] loop
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'tmp-' || u || '@example.test', now(), now(), now());
  end loop;
  insert into public.user_roles (user_id, role) values (adm, 'admin');

  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.set_consent('cloud_storage', true, 'test')::text$q$);
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.sync_vault('[{"id":"tmp-item","base":0,"deleted":false,"name":"temporary","category":"Νομίσματα","cost_cents":100,"value_cents":200,"notes":""}]')::text$q$);
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.item_valuation('tmp-item')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('no prices: no estimate', (x::jsonb -> 'estimate' ->> 'state' = 'insufficient' and x::jsonb -> 'estimate' ->> 'median_cents' is null) is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', replace($q$select public.save_comparable('{"item_id":"tmp-item","kind":"sold","source_type":"auction","source_name":"House A","rights_basis":"public_page","amount":10000,"currency":"EUR","price_basis":"total","observed_on":"@DAY@","grade_match":"same"}')::text$q$, '@DAY@', (current_date - 20)::text));
  checks := checks || jsonb_build_array(jsonb_build_array('a member can save a price', (length(x) = 36) is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', replace($q$select public.save_comparable('{"item_id":"tmp-item","kind":"sold","source_type":"auction","source_name":"House B","rights_basis":"public_page","amount":12000,"currency":"EUR","price_basis":"total","observed_on":"@DAY@","grade_match":"same"}')::text$q$, '@DAY@', (current_date - 20)::text));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.item_valuation('tmp-item')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('two sales are not enough', (x::jsonb -> 'estimate' ->> 'state' = 'insufficient') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', replace($q$select public.save_comparable('{"item_id":"tmp-item","kind":"sold","source_type":"auction","source_name":"House C","rights_basis":"public_page","amount":14000,"currency":"EUR","price_basis":"total","observed_on":"@DAY@","grade_match":"same"}')::text$q$, '@DAY@', (current_date - 20)::text));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.item_valuation('tmp-item')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('three sales give middle price and range', (x::jsonb -> 'estimate' ->> 'median_cents' = '12000' and x::jsonb -> 'estimate' ->> 'low_cents' = '10000' and x::jsonb -> 'estimate' ->> 'high_cents' = '14000') is true, x::jsonb ->> 'estimate'));
  y := x::jsonb ->> 'estimate';
  x := pg_temp.call(a, 'aal1', 'authenticated', replace($q$select public.save_comparable('{"item_id":"tmp-item","kind":"asking","source_type":"auction","source_name":"Shop D","rights_basis":"public_page","amount":99000,"currency":"EUR","price_basis":"total","observed_on":"@DAY@","grade_match":"same"}')::text$q$, '@DAY@', (current_date - 20)::text));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.item_valuation('tmp-item')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('an asking price does not change the estimate', (x::jsonb ->> 'estimate' = y and x::jsonb -> 'asking' ->> 'median_cents' = '99000') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', replace($q$select public.save_comparable('{"item_id":"tmp-item","kind":"sold","source_type":"auction","source_name":"hammer without premium","rights_basis":"public_page","amount":5000,"currency":"EUR","price_basis":"hammer","observed_on":"@DAY@","grade_match":"same"}')::text$q$, '@DAY@', (current_date - 20)::text));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.item_valuation('tmp-item')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('hammer without premium stays outside', (x::jsonb ->> 'estimate' = y and x like '%fees_unknown%') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', replace($q$select public.save_comparable('{"item_id":"tmp-item","kind":"sold","source_type":"auction","source_name":"foreign price without rate","rights_basis":"public_page","amount":5000,"currency":"USD","price_basis":"total","observed_on":"@DAY@","grade_match":"same"}')::text$q$, '@DAY@', (current_date - 20)::text));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.item_valuation('tmp-item')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('foreign price without rate stays outside', (x::jsonb ->> 'estimate' = y and x like '%fx_missing%') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', replace($q$select public.save_comparable('{"item_id":"tmp-item","kind":"sold","source_type":"auction","source_name":"other condition","rights_basis":"public_page","amount":5000,"currency":"EUR","price_basis":"total","observed_on":"@DAY@","grade_match":"worse"}')::text$q$, '@DAY@', (current_date - 20)::text));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.item_valuation('tmp-item')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('other condition stays outside', (x::jsonb ->> 'estimate' = y and x like '%other_grade%') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', replace($q$select public.save_comparable('{"item_id":"tmp-item","kind":"sold","source_type":"auction","source_name":"bad","rights_basis":"public_page","amount":-1,"currency":"EUR","price_basis":"total","observed_on":"@DAY@","grade_match":"same"}')::text$q$, '@DAY@', (current_date - 20)::text));
  checks := checks || jsonb_build_array(jsonb_build_array('refused: negative amount', (x = 'ERR:invalid_comparable') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', replace($q$select public.save_comparable('{"item_id":"tmp-item","kind":"sold","source_type":"auction","source_name":"bad","rights_basis":"public_page","amount":10000,"currency":"XXX","price_basis":"total","observed_on":"@DAY@","grade_match":"same"}')::text$q$, '@DAY@', (current_date - 20)::text));
  checks := checks || jsonb_build_array(jsonb_build_array('refused: unknown currency', (x = 'ERR:invalid_comparable') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', replace($q$select public.save_comparable('{"item_id":"tmp-item","kind":"sold","source_type":"auction","source_name":"bad","rights_basis":"public_page","amount":10000,"currency":"EUR","price_basis":"total","observed_on":"@DAY@","source_url":"javascript:alert(1)","grade_match":"same"}')::text$q$, '@DAY@', (current_date - 20)::text));
  checks := checks || jsonb_build_array(jsonb_build_array('refused: script link', (x = 'ERR:invalid_comparable') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.save_valuation('tmp-item')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('a valuation is saved', (x like '%12000%') is true, left(x, 90)));
  x := pg_temp.call(b, 'aal1', 'authenticated', $q$select public.item_valuation('tmp-item')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('another member cannot open the item', (x = 'ERR:unknown_item') is true, left(x, 90)));
  x := pg_temp.call(b, 'aal1', 'authenticated', $q$select public.export_my_data()::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('the export of another member has no foreign prices', (x::jsonb -> 'comparables' = '[]' and x::jsonb -> 'valuations' = '[]') is true, '-'));
  select id::text into y from valuation.user_comparables where user_id = a limit 1;
  x := pg_temp.call(b, 'aal1', 'authenticated', format('select public.delete_comparable(%L)::text', y));
  checks := checks || jsonb_build_array(jsonb_build_array('another member cannot delete a price', (x = 'ERR:unknown_comparable') is true, left(x, 90)));
  x := pg_temp.call(null, '', 'anon', $q$select public.item_valuation('tmp-item')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('a visitor is refused', (x like 'ERR:permission denied%') is true, left(x, 90)));
  foreach h in array array['user_comparables', 'revisions', 'sources', 'comparables', 'currencies'] loop
    x := pg_temp.call(a, 'aal1', 'authenticated', format('select count(*)::text from valuation.%I', h));
    checks := checks || jsonb_build_array(jsonb_build_array('direct read refused: ' || h || '', (x like 'ERR:permission denied%') is true, left(x, 90)));
  end loop;
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.admin_sources()::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('a member cannot open the source registry', (x = 'ERR:admin_requires_role_and_mfa') is true, left(x, 90)));
  x := pg_temp.call(adm, 'aal1', 'authenticated', $q$select public.admin_sources()::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('an administrator without second factor cannot either', (x = 'ERR:admin_requires_role_and_mfa') is true, left(x, 90)));
  x := pg_temp.call(adm, 'aal2', 'authenticated', $q$select public.admin_sources()::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('the source registry is empty: no third-party prices', (x = '[]') is true, left(x, 90)));
  select count(*) into n from valuation.comparables;
  checks := checks || jsonb_build_array(jsonb_build_array('no shared prices exist', (n = 0) is true, n));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.export_my_data()::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('the own export holds prices and valuations', (jsonb_array_length(x::jsonb -> 'comparables') = 7 and jsonb_array_length(x::jsonb -> 'valuations') = 1) is true, jsonb_array_length(x::jsonb -> 'comparables')));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.sync_vault('[{"id":"tmp-item","base":1,"deleted":true,"name":"temporary","category":"Νομίσματα","cost_cents":100,"value_cents":200,"notes":""}]')::text$q$);
  select (select count(*) from valuation.user_comparables where user_id = a) + (select count(*) from valuation.revisions where user_id = a) into n;
  checks := checks || jsonb_build_array(jsonb_build_array('deleting the item erases its prices and valuations', (n = 0) is true, n));
  select md5(coalesce(string_agg(to_jsonb(v)::text, '' order by v.user_id, v.id), '')) into x from public.vault_items v where user_id not in (a, b, adm);
  checks := checks || jsonb_build_array(jsonb_build_array('the real collections were not touched', (x = before_md5) is true, other || ' items'));
  raise exception '%', jsonb_build_object('pass', (select count(*) from jsonb_array_elements(checks) c where (c ->> 1)::boolean),
    'fail', (select count(*) from jsonb_array_elements(checks) c where (c ->> 1)::boolean is not true),
    'failed', (select jsonb_agg(c) from jsonb_array_elements(checks) c where (c ->> 1)::boolean is not true),
    'names', (select jsonb_agg(c ->> 0) from jsonb_array_elements(checks) c));
end $test$;
