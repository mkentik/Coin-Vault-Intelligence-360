-- Phase 3 acceptance checks for a REAL project (staging). One statement: it creates temporary accounts,
-- checks everything as those accounts, and ends with an exception, so the database undoes every change.
-- The "error" it returns is the report: JSON {"pass": n, "fail": n, "checks": [...]}.
do $test$
declare
  me text := current_user;
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); adm uuid := gen_random_uuid(); p uuid := gen_random_uuid(); t uuid := gen_random_uuid();
  u uuid; r jsonb; x text; n bigint; other bigint; keep bigint; est bigint; h text; q text; checks jsonb := '[]'; before_md5 text; other_users bigint; led bigint; bal int;
begin
  select md5(coalesce(string_agg(to_jsonb(v)::text, '' order by v.user_id, v.id), '')), count(*) into before_md5, other from public.vault_items v;
  select count(*) into other_users from auth.users;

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

  foreach u in array array[a, b, adm, p, t] loop
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'tmp-' || u || '@example.test', now(), now(), now());
  end loop;
  insert into public.user_roles (user_id, role) values (adm, 'admin');
  insert into public.subscriptions (user_id, plan_id, status) values (p, 'intelligence', 'test');

  -- ---- isolation ----
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.set_consent('cloud_storage', true, 'test')::text$q$);
  x := pg_temp.call(a, 'aal1', 'authenticated', $q$select public.sync_vault('[{"id":"tmp-item","base":0,"deleted":false,"name":"secret of A","category":"Νομίσματα","cost_cents":100,"value_cents":200,"notes":"private"}]')::text$q$);
  select count(*) into n from public.vault_items where user_id = a;
  checks := checks || jsonb_build_array(jsonb_build_array('isolation: a member can save an own item', n = 1, left(x, 80)));
  x := pg_temp.call(b, 'aal1', 'authenticated', 'select count(*) from public.vault_items');
  checks := checks || jsonb_build_array(jsonb_build_array('isolation: another member sees 0 items, including the real ones', x = '0', x));
  foreach h in array array['profiles', 'user_roles', 'consents', 'subscriptions', 'credit_ledger', 'discovery_passes'] loop
    x := pg_temp.call(b, 'aal1', 'authenticated', format('select count(*) from public.%I where to_jsonb(%I) ->> %L is distinct from %L', h, h, case h when 'profiles' then 'id' else 'user_id' end, b));
    checks := checks || jsonb_build_array(jsonb_build_array('isolation: no rows of others in ' || h, x = '0', x));
  end loop;
  x := pg_temp.call(b, 'aal1', 'authenticated', $q$select public.export_my_data()::text$q$);
  checks := checks || jsonb_build_array(jsonb_build_array('isolation: export holds only the own account', x::jsonb -> 'account' ->> 'id' = b::text and x::jsonb -> 'vault_items' = '[]' and position('secret of A' in x) = 0, 'items ' || (x::jsonb -> 'vault_items')::text));
  foreach q in array array['insert into public.vault_items (user_id, id, name, category, cost_cents, value_cents) values (''' || a || ''', ''hack'', ''x'', ''coins'', 0, 0)',
      'update public.vault_items set name = ''x'' where user_id = ''' || a || '''', 'delete from public.vault_items where user_id = ''' || a || '''',
      'update public.credit_ledger set delta = 999 where true', 'insert into public.credit_ledger (user_id, delta, reason, idempotency_key) values (''' || b || ''', 999, ''x'', ''x'')',
      'insert into public.user_roles (user_id, role) values (''' || b || ''', ''admin'')', 'update public.plans set monthly_cents = 1 where true'] loop
    x := pg_temp.call(b, 'aal1', 'authenticated', q);
    checks := checks || jsonb_build_array(jsonb_build_array('isolation: refused: ' || split_part(q, ' (', 1), x like 'ERR:permission denied%', left(x, 80)));
  end loop;
  select count(*) into n from public.vault_items where user_id = a and name = 'secret of A';
  checks := checks || jsonb_build_array(jsonb_build_array('isolation: the item of A is unchanged', n = 1, n));
  x := pg_temp.call(null, null, 'anon', 'select count(*) from public.vault_items');
  checks := checks || jsonb_build_array(jsonb_build_array('visitors cannot read collections', x like 'ERR:permission denied%', left(x, 80)));

  -- ---- permissions ----
  foreach h in array array['ai.settings', 'ai.spend_ledger', 'ai.reservations', 'ai.cache', 'ai.trial_claims', 'audit.log', 'market.messages', 'backup_before_phase3.vault_items'] loop
    x := pg_temp.call(b, 'aal2', 'authenticated', 'select count(*) from ' || h);
    checks := checks || jsonb_build_array(jsonb_build_array('members cannot read ' || h, x like 'ERR:permission denied%' or to_regclass(h) is null, left(x, 80)));
  end loop;
  foreach q in array array[format('select public.ai_reserve(%L, ''identify'', ''k'', ''h'', false, 0)', b), format('select public.ai_lookup(%L, ''identify'', ''h'')', a),
      'select public.ai_settle(gen_random_uuid(), ''ok'', 0, 0, 0, 0, 0, ''{}'', null)', 'select public.before_user_created(''{}'')'] loop
    x := pg_temp.call(b, 'aal2', 'authenticated', q);
    checks := checks || jsonb_build_array(jsonb_build_array('members cannot call ' || substring(q from 'public\.(\w+)'), x like 'ERR:permission denied%', left(x, 80)));
  end loop;
  foreach q in array array['select public.admin_ai_dashboard()::text', 'select public.admin_ai_configure(''{"kill_switch":false}'')::text', 'select public.admin_ai_plan(''starter'', 1, 1, 1)::text',
      'select public.admin_ai_entitlement(''starter'', 1, 1, 1)::text', 'select public.admin_ai_reconcile(''sim'', current_date, 0, '''')::text', 'select count(*)::text from public.admin_list_users()'] loop
    x := pg_temp.call(b, 'aal2', 'authenticated', q);
    checks := checks || jsonb_build_array(jsonb_build_array('member refused: ' || substring(q from 'public\.(\w+)'), x = 'ERR:admin_requires_role_and_mfa', left(x, 80)));
    x := pg_temp.call(adm, 'aal1', 'authenticated', q);
    checks := checks || jsonb_build_array(jsonb_build_array('administrator without second factor refused: ' || substring(q from 'public\.(\w+)'), x = 'ERR:admin_requires_role_and_mfa', left(x, 80)));
  end loop;

  -- ---- Discovery Pass ----
  x := pg_temp.call(t, 'aal1', 'authenticated', 'select public.start_discovery_pass()::text');
  select count(*) into n from public.discovery_passes where user_id = t and expires_at - started_at between interval '7 days' - interval '1 minute' and interval '7 days' + interval '1 minute';
  checks := checks || jsonb_build_array(jsonb_build_array('Discovery Pass: 3 credits for 7 days', n = 1 and public.credit_balance(t) = 3, left(x, 80)));
  x := pg_temp.call(t, 'aal1', 'authenticated', 'select public.start_discovery_pass()::text');
  checks := checks || jsonb_build_array(jsonb_build_array('Discovery Pass: second one refused', x = 'ERR:pass_already_used', x));
  update auth.users set email = replace(email, '@', '+again@') where id = b;
  insert into ai.trial_claims (email_hash) select ai.email_hash(email) from auth.users where id = b;
  x := pg_temp.call(b, 'aal1', 'authenticated', 'select public.start_discovery_pass()::text');
  checks := checks || jsonb_build_array(jsonb_build_array('Discovery Pass: same email under another account refused', x = 'ERR:pass_already_used', x));
  update ai.settings set trial_starts_per_day = 0 where id = 1;
  x := pg_temp.call(a, 'aal1', 'authenticated', 'select public.start_discovery_pass()::text');
  checks := checks || jsonb_build_array(jsonb_build_array('Discovery Pass: daily limit of new trials', x = 'ERR:trial_rate_limited', x));
  update ai.settings set trial_starts_per_day = 20, trial_pool_monthly_micro = 0 where id = 1;
  x := pg_temp.call(a, 'aal1', 'authenticated', 'select public.start_discovery_pass()::text');
  checks := checks || jsonb_build_array(jsonb_build_array('Discovery Pass: closed when its fund is empty', x = 'ERR:trial_budget_unavailable', x));
  update ai.settings set trial_pool_monthly_micro = 1500000 where id = 1;

  -- ---- spending engine (as the server) ----
  select kill_switch::text into x from ai.settings;
  checks := checks || jsonb_build_array(jsonb_build_array('kill switch is on', x = 'true', x));
  r := public.ai_reserve(t, 'identify', 'key-0', 'h0', false, 0);
  checks := checks || jsonb_build_array(jsonb_build_array('kill switch refuses every request', r ->> 'reason' = 'kill_switch' and public.credit_balance(t) = 3, r));
  x := pg_temp.call(adm, 'aal2', 'authenticated', $q$select public.admin_ai_configure('{"kill_switch":false}')::text$q$);
  select (not kill_switch)::text into x from ai.settings;
  checks := checks || jsonb_build_array(jsonb_build_array('administrator with second factor can switch', x = 'true', x));

  r := public.ai_reserve(t, 'identify', 'key-1', 'h1', false, 0); est := (r ->> 'reserved_micro')::bigint;
  checks := checks || jsonb_build_array(jsonb_build_array('reservation: worst case held, 1 credit taken, simulated provider', (r ->> 'ok')::boolean and est > 0 and r ->> 'provider' = 'sim' and public.credit_balance(t) = 2, r));
  checks := checks || jsonb_build_array(jsonb_build_array('second request at the same time refused', public.ai_reserve(t, 'identify', 'key-2', 'h2', false, 0) ->> 'reason' = 'request_in_flight', ''));
  checks := checks || jsonb_build_array(jsonb_build_array('same key does not charge again', (public.ai_reserve(t, 'identify', 'key-1', 'h1', false, 0) ->> 'replay')::boolean and public.credit_balance(t) = 2, ''));
  checks := checks || jsonb_build_array(jsonb_build_array('same key with other input refused', public.ai_reserve(t, 'identify', 'key-1', 'hX', false, 0) ->> 'reason' = 'idempotency_conflict', ''));
  r := public.ai_settle((r ->> 'id')::uuid, 'ok', 300, 120, 0, 0, 5, '{"simulated":true}', null);
  select coalesce(sum(amount_micro), 0) into led from ai.spend_ledger where user_id = t;
  checks := checks || jsonb_build_array(jsonb_build_array('settlement: ledger equals the actual cost, below the estimate', led = (r ->> 'actual_micro')::bigint and led < est, jsonb_build_object('estimate', est, 'actual', led)));
  checks := checks || jsonb_build_array(jsonb_build_array('saved answer is found for its owner only', public.ai_lookup(t, 'identify', 'h1') ->> 'source' = 'cache' and public.ai_lookup(a, 'identify', 'h1') is null, ''));

  r := public.ai_reserve(t, 'identify', 'key-3', 'h3', false, 0);
  perform public.ai_settle((r ->> 'id')::uuid, 'unknown', null, null, null, 1, 5, null, 'timeout');
  select sum(amount_micro) into keep from ai.spend_ledger where reservation_id = (r ->> 'id')::uuid;
  checks := checks || jsonb_build_array(jsonb_build_array('timeout: worst case stays counted, credit comes back', keep = est and public.credit_balance(t) = 2, keep));
  r := public.ai_reserve(t, 'identify', 'key-4', 'h4', false, 0);
  perform public.ai_settle((r ->> 'id')::uuid, 'failed_unbilled', null, null, null, 0, 5, null, 'provider_error');
  select sum(amount_micro) into keep from ai.spend_ledger where reservation_id = (r ->> 'id')::uuid;
  checks := checks || jsonb_build_array(jsonb_build_array('unbilled failure: money and credit come back', keep = 0 and public.credit_balance(t) = 2, keep));

  -- every limit, one at a time
  update ai.settings set global_daily_cap_micro = 0 where id = 1;
  checks := checks || jsonb_build_array(jsonb_build_array('limit: whole service per day', public.ai_reserve(t, 'identify', 'key-5', 'h5', false, 0) ->> 'reason' = 'global_daily_limit', ''));
  update ai.settings set global_daily_cap_micro = 1000000, global_monthly_cap_micro = 0 where id = 1;
  checks := checks || jsonb_build_array(jsonb_build_array('limit: whole service per month', public.ai_reserve(t, 'identify', 'key-5', 'h5', false, 0) ->> 'reason' = 'global_monthly_limit', ''));
  update ai.settings set global_monthly_cap_micro = 20000000, user_daily_cap_micro = 0 where id = 1;
  checks := checks || jsonb_build_array(jsonb_build_array('limit: member per day', public.ai_reserve(t, 'identify', 'key-5', 'h5', false, 0) ->> 'reason' = 'user_daily_limit', ''));
  update ai.settings set user_daily_cap_micro = 500000, user_monthly_cap_micro = 0 where id = 1;
  checks := checks || jsonb_build_array(jsonb_build_array('limit: member per month', public.ai_reserve(t, 'identify', 'key-5', 'h5', false, 0) ->> 'reason' = 'user_monthly_limit', ''));
  update ai.settings set user_monthly_cap_micro = 8000000, trial_total_cap_micro = 1 where id = 1;
  checks := checks || jsonb_build_array(jsonb_build_array('limit: total per trial', public.ai_reserve(t, 'identify', 'key-5', 'h5', false, 0) ->> 'reason' = 'trial_limit', ''));
  update ai.settings set trial_total_cap_micro = 30000, trial_pool_monthly_micro = 1 where id = 1;
  checks := checks || jsonb_build_array(jsonb_build_array('limit: fund of all trials', public.ai_reserve(t, 'identify', 'key-5', 'h5', false, 0) ->> 'reason' = 'trial_budget_unavailable', ''));
  update ai.settings set trial_pool_monthly_micro = 1500000 where id = 1;
  begin update ai.settings set trial_total_cap_micro = 30001 where id = 1; x := 'accepted'; exception when check_violation then x := 'refused'; end;
  checks := checks || jsonb_build_array(jsonb_build_array('a trial can never be allowed more than 0.03 EUR', x = 'refused', x));
  update ai.entitlements set daily_cap_micro = 0 where key = 'intelligence';
  checks := checks || jsonb_build_array(jsonb_build_array('limit: subscription plan', public.ai_reserve(p, 'identify', 'key-5', 'h5', false, 0) ->> 'reason' = 'user_daily_limit', ''));
  update ai.entitlements set daily_cap_micro = 400000 where key = 'intelligence';

  checks := checks || jsonb_build_array(jsonb_build_array('advanced model refused in a trial', public.ai_reserve(t, 'identify', 'key-6', 'h6', true, 0) ->> 'reason' = 'advanced_not_permitted', ''));
  bal := public.credit_balance(p); r := public.ai_reserve(p, 'identify', 'key-6', 'h6', true, 0);
  checks := checks || jsonb_build_array(jsonb_build_array('plan: 80 credits this month, advanced model costs 3', bal = 80 and r ->> 'model' = 'sim-advanced' and public.credit_balance(p) = 77, r));
  perform public.ai_settle((r ->> 'id')::uuid, 'ok', 1000000, 1000000, 0, 0, 5, '{}', null);
  select kill_switch::text into x from ai.settings;
  checks := checks || jsonb_build_array(jsonb_build_array('cost above the estimate closes the kill switch', x = 'true', x));
  update ai.settings set kill_switch = false where id = 1;
  delete from ai.cache where user_id = p;

  checks := checks || jsonb_build_array(jsonb_build_array('no pass, plan or credits: refused', public.ai_reserve(a, 'identify', 'key-7', 'h7', false, 0) ->> 'reason' = 'no_entitlement', ''));
  perform ai.spend_credits(t, 2, gen_random_uuid(), 'test');
  checks := checks || jsonb_build_array(jsonb_build_array('insufficient credits refused', public.ai_reserve(t, 'identify', 'key-8', 'h8', false, 0) ->> 'reason' = 'insufficient_credits', ''));
  update public.discovery_passes set started_at = now() - interval '8 days', expires_at = now() - interval '1 day' where user_id = t;
  checks := checks || jsonb_build_array(jsonb_build_array('expired trial refused', public.ai_reserve(t, 'identify', 'key-9', 'h9', false, 0) ->> 'reason' = 'trial_expired', ''));
  update public.profiles set suspended = true where id = p;
  checks := checks || jsonb_build_array(jsonb_build_array('suspended account refused', public.ai_reserve(p, 'identify', 'key-9', 'h9', false, 0) ->> 'reason' = 'account_unavailable', ''));
  update public.profiles set suspended = false where id = p;

  -- mock mode and payments
  update ai.providers set enabled = (id = 'anthropic') where true;
  update ai.models set enabled = true, validated = true where provider_id = 'anthropic';
  checks := checks || jsonb_build_array(jsonb_build_array('a real provider stays closed even if somebody enables it', public.ai_reserve(p, 'identify', 'key-10', 'h10', false, 0) ->> 'reason' = 'external_budget_zero', ''));
  begin update ai.budgets set cap_micro_eur = 1 where true; x := 'accepted'; exception when check_violation then x := 'refused'; end;
  checks := checks || jsonb_build_array(jsonb_build_array('external budget cannot be raised above 0', x = 'refused', x));
  begin update public.plans set purchasable = true where true; x := 'accepted'; exception when check_violation then x := 'refused'; end;
  checks := checks || jsonb_build_array(jsonb_build_array('plans cannot be put on sale', x = 'refused', x));
  begin insert into public.subscriptions (user_id, plan_id, status) values (a, 'starter', 'active'); x := 'accepted'; exception when check_violation then x := 'refused'; end;
  checks := checks || jsonb_build_array(jsonb_build_array('no paid subscription can exist', x = 'refused', x));

  -- ledgers
  foreach q in array array['update ai.spend_ledger set amount_micro = 0 where true', 'delete from ai.spend_ledger where true', 'truncate ai.spend_ledger', 'update public.credit_ledger set delta = 0 where true'] loop
    x := pg_temp.call(null, null, me, q);
    checks := checks || jsonb_build_array(jsonb_build_array('ledger refuses: ' || q, x like 'ERR:%append_only%', left(x, 80)));
  end loop;

  -- administrator
  x := pg_temp.call(adm, 'aal2', 'authenticated', 'select public.admin_ai_dashboard()::text');
  checks := checks || jsonb_build_array(jsonb_build_array('administrator dashboard works and shows no collection contents', x like '{%' and position('secret of A' in x) = 0 and (x::jsonb -> 'spend' ->> 'external_month_micro') = '0', left(x, 60)));
  x := pg_temp.call(adm, 'aal2', 'authenticated', 'select public.admin_ai_plan(''starter'', 349, 3499, 16)::text');
  select count(*) into n from public.plans where id = 'starter' and monthly_cents = 349 and annual_cents = 3499 and monthly_credits = 16;
  checks := checks || jsonb_build_array(jsonb_build_array('administrator can change prices and credits', n = 1, x));
  select count(*) into n from audit.log where actor_id = adm;
  checks := checks || jsonb_build_array(jsonb_build_array('administrator actions are recorded', n = 2, n));

  -- the member's own rights
  x := pg_temp.call(a, 'aal1', 'authenticated', 'select public.delete_my_account(''DELETE'')::text');
  select count(*) into n from public.vault_items where user_id = a;
  checks := checks || jsonb_build_array(jsonb_build_array('account deletion removes the collection', n = 0 and not exists (select 1 from auth.users where id = a), left(x, 80)));

  select md5(coalesce(string_agg(to_jsonb(v)::text, '' order by v.user_id, v.id), '')) into x from public.vault_items v where user_id not in (b, adm, p, t);
  checks := checks || jsonb_build_array(jsonb_build_array('the real collections were not touched', x = before_md5 and other = (select count(*) from public.vault_items), other || ' items'));

  raise exception '%', jsonb_build_object('pass', (select count(*) from jsonb_array_elements(checks) c where (c ->> 1)::boolean),
    'fail', (select count(*) from jsonb_array_elements(checks) c where (c ->> 1)::boolean is not true),
    'failed', (select jsonb_agg(c) from jsonb_array_elements(checks) c where (c ->> 1)::boolean is not true),
    'names', (select jsonb_agg(c ->> 0) from jsonb_array_elements(checks) c));
end $test$;
