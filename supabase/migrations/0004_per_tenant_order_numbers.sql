-- Platoric — per-restaurant order numbers
--
-- 0001 used a global identity on orders.order_number, so order numbers leaked
-- tenant activity (tenant B could infer tenant A's order volume) and required a
-- single global sequence. This migration keeps every existing order_number
-- untouched and replaces the identity with a small counter row per restaurant.
--
-- Concurrency: the counter row is UPDATEd under a row lock, so concurrent
-- inserts for the same restaurant serialize on that row while different
-- restaurants never contend. A UNIQUE (restaurant_id, order_number) constraint
-- is the final guard. Gaps are expected (replayed order ids and rolled-back
-- transactions also reserve numbers).
--
-- No application changes are required; omitted order_number values are filled
-- by a BEFORE INSERT trigger. Existing numbers are globally unique from the old
-- identity; new numbers are only guaranteed unique within a restaurant.

-- ---------------------------------------------------------------------------
-- Counter table
-- ---------------------------------------------------------------------------

create table if not exists public.restaurant_order_counters (
  restaurant_id uuid primary key
    references public.restaurants (id) on delete cascade,
  next_order_number bigint not null default 1 check (next_order_number > 0),
  updated_at timestamptz not null default now()
);

comment on table public.restaurant_order_counters is
  'Durable next order number per restaurant; writes are serialized by row lock.';

-- Give every existing restaurant a row, then raise it past that restaurant's
-- highest existing order number. This preserves all historical values.
insert into public.restaurant_order_counters (restaurant_id, next_order_number)
select r.id, 1
from public.restaurants r
on conflict (restaurant_id) do nothing;

update public.restaurant_order_counters c
set next_order_number = greatest(
      c.next_order_number,
      coalesce(m.max_order_number + 1, c.next_order_number)
    ),
    updated_at = now()
from (
  select restaurant_id, max(order_number) as max_order_number
  from public.orders
  group by restaurant_id
) m
where m.restaurant_id = c.restaurant_id;

-- New restaurants are covered by the trigger's upsert; no extra trigger needed.

-- ---------------------------------------------------------------------------
-- Replace the identity with a per-tenant unique constraint
-- ---------------------------------------------------------------------------

alter table public.orders alter column order_number drop identity if exists;
alter table public.orders alter column order_number drop default;

do $do$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'orders_restaurant_order_number_key'
      and conrelid = 'public.orders'::regclass::oid
  ) then
    alter table public.orders
      add constraint orders_restaurant_order_number_key
      unique (restaurant_id, order_number);
  end if;
end
$do$;

-- ---------------------------------------------------------------------------
-- Trigger
-- ---------------------------------------------------------------------------

-- SECURITY DEFINER avoids granting authenticated users write access to the
-- counter table; the function only touches that table and returns the number.
create or replace function public.assign_per_restaurant_order_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  -- Insert the tenant's counter if it does not exist yet. Concurrent inserts
  -- wait here; the loser then takes the UPDATE lock below.
  insert into public.restaurant_order_counters (restaurant_id, next_order_number)
  values (new.restaurant_id, 1)
  on conflict (restaurant_id) do nothing;

  if new.order_number is null then
    update public.restaurant_order_counters c
    set next_order_number = c.next_order_number + 1,
        updated_at = now()
    where c.restaurant_id = new.restaurant_id
    returning c.next_order_number - 1 into new.order_number;
  else
    -- Explicit values (e.g. manual imports) must not let the counter fall
    -- behind and collide on the next automatic insert.
    update public.restaurant_order_counters c
    set next_order_number = new.order_number + 1,
        updated_at = now()
    where c.restaurant_id = new.restaurant_id
      and c.next_order_number <= new.order_number + 1;
  end if;

  return new;
end
$fn$;

revoke all on function public.assign_per_restaurant_order_number() from public;
grant execute on function public.assign_per_restaurant_order_number()
  to authenticated, service_role;

drop trigger if exists assign_per_restaurant_order_number on public.orders;
create trigger assign_per_restaurant_order_number
before insert on public.orders
for each row execute function public.assign_per_restaurant_order_number();

-- Counters reveal order volume, so authenticated clients must not read them;
-- only the SECURITY DEFINER trigger writes them. service_role retains access
-- through the default privileges in 0002.
revoke all on public.restaurant_order_counters from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Rollback (manual, in a maintenance window)
-- ---------------------------------------------------------------------------
--
--   drop trigger if exists assign_per_restaurant_order_number on public.orders;
--   drop function if exists public.assign_per_restaurant_order_number();
--   drop table if exists public.restaurant_order_counters;
--   alter table public.orders
--     drop constraint if exists orders_restaurant_order_number_key;
--
--   -- Restore the global identity and resume above the largest number now in
--   -- use. Per-tenant counters may have produced cross-tenant duplicates, so
--   -- check `select order_number, count(*) from public.orders group by 1
--   -- having count(*) > 1` before adding a global unique constraint.
--   alter table public.orders
--     alter column order_number add generated by default as identity;
--   select setval(
--     pg_get_serial_sequence('public.orders', 'order_number'),
--     (select coalesce(max(order_number), 0) from public.orders) + 1,
--     false
--   );
--
-- Dropping the identity in this migration may leave its old owned sequence
-- behind; drop that sequence only after confirming nothing else uses it.
