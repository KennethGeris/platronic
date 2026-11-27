-- Platoric — composite foreign keys at the tenant boundary
--
-- 0001 used single-column foreign keys, so a child row in restaurant A could
-- point at a parent row in restaurant B whenever a caller bypassed RLS (for
-- example the service role used by the public QR order flow). These
-- constraints turn the tenant boundary into a database invariant: for every
-- new or updated child row, child.restaurant_id must equal the parent's
-- restaurant_id.
--
-- This migration is non-destructive. No rows are deleted, and no tenant values
-- are rewritten (except backfilling the new order_items.restaurant_id column
-- from its parent order). Constraints over legacy child tables are added
-- NOT VALID so a pre-existing cross-tenant row cannot make the migration fail;
-- NOT VALID constraints still reject new writes. Run the optional checks at the
-- bottom, repair any legacy rows, then VALIDATE CONSTRAINT when ready.
--
-- Requires PostgreSQL 15+ for `ON DELETE SET NULL (column)` (Supabase PG15+).

-- ---------------------------------------------------------------------------
-- Parent uniqueness required by composite foreign keys
-- ---------------------------------------------------------------------------

-- `id` is already a primary key. Adding (id, restaurant_id) is a safe,
-- additive unique constraint that lets children reference both columns.
do $do$
declare
  parent_table text;
  constraint_name text;
begin
  foreach parent_table in array array[
    'menu_categories', 'menu_items', 'dining_tables', 'customers', 'orders'
  ] loop
    constraint_name := parent_table || '_id_restaurant_key';
    if not exists (
      select 1
      from pg_constraint
      where conname = constraint_name
        and conrelid = to_regclass(format('public.%I', parent_table))::oid
    ) then
      execute format(
        'alter table public.%I add constraint %I unique (id, restaurant_id)',
        parent_table,
        constraint_name
      );
    end if;
  end loop;
end
$do$;

-- ---------------------------------------------------------------------------
-- order_items: add the tenant column, backfill it, keep it in sync
-- ---------------------------------------------------------------------------

-- The public QR insert does not send restaurant_id, so a BEFORE trigger fills
-- it from the parent order (and overrides any client-supplied value). This is
-- a DB-level fix; no application compensation is needed.
alter table public.order_items add column if not exists restaurant_id uuid;

update public.order_items oi
set restaurant_id = o.restaurant_id
from public.orders o
where oi.order_id = o.id
  and oi.restaurant_id is null;

create or replace function public.set_order_items_restaurant_id()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  select o.restaurant_id
  into new.restaurant_id
  from public.orders o
  where o.id = new.order_id;

  if new.restaurant_id is null then
    raise exception 'order_items.order_id % has no parent order', new.order_id;
  end if;

  return new;
end
$fn$;

drop trigger if exists set_order_items_restaurant_id on public.order_items;
create trigger set_order_items_restaurant_id
before insert or update of order_id, restaurant_id on public.order_items
for each row execute function public.set_order_items_restaurant_id();

-- Safe because 0001 already guarantees every order_item has a parent order.
alter table public.order_items alter column restaurant_id set not null;

create index if not exists order_items_restaurant_order_idx
  on public.order_items (restaurant_id, order_id);

-- ---------------------------------------------------------------------------
-- Composite foreign keys
-- ---------------------------------------------------------------------------

-- Each constraint pairs the child's tenant id with the parent reference.
-- DELETE actions name only the nullable FK column so restaurant_id (NOT NULL)
-- is never cleared by a parent deletion.
do $do$
declare
  fk record;
