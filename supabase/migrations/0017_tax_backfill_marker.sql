-- Platoric — mark the 0014 tax backfill as applied on existing databases
--
-- Migration 0014 now records a one-time marker before running its data
-- backfill. Databases that applied an older copy of 0014 never created that
-- marker, so this migration seeds it without changing any data. Future reruns
-- of 0014 then safely skip the backfill instead of overwriting a
-- restaurant-owner-chosen tax default.
--
-- Every statement is idempotent.

create table if not exists public.applied_data_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);

alter table public.applied_data_migrations enable row level security;
revoke all on table public.applied_data_migrations from public, anon, authenticated;
grant all on table public.applied_data_migrations to service_role;

insert into public.applied_data_migrations (name)
select '0014_default_tax_backfill'
where not exists (
  select 1 from public.applied_data_migrations
  where name = '0014_default_tax_backfill'
);

comment on table public.applied_data_migrations is
  'One-time data backfill markers. Writes are service_role only; no client policies exist.';
