-- Defence in depth for every SECURITY DEFINER function of the application schemas.
--
-- When pg_temp is not listed in search_path, PostgreSQL searches the caller's temporary schema
-- FIRST for relations. A session able to run arbitrary SQL could create a temporary table named
-- like an application table (for example `players`) and make a definer function read it instead
-- of the real one. PostgREST clients cannot create temporary tables, so this is not reachable
-- through the API, but any future direct SQL access would be. Listing pg_temp explicitly as the
-- last entry closes it without changing how any function resolves its own objects.
--
-- The rewrite keeps each function's current search_path and only appends pg_temp, so it is
-- idempotent and does not alter behaviour. Functions created later must declare
-- `set search_path = <schema>, pg_temp` themselves; supabase/tests/definer_search_path.sql
-- fails when one does not.
do $migration$
declare
  v_function record;
  v_path text;
begin
  for v_function in
    select p.oid::regprocedure as signature,
           (select substr(setting, length('search_path=') + 1)
            from unnest(coalesce(p.proconfig, '{}')) setting
            where setting like 'search_path=%') as current_path
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.prosecdef and n.nspname in ('fulbo_parejo', 'match_proposal_private')
  loop
    if v_function.current_path is null then
      raise exception 'fulbo: security definer % has no search_path', v_function.signature;
    end if;
    if v_function.current_path ~ '(^|,\s*)pg_temp\s*$' then
      continue;
    end if;
    v_path := case
      when v_function.current_path in ('', '""') then 'pg_temp'
      else v_function.current_path || ', pg_temp'
    end;
    execute format('alter function %s set search_path = %s', v_function.signature, v_path);
  end loop;
end
$migration$;
