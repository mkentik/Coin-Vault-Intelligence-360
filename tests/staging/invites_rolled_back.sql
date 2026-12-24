-- Personal links (migration 14), checks for a REAL project (staging). It ends with an exception, so the database undoes everything.
-- The "error" it returns is the report: {"pass": n, "failed": [...]}.
do $test$
declare a uuid := gen_random_uuid(); m uuid := gen_random_uuid(); r jsonb; old text; c jsonb; checks jsonb := '[]'; f text; e text := 'tmp-' || gen_random_uuid() || '@example.test';
begin
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at) select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'tmp-' || u || '@example.test', now(), now(), now() from unnest(array[a, m]) u;
  insert into public.user_roles values (a, 'admin');
  update media.settings set target_accounts = 1000, community_accounts = 1000 where id = 1;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', m, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  begin perform public.admin_invite(e); checks := checks || '{"member refused": false}'; exception when others then checks := checks || jsonb_build_object('member refused', sqlerrm = 'admin_requires_role_and_mfa'); end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  begin perform public.admin_invite(e); checks := checks || '{"no second factor refused": false}'; exception when others then checks := checks || jsonb_build_object('no second factor refused', sqlerrm = 'admin_requires_role_and_mfa'); end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  old := public.admin_invite(e)->>'token'; r := public.admin_invite(e);
  checks := checks || jsonb_build_object('new link replaces the old', public.access_look(old) is null and public.access_look(r->>'token')->>'email' = e);
  checks := checks || jsonb_build_object('only the hash is stored', not exists (select 1 from access.links l where l::text like '%' || (r->>'token') || '%'));
  c := public.access_claim(r->>'token', 'invite');
  checks := checks || jsonb_build_object('one claim', c is not null and public.access_claim(r->>'token', 'invite') is null);
  perform public.access_release((c->>'id')::uuid); c := public.access_claim(r->>'token', 'invite'); checks := checks || jsonb_build_object('released link works', c is not null);
  perform public.access_finish((c->>'id')::uuid, m); checks := checks || jsonb_build_object('used link is deleted', public.access_look(r->>'token') is null and not exists (select 1 from access.links where email = e));
  r := public.admin_reset_link(m); checks := checks || jsonb_build_object('password link', public.access_look(r->>'token')->>'kind' = 'reset' and public.access_claim(r->>'token', 'invite') is null);
  begin perform public.admin_reset_link(a); checks := checks || '{"not for administrators": false}'; exception when others then checks := checks || jsonb_build_object('not for administrators', sqlerrm = 'not_for_admin'); end;
  update media.settings set community_accounts = 1 where id = 1;
  begin perform public.admin_invite(e); checks := checks || '{"full": false}'; exception when others then checks := checks || jsonb_build_object('full', sqlerrm = 'community_full'); end;
  foreach f in array array['access_look(text)', 'access_claim(text, text)', 'access_release(uuid)', 'access_finish(uuid, uuid)'] loop
    checks := checks || jsonb_build_object(f || ' server only', not has_function_privilege('anon', 'public.' || f, 'execute') and not has_function_privilege('authenticated', 'public.' || f, 'execute')); end loop;
  checks := checks || jsonb_build_object('table closed', not has_schema_privilege('authenticated', 'access', 'usage') and not has_schema_privilege('anon', 'access', 'usage') and not has_function_privilege('anon', 'public.admin_invite(text)', 'execute'));
  raise exception '%', (select jsonb_build_object('pass', count(*) filter (where t.value = 'true'), 'failed', coalesce(jsonb_agg(t.key) filter (where t.value is distinct from 'true'), '[]')) from jsonb_array_elements(checks) x, jsonb_each_text(x.value) t);
end $test$;
