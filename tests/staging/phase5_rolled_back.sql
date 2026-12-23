-- Phase 5, part A, acceptance checks for a REAL project (staging). One statement: it creates temporary accounts,
-- checks everything as those accounts, and ends with an exception, so the database undoes every change.
-- The "error" it returns is the report: JSON {"pass": n, "fail": n, "failed": [...], "names": [...]}.
do $test$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); adm uuid := gen_random_uuid();
  u uuid; x text; y text; n bigint; h text; l text; conv text; o text; was_open boolean; checks jsonb := '[]'; before_md5 text; other bigint;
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

  select is_open into was_open from market.settings;
  checks := checks || jsonb_build_array(jsonb_build_array('the marketplace was closed', was_open is false, was_open));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.market_join('Tmp seller','private',true)::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('closed: nobody joins', (x = 'ERR:market_closed') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.admin_market_open(true)::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('a member cannot open it', (x = 'ERR:admin_requires_role_and_mfa') is true, left(x, 90)));
  x := pg_temp.call(adm, 'aal1', 'authenticated', $q$select public.admin_market_open(true)::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('nor an administrator without second factor', (x = 'ERR:admin_requires_role_and_mfa') is true, left(x, 90)));
  x := pg_temp.call(adm, 'aal2', 'authenticated', $q$select public.admin_market_open(true)::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('the administrator opens it for the test', (x = '') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.market_save_listing('{"title":"test","description":"","category":"Νομίσματα","made_year":1973,"condition":"","asking_cents":5000,"certificate":"","declared":true}')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('a profile is needed first', (x = 'ERR:join_first') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.market_join('Tmp seller','private',true)::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('the seller joins', (x = '') is true, left(x, 90)));
  x := pg_temp.call(b, 'aal1', 'authenticated', $q$select public.market_join('Tmp buyer','private',true)::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('the buyer joins', (x = '') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.market_save_listing('{"title":"test","description":"","category":"Νομίσματα","made_year":1830,"condition":"","asking_cents":5000,"certificate":"","declared":true}')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('an item of 1830 without origin is refused', (x = 'ERR:origin_required') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.market_save_listing('{"title":"test","description":"","category":"Νομίσματα","made_year":-300,"condition":"","asking_cents":5000,"certificate":"","declared":true}')::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('an ancient item without origin is refused', (x = 'ERR:origin_required') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.market_save_listing('{"title":"test","description":"","category":"Νομίσματα","made_year":1973,"condition":"","asking_cents":5000,"certificate":"","declared":true}')::text$q$);
  l := x;
  checks := checks || jsonb_build_array(jsonb_build_array('a listing is sent for review', (length(x) = 36) is true, left(x, 90)));
  x := pg_temp.call(b, 'aal1', 'authenticated', $q$select public.market_home()::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('others do not see it before approval', (x::jsonb -> 'listings' = '[]') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', format($q$select public.admin_market_decide(%L,1,'approve','',true)::text$q$, l));
  checks := checks || jsonb_build_array(jsonb_build_array('a member cannot approve', (x = 'ERR:admin_requires_role_and_mfa') is true, left(x, 90)));
  x := pg_temp.call(adm, 'aal2', 'authenticated', format($q$select public.admin_market_decide(%L,1,'approve','',false)::text$q$, l));
  checks := checks || jsonb_build_array(jsonb_build_array('the administrator approves', (x = '') is true, left(x, 90)));
  x := pg_temp.call(b, 'aal1', 'authenticated', $q$select public.market_home()::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('approved: others see it as a test', (x::jsonb -> 'listings' -> 0 ->> 'is_test' = 'true') is true, left(x, 90)));
  checks := checks || jsonb_build_array(jsonb_build_array('no account id or email is shown', (x not like '%' || a || '%' and x not like '%@example.test%') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.market_save_listing('{"title":"Αρχαίο νόμισμα","description":"","category":"Νομίσματα","made_year":1973,"condition":"","asking_cents":5000,"certificate":"","declared":true}')::text$q$);
  o := x;
  x := pg_temp.call(adm, 'aal2', 'authenticated', format($q$select public.admin_market_decide(%L,1,'approve','',false)::text$q$, o));
  checks := checks || jsonb_build_array(jsonb_build_array('suspicious words stop a quick approval', (x = 'ERR:check_flags') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.market_save_listing('{"title":"test","description":"","category":"Νομίσματα","made_year":-300,"origin":"greece","condition":"","asking_cents":5000,"certificate":"","declared":true}')::text$q$);
  o := x;
  x := pg_temp.call(adm, 'aal2', 'authenticated', format($q$select public.admin_market_decide(%L,1,'approve','',true)::text$q$, o));
  checks := checks || jsonb_build_array(jsonb_build_array('Greek antiquity: no approval without a permit', (x = 'ERR:permit_missing') is true, left(x, 90)));
  x := pg_temp.call(b, 'aal1', 'authenticated', format($q$select public.market_send_permit(%L,'AAAA')::text$q$, o));
  checks := checks || jsonb_build_array(jsonb_build_array('another member cannot send the permit', (x = 'ERR:permit_not_asked') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', format($q$select public.market_send_permit(%L,'PGh0bWw+')::text$q$, o));
  checks := checks || jsonb_build_array(jsonb_build_array('a file that is not PDF, JPEG or PNG is refused', (x = 'ERR:invalid_file') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', format($q$select public.market_send_permit(%L,encode(('%%PDF-1.4' || repeat('x',200))::bytea,'base64'))::text$q$, o));
  checks := checks || jsonb_build_array(jsonb_build_array('the seller sends a permit', (x = '') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', format($q$select public.admin_market_permit(%L)::text$q$, o));
  checks := checks || jsonb_build_array(jsonb_build_array('a member cannot open a permit file', (x = 'ERR:admin_requires_role_and_mfa') is true, left(x, 90)));
  x := pg_temp.call(adm, 'aal2', 'authenticated', format($q$select public.admin_market_permit(%L)::text$q$, o));
  checks := checks || jsonb_build_array(jsonb_build_array('the administrator opens it', (x like '%application/pdf%') is true, left(x, 90)));
  x := pg_temp.call(adm, 'aal2', 'authenticated', format($q$select public.admin_market_decide(%L,2,'approve','',true)::text$q$, o));
  checks := checks || jsonb_build_array(jsonb_build_array('then the approval works', (x = '') is true, left(x, 90)));
  select count(*)::text into x from market.documents where listing_id = o::uuid;
  checks := checks || jsonb_build_array(jsonb_build_array('the file is erased at the decision', (x = '0') is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', format($q$select public.market_offer(%L,100)::text$q$, l));
  checks := checks || jsonb_build_array(jsonb_build_array('no offer on an own listing', (x = 'ERR:own_listing') is true, left(x, 90)));
  x := pg_temp.call(b, 'aal1', 'authenticated', format($q$select public.market_offer(%L,4000)::text$q$, l));
  conv := x;
  checks := checks || jsonb_build_array(jsonb_build_array('the buyer makes an offer', (length(x) = 36) is true, left(x, 90)));
  x := pg_temp.call(b, 'aal1', 'authenticated', format($q$select public.market_send(null,%L,'secret text')::text$q$, conv));
  checks := checks || jsonb_build_array(jsonb_build_array('the buyer sends a message', (x = conv) is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', format($q$select public.market_conversation(%L)::text$q$, conv));
  o := x::jsonb -> 'offers' -> 0 ->> 'id';
  checks := checks || jsonb_build_array(jsonb_build_array('the seller reads it', (x like '%secret text%') is true, left(x, 90)));
  x := pg_temp.call(adm, 'aal2', 'authenticated', format($q$select public.market_conversation(%L)::text$q$, conv));
  checks := checks || jsonb_build_array(jsonb_build_array('a third account, even the administrator, cannot', (x = 'ERR:unknown_conversation') is true, left(x, 90)));
  x := pg_temp.call(adm, 'aal2', 'authenticated', $q$select public.admin_market()::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('the dashboard does not show messages', (x not like '%secret text%') is true, left(x, 90)));
  x := pg_temp.call(b, 'aal1', 'authenticated', format($q$select public.market_answer(%L,'accept')::text$q$, o));
  checks := checks || jsonb_build_array(jsonb_build_array('the buyer cannot accept the own offer', (x = 'ERR:unknown_offer') is true, left(x, 90)));
  x := pg_temp.call(b, 'aal1', 'authenticated', format($q$select public.market_block(null,%L)::text$q$, conv));
  x := pg_temp.call(a, 'aal1', 'authenticated', format($q$select public.market_send(null,%L,'x')::text$q$, conv));
  checks := checks || jsonb_build_array(jsonb_build_array('a block stops messages', (x = 'ERR:not_available') is true, left(x, 90)));
  x := pg_temp.call(null, '', 'anon', $q$select public.market_home()::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('a visitor is refused', (x like 'ERR:permission denied%') is true, left(x, 90)));
  foreach h in array array['sellers','listings','offers','messages','conversations','blocks','reports','events','settings','documents'] loop
  x := pg_temp.call(a, 'aal1', 'authenticated', format('select count(*)::text from market.%I', h));
  checks := checks || jsonb_build_array(jsonb_build_array('direct read refused: ' || h || '', (x like 'ERR:permission denied%') is true, left(x, 90)));
  end loop;
  x := pg_temp.call(b, 'aal1', 'authenticated', $q$select public.export_my_data()::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('the export holds the own message', (jsonb_array_length(x::jsonb -> 'market' -> 'messages_sent') = 1) is true, left(x, 90)));
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.market_leave()::text$q$);
  x := pg_temp.call(b, 'aal1', 'authenticated', $q$select public.market_leave()::text$q$);
  select ((select count(*) from market.listings where seller_id in (a, b)) + (select count(*) from market.messages where sender_id in (a, b)))::text into x;
  checks := checks || jsonb_build_array(jsonb_build_array('leaving erases listings and messages', (x = '0') is true, left(x, 90)));
  select md5(coalesce(string_agg(to_jsonb(v)::text, '' order by v.user_id, v.id), '')) into x from public.vault_items v where user_id not in (a, b, adm);
  checks := checks || jsonb_build_array(jsonb_build_array('the real collections were not touched', (x = before_md5) is true, other || ' items'));
  raise exception '%', jsonb_build_object('pass', (select count(*) from jsonb_array_elements(checks) c where (c ->> 1)::boolean),
    'fail', (select count(*) from jsonb_array_elements(checks) c where (c ->> 1)::boolean is not true),
    'failed', (select jsonb_agg(c) from jsonb_array_elements(checks) c where (c ->> 1)::boolean is not true),
    'names', (select jsonb_agg(c ->> 0) from jsonb_array_elements(checks) c));
end $test$;
