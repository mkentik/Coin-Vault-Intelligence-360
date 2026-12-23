-- Hybrid storage (migration 12), checks for a REAL project (staging). It ends with an exception, so the database undoes everything.
-- The "error" it returns is the report: {"pass": n, "failed": [...], ...}. 1,000 temporary accounts, no file is uploaded.
do $test$
declare ids uuid[]; a uuid; r jsonb; checks jsonb := '[]'; before_md5 text; t timestamptz; ms numeric; i int; n int := 0; real_bytes bigint;
  mk text := $q${"id":"%s","module":"vault","ref":"tmp-1","role":"front","files":[%s]}$q$; th text := '{"kind":"thumb","mime":"image/webp","bytes":%s,"width":1,"height":1,"sha256":"%s"}'; hd text := ',{"kind":"hd","mime":"image/webp","bytes":%s,"width":1,"height":1,"sha256":"%s"}';
begin
  select md5((select coalesce(string_agg(to_jsonb(v)::text, '' order by v.user_id, v.id), '') from public.vault_items v) || (select coalesce(string_agg(to_jsonb(x)::text, '' order by x.id), '') from media.files x)) into before_md5;
  select media.provider_bytes() into real_bytes;
  perform media.check_provider(true);
  checks := checks || jsonb_build_object('own list equals the provider', media.occupied() >= real_bytes and (select drift = 0 from media.provider_state));
  checks := checks || jsonb_build_object('counters equal the files', not exists (select 1 from media.space s where thumb_bytes + full_bytes <> (select coalesce(sum(bytes), 0) from media.files f where f.user_id = s.user_id)));
  begin update media.settings set global_cap_bytes = 950000001 where id = 1; checks := checks || jsonb_build_object('more than 950 MB refused', false);
  exception when check_violation then checks := checks || jsonb_build_object('more than 950 MB refused', true); end;
  update media.settings set uploads_open = true, sync_open = true, global_day_upload_bytes = greatest(global_day_upload_bytes, 40000000) where id = 1;
  ids := array(select gen_random_uuid() from generate_series(1, 1000));
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at) select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'tmp-' || u || '@example.test', now(), now(), now() from unnest(ids) u;
  insert into public.vault_items (user_id, id, name, category, cost_cents, value_cents, notes, details) select u, 'tmp-1', 'x', 'Νομίσματα', 1, 1, '', '{}' from unnest(ids) u;
  checks := checks || jsonb_build_object('no place above the limit of accounts', not media.has_place());
  t := clock_timestamp();
  for i in 1..1000 loop
    r := public.media_reserve(ids[i], format(mk, gen_random_uuid(), format(th, 30000, md5(ids[i]::text)))::jsonb); if (r->>'ok')::boolean then n := n + 1; end if;
  end loop;
  ms := extract(epoch from clock_timestamp() - t); -- seconds for 1,000 = milliseconds for one
  checks := checks || jsonb_build_object('1,000 members reserve', n = 1000);
  a := ids[1]; perform media.check_provider(true);
  update media.settings set other_projects_bytes = 0 where id = 1; update media.settings set other_projects_bytes = 900000000 - 100 - media.occupied() where id = 1;
  r := public.media_reserve(a, format(mk, gen_random_uuid(), format(th, 50, 'b') || format(hd, 51, 'c'))::jsonb); checks := checks || jsonb_build_object('900 MB closes larger copies', r->>'reason' = 'full_closed');
  r := public.media_reserve(a, format(mk, gen_random_uuid(), format(th, 1000, 'd'))::jsonb); checks := checks || jsonb_build_object('900 MB lets thumbnails in', r->>'state' = 'reserved');
  update media.settings set other_projects_bytes = other_projects_bytes + 950000000 - 1000 - media.occupied() where id = 1;
  r := public.media_reserve(a, format(mk, gen_random_uuid(), format(th, 1000, 'e'))::jsonb); checks := checks || jsonb_build_object('exactly 950 MB', r->>'state' = 'reserved' and media.occupied() = 950000000);
  r := public.media_reserve(a, format(mk, gen_random_uuid(), format(th, 1, 'f'))::jsonb); checks := checks || jsonb_build_object('950 MB blocks everything', r->>'reason' = 'platform_limit');
  checks := checks || jsonb_build_object('alerts written', (select count(*) >= 2 from media.alerts));
  checks := checks || jsonb_build_object('members cannot read the figures', not has_table_privilege('authenticated', 'media.space', 'select') and not has_table_privilege('authenticated', 'media.alerts', 'select') and not has_function_privilege('anon', 'public.admin_media_check()', 'execute'));
  checks := checks || jsonb_build_object('other data unchanged', before_md5 = md5((select coalesce(string_agg(to_jsonb(v)::text, '' order by v.user_id, v.id), '') from public.vault_items v where not user_id = any (ids)) || (select coalesce(string_agg(to_jsonb(x)::text, '' order by x.id), '') from media.files x where not user_id = any (ids))));
  raise exception '%', (select jsonb_build_object('pass', count(*) filter (where t2.value = 'true'), 'failed', coalesce(jsonb_agg(t2.key) filter (where t2.value is distinct from 'true'), '[]'), 'ms_for_one_reservation', round(ms, 2), 'provider_bytes', real_bytes) from jsonb_array_elements(checks) c, jsonb_each_text(c.value) t2);
end $test$;
