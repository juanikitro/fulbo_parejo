-- Apply after the T4 bootstrap and before repository migrations.
create role authenticator login noinherit;
grant anon, authenticated, service_role to authenticator;
alter role authenticator password :'rest_pass';
create or replace function auth.uid() returns uuid language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub'
  )::uuid
$$;
