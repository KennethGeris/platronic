-- Platoric — restaurant-wide default tax with optional item overrides
--
-- A restaurant now has one published tax percentage in Settings. Menu items
-- keep their tax_rate_bps column only as an optional override: NULL means
-- "use the restaurant default". Non-NULL values win, so a restaurant can still
-- give a specific item a different rate.
--
-- Backfill keeps existing tax behavior: the restaurant default becomes the
-- most common positive item rate (or 5% when there are none), and positive items
-- already using that rate are switched to the inherited NULL value. Explicit
-- 0% overrides are preserved so a later default change cannot make them taxable.
-- Historical orders keep their stored tax_cents snapshot and are never rewritten.
--
-- DDL is idempotent. The data backfill runs once only: without the marker, a
-- second run could lower a restaurant's default from a later owner-chosen rate
-- back to the legacy item rate. Migration 0017 seeds the marker on databases
-- where this file already ran before the marker existed.

create table if not exists public.applied_data_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);

alter table public.applied_data_migrations enable row level security;
revoke all on table public.applied_data_migrations from public, anon, authenticated;
grant all on table public.applied_data_migrations to service_role;

alter table public.restaurants
  add column if not exists default_tax_rate_bps integer not null default 500;

alter table public.restaurants
  drop constraint if exists restaurants_default_tax_rate_check;
alter table public.restaurants
  add constraint restaurants_default_tax_rate_check check (
    default_tax_rate_bps >= 0 and default_tax_rate_bps <= 3000
  );

do $do$
begin
  if exists (
    select 1 from public.applied_data_migrations
    where name = '0014_default_tax_backfill'
  ) then
    return;
  end if;

  update public.restaurants r
  set default_tax_rate_bps = coalesce(
    (
      select m.tax_rate_bps
      from public.menu_items m
      where m.restaurant_id = r.id
        and m.tax_rate_bps > 0
      group by m.tax_rate_bps
      order by count(*) desc, m.tax_rate_bps desc
      limit 1
    ),
    500
  )
  where r.default_tax_rate_bps = 500;

  alter table public.menu_items
    alter column tax_rate_bps drop default,
    alter column tax_rate_bps drop not null;

  update public.menu_items m
  set tax_rate_bps = null
  where m.tax_rate_bps > 0
    and m.tax_rate_bps = (
      select r.default_tax_rate_bps
      from public.restaurants r
      where r.id = m.restaurant_id
    );

  insert into public.applied_data_migrations (name)
  values ('0014_default_tax_backfill');
end
$do$;

comment on column public.restaurants.default_tax_rate_bps is
  'Default tax in basis points for new orders (500 = 5%). Menu item overrides win when set.';
comment on column public.menu_items.tax_rate_bps is
  'Optional per-item tax override in basis points (500 = 5%). NULL inherits restaurants.default_tax_rate_bps.';

-- Rollback (manual, in a maintenance window):
--   update public.menu_items
--   set tax_rate_bps = (
--     select r.default_tax_rate_bps
--     from public.restaurants r
--     where r.id = menu_items.restaurant_id
--   )
--   where tax_rate_bps is null;
--   alter table public.menu_items
--     alter column tax_rate_bps set default 500,
--     alter column tax_rate_bps set not null;
--   alter table public.restaurants drop constraint if exists restaurants_default_tax_rate_check;
--   alter table public.restaurants drop column if exists default_tax_rate_bps;