begin
  for fk in
    select *
    from (values
      (
        'menu_items_category_tenant_fkey',
        $ddl$
        alter table public.menu_items
          add constraint menu_items_category_tenant_fkey
          foreign key (category_id, restaurant_id)
          references public.menu_categories (id, restaurant_id)
          on delete set null (category_id)
          not valid
        $ddl$
      ),
      (
        'menu_modifiers_item_tenant_fkey',
        $ddl$
        alter table public.menu_modifiers
          add constraint menu_modifiers_item_tenant_fkey
          foreign key (menu_item_id, restaurant_id)
          references public.menu_items (id, restaurant_id)
          on delete cascade
          not valid
        $ddl$
      ),
      (
        'reservations_table_tenant_fkey',
        $ddl$
        alter table public.reservations
          add constraint reservations_table_tenant_fkey
          foreign key (table_id, restaurant_id)
          references public.dining_tables (id, restaurant_id)
          on delete set null (table_id)
          not valid
        $ddl$
      ),
      (
        'reservations_customer_tenant_fkey',
        $ddl$
        alter table public.reservations
          add constraint reservations_customer_tenant_fkey
          foreign key (customer_id, restaurant_id)
          references public.customers (id, restaurant_id)
          on delete set null (customer_id)
          not valid
        $ddl$
      ),
      (
        'orders_table_tenant_fkey',
        $ddl$
        alter table public.orders
          add constraint orders_table_tenant_fkey
          foreign key (table_id, restaurant_id)
          references public.dining_tables (id, restaurant_id)
          on delete set null (table_id)
          not valid
        $ddl$
      ),
      (
        'orders_customer_tenant_fkey',
        $ddl$
        alter table public.orders
          add constraint orders_customer_tenant_fkey
          foreign key (customer_id, restaurant_id)
          references public.customers (id, restaurant_id)
          on delete set null (customer_id)
          not valid
        $ddl$
      ),
      (
        'order_items_order_tenant_fkey',
        $ddl$
        alter table public.order_items
          add constraint order_items_order_tenant_fkey
          foreign key (order_id, restaurant_id)
          references public.orders (id, restaurant_id)
          on delete cascade
        $ddl$
      ),
      (
        'payments_order_tenant_fkey',
        $ddl$
        alter table public.payments
          add constraint payments_order_tenant_fkey
          foreign key (order_id, restaurant_id)
          references public.orders (id, restaurant_id)
          on delete cascade
          not valid
        $ddl$
      ),
      (
        'loyalty_transactions_customer_tenant_fkey',
        $ddl$
        alter table public.loyalty_transactions
          add constraint loyalty_transactions_customer_tenant_fkey
          foreign key (customer_id, restaurant_id)
          references public.customers (id, restaurant_id)
          on delete cascade
          not valid
        $ddl$
      ),
      (
        'loyalty_transactions_order_tenant_fkey',
        $ddl$
        alter table public.loyalty_transactions
          add constraint loyalty_transactions_order_tenant_fkey
          foreign key (order_id, restaurant_id)
          references public.orders (id, restaurant_id)
          on delete set null (order_id)
          not valid
        $ddl$
      )
    ) as v(name, ddl)
  loop
    if not exists (select 1 from pg_constraint where conname = fk.name) then
      execute fk.ddl;
    end if;
  end loop;
end
$do$;

-- ---------------------------------------------------------------------------
-- Optional legacy checks before validating the NOT VALID constraints
-- ---------------------------------------------------------------------------

-- Every query below should return zero rows. After repairing any legacy rows,
-- promote a constraint with:
--   alter table public.<child> validate constraint <constraint_name>;
--
-- select 'menu_items.category_id' as violation, mi.id from public.menu_items mi
--   join public.menu_categories mc on mc.id = mi.category_id
--   where mi.category_id is not null and mc.restaurant_id <> mi.restaurant_id
-- union all
-- select 'menu_modifiers.menu_item_id', mm.id from public.menu_modifiers mm
--   join public.menu_items mi on mi.id = mm.menu_item_id
--   where mi.restaurant_id <> mm.restaurant_id
-- union all
-- select 'reservations.table_id', r.id from public.reservations r
--   join public.dining_tables dt on dt.id = r.table_id
--   where r.table_id is not null and dt.restaurant_id <> r.restaurant_id
-- union all
-- select 'reservations.customer_id', r.id from public.reservations r
--   join public.customers c on c.id = r.customer_id
--   where r.customer_id is not null and c.restaurant_id <> r.restaurant_id
-- union all
-- select 'orders.table_id', o.id from public.orders o
--   join public.dining_tables dt on dt.id = o.table_id
--   where o.table_id is not null and dt.restaurant_id <> o.restaurant_id
-- union all
-- select 'orders.customer_id', o.id from public.orders o
--   join public.customers c on c.id = o.customer_id
--   where o.customer_id is not null and c.restaurant_id <> o.restaurant_id
-- union all
-- select 'payments.order_id', p.id from public.payments p
--   join public.orders o on o.id = p.order_id
--   where o.restaurant_id <> p.restaurant_id
-- union all
-- select 'loyalty_transactions.customer_id', lt.id
--   from public.loyalty_transactions lt
--   join public.customers c on c.id = lt.customer_id
--   where c.restaurant_id <> lt.restaurant_id
-- union all
-- select 'loyalty_transactions.order_id', lt.id
--   from public.loyalty_transactions lt
--   join public.orders o on o.id = lt.order_id
--   where lt.order_id is not null and o.restaurant_id <> lt.restaurant_id;
