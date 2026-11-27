-- Platoric — service role privileges
--
-- Some Supabase projects do not grant the service_role explicit table
-- privileges. RLS is bypassed by service_role, but PostgreSQL privileges are
-- still required. Signup and controlled public flows use the service role to
-- insert users and memberships, so grant it full access to public objects.

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;

-- Keep the same privileges for tables/functions added by later migrations.
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on functions to service_role;
