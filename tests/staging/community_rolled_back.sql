-- Community Free Stage A (migrations 11 and 12), checks for a REAL project (staging). It ends with an exception, so the database undoes everything.
-- The "error" it returns is the report: {"pass": n, "failed": [...]}. No file is uploaded: the provider's list gets temporary rows.
do $test$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); u uuid; p1 uuid := gen_random_uuid(); x text; r jsonb; checks jsonb := '[]'; before_md5 text; f jsonb;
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
  -- The owner opened uploads and synchronisation on staging, so only what must stay closed is checked.
  checks := checks || jsonb_build_object('nothing for sale, no spending', (select not packages_open and spend_cap_micro = 0 and global_cap_bytes = 950000000 and restrict_bytes = 900000000 and notice_bytes = 800000000 and target_accounts = 1000 and community_reserved_bytes = 600000 and community_accounts = 100 from media.settings));
  begin update media.settings set packages_open = true where id = 1; checks := checks || jsonb_build_object('sales switch refused', false);
  exception when check_violation then checks := checks || jsonb_build_object('sales switch refused', true); end;
  checks := checks || jsonb_build_object('bucket private', (select not public from storage.buckets where id = 'media'));
  checks := checks || jsonb_build_object('no storage policy', not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'));
  checks := checks || jsonb_build_object('paid provider off', (select not enabled from media.providers where id = 'r2'));
  foreach u in array array[a, b] loop
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'tmp-' || u || '@example.test', now(), now(), now());
    if u = a then insert into public.subscriptions (user_id, plan_id, status) values (u, 'dealer', 'test'); end if; -- an old plan gives nothing more
    perform pg_temp.call(u, 'authenticated', $q$select public.set_consent('cloud_storage', true, 't')::text$q$);
  end loop;
  perform pg_temp.call(a, 'authenticated', $q$select public.sync_vault('[{"id":"tmp-1","base":0,"deleted":false,"name":"secret of A","category":"Νομίσματα","cost_cents":1,"value_cents":1,"notes":"","details":{}}]')::text$q$);
  update media.settings set uploads_open = false, sync_open = false where id = 1;
  x := pg_temp.call(a, 'authenticated', 'select public.media_begin()::text'); checks := checks || jsonb_build_object('closed uploads refused', x = 'ERR:uploads_closed');
  x := pg_temp.call(a, 'authenticated', 'select public.media_changes(0)::text'); checks := checks || jsonb_build_object('closed sync refused', x = 'ERR:media_sync_closed');
  update media.settings set uploads_open = true, sync_open = true where id = 1;
  f := jsonb_build_object('id', p1, 'module', 'vault', 'ref', 'tmp-1', 'role', 'front', 'files', jsonb_build_array(
    jsonb_build_object('kind', 'thumb', 'mime', 'image/webp', 'bytes', 1000, 'width', 320, 'height', 240, 'sha256', repeat('a', 64)),
    jsonb_build_object('kind', 'hd', 'mime', 'image/webp', 'bytes', 200000, 'width', 1600, 'height', 1200, 'sha256', repeat('b', 64))));
  x := pg_temp.call(a, 'authenticated', format('select public.media_reserve(%L, %L)::text', a, f)); checks := checks || jsonb_build_object('member cannot reserve', x like 'ERR:permission denied%');
  r := public.media_reserve(b, f); checks := checks || jsonb_build_object('item of another member refused', r->>'reason' = 'invalid_photo');
  r := public.media_reserve(a, f); checks := checks || jsonb_build_object('reserved', r->>'state' = 'reserved');
  checks := checks || jsonb_build_object('no file, no photograph', public.media_finalize(a, p1, (r->'files'->>'hd')::uuid)->>'reason' = 'upload_failed');
  r := public.media_reserve(a, f);
  insert into storage.objects (bucket_id, name, metadata) select 'media', id::text, jsonb_build_object('size', bytes) from media.files where asset_id = p1;
  checks := checks || jsonb_build_object('stored', (public.media_finalize(a, p1, (r->'files'->>'hd')::uuid)->>'ok')::boolean);
  x := pg_temp.call(a, 'authenticated', format('select public.media_open(%L, ''hd'')::text', p1)); checks := checks || jsonb_build_object('owner opens', x::jsonb->>'bytes' = '200000');
  x := pg_temp.call(b, 'authenticated', format('select public.media_open(%L, ''hd'')::text', p1)); checks := checks || jsonb_build_object('other member refused', x = 'ERR:unknown_photo');
  x := pg_temp.call(b, 'authenticated', 'select public.media_changes(0)::text'); checks := checks || jsonb_build_object('other member lists nothing', jsonb_array_length(x::jsonb->'assets') = 0);
  x := pg_temp.call(a, 'authenticated', 'select public.media_storage()::text'); checks := checks || jsonb_build_object('usage counted', (x::jsonb->>'used')::bigint = 201000 and (x::jsonb->>'included')::bigint = 12500000 and (x::jsonb->>'extra')::bigint = 0);
  x := pg_temp.call(a, 'authenticated', 'select public.community_space()::text'); checks := checks || jsonb_build_object('shared space shown', (x::jsonb->>'limit')::bigint = 12500000 and (x::jsonb->>'reserved')::bigint = 600000 and (x::jsonb->>'available')::bigint between 599000 and 12299000);
  foreach x in array array['public.start_discovery_pass()', 'public.media_order(''p1'', ''monthly'', true, gen_random_uuid())', format('public.admin_grant_credits(%L, 1, ''x'')', a), format('public.admin_set_test_plan(%L, ''starter'')', a), 'public.admin_ai_plan(''starter'', 1, 1, 1)', format('public.admin_media_package(%L, ''cancel'')', gen_random_uuid())] loop
    checks := checks || jsonb_build_object('closed ' || split_part(x, '(', 1), pg_temp.call(a, 'authenticated', 'select ' || x || '::text') like 'ERR:permission denied%');
  end loop;
  x := pg_temp.call(a, 'authenticated', 'select public.admin_community()::text'); checks := checks || jsonb_build_object('capacity page refused', x like 'ERR:%');
  checks := checks || jsonb_build_object('paid AI still impossible', not exists (select 1 from ai.budgets where cap_micro_eur > 0));
  x := pg_temp.call(a, 'authenticated', $q$select count(*)::text from storage.objects where bucket_id = 'media'$q$); checks := checks || jsonb_build_object('storage list hidden', x = '0' or x like 'ERR:%');
  x := pg_temp.call(a, 'authenticated', $q$insert into storage.objects (bucket_id, name) values ('media', 'x') returning name$q$); checks := checks || jsonb_build_object('direct upload refused', x like 'ERR:%');
  x := pg_temp.call(a, 'authenticated', 'select count(*)::text from media.assets'); checks := checks || jsonb_build_object('tables hidden', x like 'ERR:permission denied%');
  x := pg_temp.call(a, 'authenticated', 'select public.admin_media()::text'); checks := checks || jsonb_build_object('admin page refused', x like 'ERR:%');
  x := pg_temp.call(null, 'anon', 'select public.media_storage()::text'); checks := checks || jsonb_build_object('visitor refused', x like 'ERR:permission denied%');
  update media.settings set global_cap_bytes = 201500 where id = 1;
  r := public.media_reserve(a, replace(replace(replace(f::text, repeat('a', 64), repeat('c', 64)), repeat('b', 64), repeat('d', 64)), p1::text, gen_random_uuid()::text)::jsonb); checks := checks || jsonb_build_object('platform cap', r->>'reason' = 'platform_limit');
  perform pg_temp.call(a, 'authenticated', format('select public.media_remove(array[%L]::uuid[])::text', p1));
  checks := checks || jsonb_build_object('deleted and queued for erasing', (select status = 'deleted' from media.assets where id = p1) and (select count(*) >= 2 from media.trash));
  checks := checks || jsonb_build_object('other data unchanged', before_md5 = (select md5(coalesce(string_agg(to_jsonb(v)::text, '' order by v.user_id, v.id), '')) from public.vault_items v where user_id not in (a, b)));
  raise exception '%', (select jsonb_build_object('pass', count(*) filter (where t.value = 'true'), 'failed', coalesce(jsonb_agg(t.key) filter (where t.value is distinct from 'true'), '[]'))
    from jsonb_array_elements(checks) c, jsonb_each_text(c.value) t);
end $test$;
