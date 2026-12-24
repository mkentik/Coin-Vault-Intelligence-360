-- What the terms promise (migration 15), checks for a REAL project (staging). It ends with an exception, so the database undoes everything.
-- The "error" it returns is the report: {"pass": n, "failed": [...]}.
do $test$
declare a uuid := gen_random_uuid(); m uuid := gen_random_uuid(); checks jsonb := '[]'; job record; f text;
  p jsonb := '{"name": "Test Person", "address": "Test street 1", "contact": "help@example.test", "data_contact": "data@example.test", "notice_el": "Δοκιμή", "notice_en": "Test"}';
begin
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at) select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'tmp-' || u || '@example.test', now(), now(), now() from unnest(array[a, m]) u;
  insert into public.user_roles values (a, 'admin');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', m, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  begin perform public.admin_service_info(p); checks := checks || '{"member refused": false}'; exception when others then checks := checks || jsonb_build_object('member refused', sqlerrm = 'admin_requires_role_and_mfa'); end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  begin perform public.admin_service_info(p || '{"contact": "x"}'); checks := checks || '{"bad email refused": false}'; exception when others then checks := checks || jsonb_build_object('bad email refused', sqlerrm = 'invalid_email'); end;
  perform public.admin_service_info(p); checks := checks || jsonb_build_object('details shown', public.service_info() - 'updated_at' = p);
  checks := checks || jsonb_build_object('log without details', not exists (select 1 from audit.log where action = 'service_info' and detail <> '{}'));
  begin perform public.admin_set_suspended(m, true); checks := checks || '{"reason needed": false}'; exception when others then checks := checks || jsonb_build_object('reason needed', sqlerrm = 'reason_required'); end;
  perform public.admin_set_suspended(m, true, 'Δοκιμή λόγου');
  checks := checks || jsonb_build_object('reason kept', (select suspended and suspended_reason = 'Δοκιμή λόγου' from public.profiles where id = m));
  perform public.admin_set_suspended(m, false); checks := checks || jsonb_build_object('reason cleared', (select not suspended and suspended_reason = '' from public.profiles where id = m));
  insert into audit.log (at, action) values (now() - interval '12 months 1 day', 'test_old'), (now() - interval '11 months', 'test_new');
  insert into access.links (kind, email, token_hash, expires_at) values ('invite', 'old-link@example.test', 'test-a', now() - interval '1 minute'), ('invite', 'new-link@example.test', 'test-b', now() + interval '1 day');
  select * into job from cron.job where jobname = 'collectvista-clean'; checks := checks || jsonb_build_object('job is active', coalesce(job.active and job.schedule = '17 3 * * *', false));
  execute job.command;
  checks := checks || jsonb_build_object('old log deleted, new log stays', (select array_agg(action) = array['test_new'] from audit.log where action like 'test\_%'));
  checks := checks || jsonb_build_object('expired link deleted, valid link stays', (select array_agg(email) = array['new-link@example.test'] from access.links where email like '%-link@example.test'));
  foreach f in array array['anon', 'authenticated', 'service_role'] loop checks := checks || jsonb_build_object('cleaning closed to ' || f, not has_function_privilege(f, 'access.clean()', 'execute')); end loop;
  checks := checks || jsonb_build_object('anon reads only', has_function_privilege('anon', 'public.service_info()', 'execute') and not has_function_privilege('anon', 'public.admin_service_info(jsonb)', 'execute') and not has_function_privilege('anon', 'public.admin_set_suspended(uuid, boolean, text)', 'execute'));
  raise exception '%', (select jsonb_build_object('pass', count(*) filter (where t.value = 'true'), 'failed', coalesce(jsonb_agg(t.key) filter (where t.value is distinct from 'true'), '[]')) from jsonb_array_elements(checks) x, jsonb_each_text(x.value) t);
end $test$;
