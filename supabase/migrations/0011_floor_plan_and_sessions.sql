-- Platoric — Phase 6: floor plan, table sessions and bill splitting
--
-- Implements the post-MVP design in docs/tech-design.md §15. One floor plan per
-- restaurant, optional sections, table coordinates, one open visit per table,
-- splits persisted at checkout, and tenant-safe RPCs for the live floor.
--
-- Every statement is idempotent (catalog guards, CREATE IF NOT EXISTS, DROP
-- POLICY IF EXISTS, CREATE OR REPLACE). No legacy row is deleted or rewritten:
-- the new dining_tables/orders/reservations/payments columns are additive with
-- defaults, and NULL legacy references stay NULL.
--
-- Status is derived: inactive (manual or is_active = false) > open session >
-- reservation inside its seating window > available. A shared SECURITY DEFINER
-- reconcile function is called by triggers on sessions, reservations and the
-- table's is_active flag, so the 0010 public-availability query (which requires
-- status = 'available') keeps working without any application change.
--
-- Prerequisites: 0001-0010 (composite unique keys from 0003/0007, append-only
-- payments and audited order transitions from 0008, booking ledger from 0010).

-- ---------------------------------------------------------------------------
-- 1. New enum types, tables and additive columns
-- ---------------------------------------------------------------------------

-- The existing schema uses enum types for every status column (0001). These
-- three are the Phase 6 counterparts; catalog guards keep re-runs safe.
do $do$
begin
  if not exists (
    select 1 from pg_type
    where typname = 'table_shape' and typnamespace = 'public'::regnamespace
  ) then
    create type public.table_shape as enum ('round', 'rectangle');
  end if;
  if not exists (
    select 1 from pg_type
    where typname = 'table_session_status' and typnamespace = 'public'::regnamespace
  ) then
    create type public.table_session_status as enum ('open', 'closed', 'merged');
  end if;
  if not exists (
    select 1 from pg_type
    where typname = 'bill_split_status' and typnamespace = 'public'::regnamespace
  ) then
    create type public.bill_split_status as enum ('open', 'paid', 'void');
  end if;
end
$do$;

create table if not exists public.floor_plans (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  name text not null default 'Main floor',
  width integer not null default 1200,
  height integer not null default 800,
  grid_size integer not null default 20,
  is_active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint floor_plans_restaurant_fkey
    foreign key (restaurant_id) references public.restaurants (id) on delete cascade,
  constraint floor_plans_restaurant_id_key unique (restaurant_id),
  constraint floor_plans_name_check
    check (char_length(btrim(name)) between 1 and 80),
  constraint floor_plans_size_check
    check (width between 100 and 10000 and height between 100 and 10000),
  constraint floor_plans_grid_check
    check (grid_size between 1 and 200)
);

create table if not exists public.floor_sections (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  floor_plan_id uuid not null,
  name text not null,
  color text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint floor_sections_restaurant_fkey
    foreign key (restaurant_id) references public.restaurants (id) on delete cascade,
  constraint floor_sections_name_check
    check (char_length(btrim(name)) between 1 and 80),
  constraint floor_sections_color_check
    check (color is null or color ~ '^#[0-9A-Fa-f]{6}$')
);

-- Layout columns are nullable on purpose: legacy tables have no plan yet and
-- must not be backfilled. Defaults make new tables immediately renderable.
alter table public.dining_tables
  add column if not exists floor_plan_id uuid,
  add column if not exists section_id uuid,
  add column if not exists x numeric(10, 2) default 0,
  add column if not exists y numeric(10, 2) default 0,
  add column if not exists width numeric(10, 2) default 120,
  add column if not exists height numeric(10, 2) default 80,
  add column if not exists shape public.table_shape default 'round',
  add column if not exists rotation numeric(6, 2) default 0,
  add column if not exists is_active boolean not null default true;

create table if not exists public.table_sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  table_id uuid not null,
  reservation_id uuid,
  party_size integer not null,
  status public.table_session_status not null default 'open',
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opened_by uuid references auth.users (id) on delete set null,
  customer_id uuid,
  merged_into uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint table_sessions_restaurant_fkey
    foreign key (restaurant_id) references public.restaurants (id) on delete cascade,
  constraint table_sessions_party_check check (party_size > 0),
  constraint table_sessions_status_check
    check (status in ('open', 'closed', 'merged')),
  constraint table_sessions_closed_check check (
    case status
      when 'open' then closed_at is null and merged_into is null
      when 'closed' then closed_at is not null and merged_into is null
      when 'merged' then closed_at is not null and merged_into is not null
    end
  )
);

alter table public.orders
  add column if not exists table_session_id uuid;

alter table public.reservations
  add column if not exists table_session_id uuid;

alter table public.payments
  add column if not exists table_session_id uuid,
  add column if not exists bill_split_id uuid;

create table if not exists public.bill_splits (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  table_session_id uuid not null,
  label text not null,
  amount_cents integer not null default 0,
  status public.bill_split_status not null default 'open',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bill_splits_restaurant_fkey
    foreign key (restaurant_id) references public.restaurants (id) on delete cascade,
  constraint bill_splits_label_check
    check (char_length(btrim(label)) between 1 and 80),
  constraint bill_splits_amount_check check (amount_cents >= 0),
  constraint bill_splits_status_check check (status in ('open', 'paid', 'void'))
);

create table if not exists public.bill_split_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  bill_split_id uuid not null,
  order_item_id uuid not null,
  quantity integer not null default 1,
  amount_cents integer not null default 0,
  created_at timestamptz not null default now(),
  constraint bill_split_items_restaurant_fkey
    foreign key (restaurant_id) references public.restaurants (id) on delete cascade,
  constraint bill_split_items_quantity_check check (quantity > 0),
  constraint bill_split_items_amount_check check (amount_cents >= 0)
);

-- Covers a rerun after an earlier (text-typed) partial application. On a fresh
-- database these columns are created with the enum types above and this block
-- is a no-op.
alter table public.table_sessions
  add column if not exists reservation_id uuid;

do $do$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'dining_tables'
      and column_name = 'shape' and data_type = 'text'
  ) then
    alter table public.dining_tables
      alter column shape type public.table_shape
      using shape::public.table_shape;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'table_sessions'
      and column_name = 'status' and data_type = 'text'
  ) then
    alter table public.table_sessions
      alter column status type public.table_session_status
      using status::public.table_session_status;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'bill_splits'
      and column_name = 'status' and data_type = 'text'
  ) then
    alter table public.bill_splits
      alter column status type public.bill_split_status
      using status::public.bill_split_status;
  end if;
end
$do$;

comment on table public.floor_plans is
  'One editable layout per restaurant; unique restaurant_id is deliberate for v1.';
comment on table public.table_sessions is
  'One open visit per table. Writes go through the trusted table-session RPCs.';
comment on table public.bill_splits is
  'Checkout-chosen splits. Only open splits are voided by a recalculation; paid splits are preserved.';

-- ---------------------------------------------------------------------------
-- 2. Parent unique keys and composite tenant foreign keys
-- ---------------------------------------------------------------------------

-- A composite FK needs a unique constraint on exactly (id, restaurant_id).
do $do$
declare
  v_parent text;
  v_name text;
begin
  foreach v_parent in array array[
    'floor_plans', 'floor_sections', 'table_sessions', 'bill_splits',
    'reservations'
  ] loop
    v_name := v_parent || '_id_restaurant_key';
    if not exists (
      select 1
      from pg_constraint
      where conname = v_name
        and conrelid = to_regclass(format('public.%I', v_parent))::oid
    ) then
      execute format(
        'alter table public.%I add constraint %I unique (id, restaurant_id)',
        v_parent, v_name
      );
    end if;
  end loop;
end
$do$;

do $do$
declare
  v_fk record;
begin
  for v_fk in
    select *
    from (values
      (
        'floor_sections_plan_tenant_fkey',
        $ddl$
        alter table public.floor_sections
          add constraint floor_sections_plan_tenant_fkey
          foreign key (floor_plan_id, restaurant_id)
          references public.floor_plans (id, restaurant_id)
          on delete cascade
        $ddl$
      ),
      (
        'dining_tables_floor_plan_tenant_fkey',
        $ddl$
        alter table public.dining_tables
          add constraint dining_tables_floor_plan_tenant_fkey
          foreign key (floor_plan_id, restaurant_id)
          references public.floor_plans (id, restaurant_id)
          on delete set null (floor_plan_id)
        $ddl$
      ),
      (
        'dining_tables_section_tenant_fkey',
        $ddl$
        alter table public.dining_tables
          add constraint dining_tables_section_tenant_fkey
          foreign key (section_id, restaurant_id)
          references public.floor_sections (id, restaurant_id)
          on delete set null (section_id)
        $ddl$
      ),
      (
        'table_sessions_table_tenant_fkey',
        $ddl$
        alter table public.table_sessions
          add constraint table_sessions_table_tenant_fkey
          foreign key (table_id, restaurant_id)
          references public.dining_tables (id, restaurant_id)
          on delete restrict
        $ddl$
      ),
      (
        'table_sessions_reservation_tenant_fkey',
        $ddl$
        alter table public.table_sessions
          add constraint table_sessions_reservation_tenant_fkey
          foreign key (reservation_id, restaurant_id)
          references public.reservations (id, restaurant_id)
          on delete set null (reservation_id)
        $ddl$
      ),
      (
        'table_sessions_customer_tenant_fkey',
        $ddl$
        alter table public.table_sessions
          add constraint table_sessions_customer_tenant_fkey
          foreign key (customer_id, restaurant_id)
          references public.customers (id, restaurant_id)
          on delete set null (customer_id)
        $ddl$
      ),
      (
        'table_sessions_merged_into_tenant_fkey',
        $ddl$
        alter table public.table_sessions
          add constraint table_sessions_merged_into_tenant_fkey
          foreign key (merged_into, restaurant_id)
          references public.table_sessions (id, restaurant_id)
          on delete restrict
        $ddl$
      ),
      (
        'orders_table_session_tenant_fkey',
        $ddl$
        alter table public.orders
          add constraint orders_table_session_tenant_fkey
          foreign key (table_session_id, restaurant_id)
          references public.table_sessions (id, restaurant_id)
          on delete set null (table_session_id)
        $ddl$
      ),
      (
        'reservations_table_session_tenant_fkey',
        $ddl$
        alter table public.reservations
          add constraint reservations_table_session_tenant_fkey
          foreign key (table_session_id, restaurant_id)
          references public.table_sessions (id, restaurant_id)
          on delete set null (table_session_id)
        $ddl$
      ),
      (
        'payments_table_session_tenant_fkey',
        $ddl$
        alter table public.payments
          add constraint payments_table_session_tenant_fkey
          foreign key (table_session_id, restaurant_id)
          references public.table_sessions (id, restaurant_id)
          on delete restrict
        $ddl$
      ),
      (
        'payments_bill_split_tenant_fkey',
        $ddl$
        alter table public.payments
          add constraint payments_bill_split_tenant_fkey
          foreign key (bill_split_id, restaurant_id)
          references public.bill_splits (id, restaurant_id)
          on delete restrict
        $ddl$
      ),
      (
        'bill_splits_session_tenant_fkey',
        $ddl$
        alter table public.bill_splits
          add constraint bill_splits_session_tenant_fkey
          foreign key (table_session_id, restaurant_id)
          references public.table_sessions (id, restaurant_id)
          on delete cascade
        $ddl$
      ),
      (
        'bill_split_items_split_tenant_fkey',
        $ddl$
        alter table public.bill_split_items
          add constraint bill_split_items_split_tenant_fkey
          foreign key (bill_split_id, restaurant_id)
          references public.bill_splits (id, restaurant_id)
          on delete cascade
        $ddl$
      ),
      (
        'bill_split_items_order_item_tenant_fkey',
        $ddl$
        alter table public.bill_split_items
          add constraint bill_split_items_order_item_tenant_fkey
          foreign key (order_item_id, restaurant_id)
          references public.order_items (id, restaurant_id)
          on delete cascade
        $ddl$
      )
    ) as v(name, ddl)
  loop
    if not exists (
      select 1
      from pg_constraint
      where conname = v_fk.name
        and conrelid = case v_fk.name
          when 'floor_sections_plan_tenant_fkey' then 'public.floor_sections'::regclass::oid
          when 'dining_tables_floor_plan_tenant_fkey' then 'public.dining_tables'::regclass::oid
          when 'dining_tables_section_tenant_fkey' then 'public.dining_tables'::regclass::oid
          when 'table_sessions_table_tenant_fkey' then 'public.table_sessions'::regclass::oid
          when 'table_sessions_reservation_tenant_fkey' then 'public.table_sessions'::regclass::oid
          when 'table_sessions_customer_tenant_fkey' then 'public.table_sessions'::regclass::oid
          when 'table_sessions_merged_into_tenant_fkey' then 'public.table_sessions'::regclass::oid
          when 'orders_table_session_tenant_fkey' then 'public.orders'::regclass::oid
          when 'reservations_table_session_tenant_fkey' then 'public.reservations'::regclass::oid
          when 'payments_table_session_tenant_fkey' then 'public.payments'::regclass::oid
          when 'payments_bill_split_tenant_fkey' then 'public.payments'::regclass::oid
          when 'bill_splits_session_tenant_fkey' then 'public.bill_splits'::regclass::oid
          when 'bill_split_items_split_tenant_fkey' then 'public.bill_split_items'::regclass::oid
          else 'public.bill_split_items'::regclass::oid
        end
    ) then
      execute v_fk.ddl;
    end if;
  end loop;
end
$do$;

-- Checks on the additive dining_tables columns (defaults satisfy legacy rows).
do $do$
declare
  v_check record;
begin
  for v_check in
    select *
    from (values
      ('dining_tables_layout_shape_check',
       $ddl$ alter table public.dining_tables add constraint dining_tables_layout_shape_check
             check (shape is null or shape in ('round', 'rectangle')) $ddl$),
      ('dining_tables_layout_position_check',
       $ddl$ alter table public.dining_tables add constraint dining_tables_layout_position_check
             check (x is null or x >= 0) $ddl$),
      ('dining_tables_layout_y_check',
       $ddl$ alter table public.dining_tables add constraint dining_tables_layout_y_check
             check (y is null or y >= 0) $ddl$),
      ('dining_tables_layout_size_check',
       $ddl$ alter table public.dining_tables add constraint dining_tables_layout_size_check
             check ((width is null or width > 0) and (height is null or height > 0)) $ddl$),
      ('dining_tables_layout_rotation_check',
       $ddl$ alter table public.dining_tables add constraint dining_tables_layout_rotation_check
             check (rotation is null or (rotation >= 0 and rotation <= 360)) $ddl$)
    ) as v(name, ddl)
  loop
    if not exists (
      select 1 from pg_constraint
      where conname = v_check.name and conrelid = 'public.dining_tables'::regclass::oid
    ) then
      execute v_check.ddl;
    end if;
  end loop;
end
$do$;

-- ---------------------------------------------------------------------------
-- 3. Indexes
-- ---------------------------------------------------------------------------

create index if not exists floor_plans_restaurant_idx
  on public.floor_plans (restaurant_id);
create index if not exists floor_sections_restaurant_plan_idx
  on public.floor_sections (restaurant_id, floor_plan_id, sort_order);
create index if not exists dining_tables_restaurant_plan_idx
  on public.dining_tables (restaurant_id, floor_plan_id, section_id);

-- The partial unique index is the double-seating guard when two devices race.
create unique index if not exists table_sessions_one_open_per_table
  on public.table_sessions (table_id) where closed_at is null;
create index if not exists table_sessions_restaurant_status_idx
  on public.table_sessions (restaurant_id, status, opened_at desc);
create index if not exists table_sessions_restaurant_opened_idx
  on public.table_sessions (restaurant_id, opened_at desc);
create index if not exists table_sessions_merged_into_idx
  on public.table_sessions (merged_into);
create index if not exists table_sessions_reservation_idx
  on public.table_sessions (reservation_id) where reservation_id is not null;

create index if not exists orders_restaurant_session_idx
  on public.orders (restaurant_id, table_session_id);
create index if not exists reservations_restaurant_session_idx
  on public.reservations (restaurant_id, table_session_id);
create index if not exists payments_restaurant_session_idx
  on public.payments (restaurant_id, table_session_id)
  where table_session_id is not null;
create index if not exists payments_bill_split_idx
  on public.payments (bill_split_id) where bill_split_id is not null;
create index if not exists bill_splits_session_status_idx
  on public.bill_splits (restaurant_id, table_session_id, status);
create index if not exists bill_split_items_split_idx
  on public.bill_split_items (bill_split_id);
create index if not exists bill_split_items_order_item_idx
  on public.bill_split_items (order_item_id);

-- ---------------------------------------------------------------------------
-- 4. updated_at triggers
-- ---------------------------------------------------------------------------

do $do$
declare
  v_table text;
begin
  foreach v_table in array array[
    'floor_plans', 'floor_sections', 'table_sessions', 'bill_splits'
  ] loop
    execute format('drop trigger if exists set_updated_at on public.%I', v_table);
    execute format(
      'create trigger set_updated_at before update on public.%I '
      || 'for each row execute function public.set_updated_at()',
      v_table
    );
  end loop;
end
$do$;

-- ---------------------------------------------------------------------------
-- 5. Tenant/parent consistency triggers
-- ---------------------------------------------------------------------------

create or replace function public.validate_floor_section_parent()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if not exists (
    select 1 from public.floor_plans fp
    where fp.id = new.floor_plan_id and fp.restaurant_id = new.restaurant_id
  ) then
    raise exception 'floor plan % does not belong to restaurant %',
      new.floor_plan_id, new.restaurant_id;
  end if;
  return new;
end
$fn$;

drop trigger if exists validate_floor_section_parent on public.floor_sections;
create trigger validate_floor_section_parent
  before insert or update of floor_plan_id, restaurant_id on public.floor_sections
  for each row execute function public.validate_floor_section_parent();

-- Checks are skipped for columns that an ON DELETE SET NULL action is changing
-- so deleting a floor plan/section is never blocked by a stale sibling column.
create or replace function public.validate_dining_table_layout()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  -- OLD is unassigned on INSERT; compute the flags with explicit control flow
  -- rather than referencing it in a boolean expression that may be evaluated.
  v_check_plan boolean := true;
  v_check_section boolean := true;
begin
  if tg_op <> 'INSERT' then
    v_check_plan := new.floor_plan_id is distinct from old.floor_plan_id
                    or new.restaurant_id is distinct from old.restaurant_id;
    v_check_section := new.section_id is distinct from old.section_id
                       or new.restaurant_id is distinct from old.restaurant_id;
  end if;

  if v_check_plan then
    if new.floor_plan_id is not null and not exists (
      select 1 from public.floor_plans fp
      where fp.id = new.floor_plan_id and fp.restaurant_id = new.restaurant_id
    ) then
      raise exception 'floor plan % does not belong to restaurant %',
        new.floor_plan_id, new.restaurant_id;
    end if;
  end if;

  if v_check_section then
    if new.section_id is not null then
      -- A section implicitly fixes the plan; a mismatched explicit plan is an
      -- error rather than a silent reparent.
      if new.floor_plan_id is not null and not exists (
        select 1 from public.floor_sections fs
        where fs.id = new.section_id
          and fs.restaurant_id = new.restaurant_id
          and fs.floor_plan_id = new.floor_plan_id
      ) then
        raise exception 'section % does not match floor plan % in restaurant %',
          new.section_id, new.floor_plan_id, new.restaurant_id;
      end if;
      if new.floor_plan_id is null and not exists (
        select 1 from public.floor_sections fs
        where fs.id = new.section_id and fs.restaurant_id = new.restaurant_id
      ) then
        raise exception 'section % does not belong to restaurant %',
          new.section_id, new.restaurant_id;
      end if;
      if new.floor_plan_id is null then
        select fs.floor_plan_id into new.floor_plan_id
        from public.floor_sections fs
        where fs.id = new.section_id and fs.restaurant_id = new.restaurant_id;
      end if;
    end if;
  end if;

  return new;
end
$fn$;

drop trigger if exists validate_dining_table_layout on public.dining_tables;
create trigger validate_dining_table_layout
  before insert or update of floor_plan_id, section_id, restaurant_id
  on public.dining_tables
  for each row execute function public.validate_dining_table_layout();

create or replace function public.validate_table_session_parent()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_reservation_table uuid;
  v_reservation_restaurant uuid;
  v_reservation_session uuid;
  v_check_reservation boolean := true;
begin
  if not exists (
    select 1 from public.dining_tables t
    where t.id = new.table_id and t.restaurant_id = new.restaurant_id
  ) then
    raise exception 'table % does not belong to restaurant %',
      new.table_id, new.restaurant_id;
  end if;

  if new.customer_id is not null and not exists (
    select 1 from public.customers c
    where c.id = new.customer_id and c.restaurant_id = new.restaurant_id
  ) then
    raise exception 'customer % does not belong to restaurant %',
      new.customer_id, new.restaurant_id;
  end if;

  if new.merged_into is not null and not exists (
    select 1 from public.table_sessions s
    where s.id = new.merged_into and s.restaurant_id = new.restaurant_id
  ) then
    raise exception 'merged session % does not belong to restaurant %',
      new.merged_into, new.restaurant_id;
  end if;

  -- Check the seeded reservation only when the link itself changes. A transfer
  -- moves the session first and then the reservation (which revalidates itself),
  -- so checking here on every table_id write would reject the intermediate row.
  if tg_op <> 'INSERT' then
    v_check_reservation := new.reservation_id is distinct from old.reservation_id
                           or new.restaurant_id is distinct from old.restaurant_id;
  end if;

  if v_check_reservation and new.reservation_id is not null then
    select r.table_id, r.restaurant_id, r.table_session_id
    into v_reservation_table, v_reservation_restaurant, v_reservation_session
    from public.reservations r
    where r.id = new.reservation_id;

    if not found or v_reservation_restaurant <> new.restaurant_id
       or v_reservation_table is distinct from new.table_id
       or (v_reservation_session is not null and v_reservation_session <> new.id) then
      raise exception 'reservation % does not belong to session % in restaurant %',
        new.reservation_id, new.id, new.restaurant_id;
    end if;
  end if;

  return new;
end
$fn$;

drop trigger if exists validate_table_session_parent on public.table_sessions;
create trigger validate_table_session_parent
  before insert or update of table_id, customer_id, restaurant_id, merged_into,
    reservation_id
  on public.table_sessions
  for each row execute function public.validate_table_session_parent();

create or replace function public.validate_order_session()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_session_table uuid;
  v_session_restaurant uuid;
begin
  if new.table_session_id is null then
    return new;
  end if;

  select s.table_id, s.restaurant_id
  into v_session_table, v_session_restaurant
  from public.table_sessions s
  where s.id = new.table_session_id;

  if not found or v_session_restaurant <> new.restaurant_id then
    raise exception 'session % does not belong to restaurant %',
      new.table_session_id, new.restaurant_id;
  end if;

  if new.table_id is null then
    new.table_id := v_session_table;
  elsif new.table_id <> v_session_table then
    raise exception 'order table % does not match session table %',
      new.table_id, v_session_table;
  end if;

  return new;
end
$fn$;

drop trigger if exists validate_order_session on public.orders;
create trigger validate_order_session
  before insert or update of table_session_id, table_id, restaurant_id
  on public.orders
  for each row execute function public.validate_order_session();

create or replace function public.validate_reservation_session()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_session_table uuid;
  v_session_restaurant uuid;
begin
  if new.table_session_id is null then
    return new;
  end if;

  select s.table_id, s.restaurant_id
  into v_session_table, v_session_restaurant
  from public.table_sessions s
  where s.id = new.table_session_id;

  if not found or v_session_restaurant <> new.restaurant_id then
    raise exception 'session % does not belong to restaurant %',
      new.table_session_id, new.restaurant_id;
  end if;

  if new.table_id is null then
    new.table_id := v_session_table;
  elsif new.table_id <> v_session_table then
    raise exception 'reservation table % does not match session table %',
      new.table_id, v_session_table;
  end if;

  return new;
end
$fn$;

drop trigger if exists validate_reservation_session on public.reservations;
create trigger validate_reservation_session
  before insert or update of table_session_id, table_id, restaurant_id
  on public.reservations
  for each row execute function public.validate_reservation_session();

create or replace function public.validate_bill_split_parent()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if not exists (
    select 1 from public.table_sessions s
    where s.id = new.table_session_id and s.restaurant_id = new.restaurant_id
  ) then
    raise exception 'session % does not belong to restaurant %',
      new.table_session_id, new.restaurant_id;
  end if;
  return new;
end
$fn$;

drop trigger if exists validate_bill_split_parent on public.bill_splits;
create trigger validate_bill_split_parent
  before insert or update of table_session_id, restaurant_id on public.bill_splits
  for each row execute function public.validate_bill_split_parent();

create or replace function public.validate_bill_split_item_parent()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_split_restaurant uuid;
  v_split_session uuid;
  v_item_restaurant uuid;
  v_item_session uuid;
begin
  select bs.restaurant_id, bs.table_session_id
  into v_split_restaurant, v_split_session
  from public.bill_splits bs
  where bs.id = new.bill_split_id;

  select o.restaurant_id, o.table_session_id
  into v_item_restaurant, v_item_session
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where oi.id = new.order_item_id;

  if not found or v_split_restaurant is null then
    raise exception 'bill split % has no parent split', new.bill_split_id;
  end if;

  if v_split_restaurant <> new.restaurant_id
     or v_item_restaurant is distinct from new.restaurant_id
     or v_item_session is distinct from v_split_session then
    raise exception 'order item % does not belong to split % in restaurant %',
      new.order_item_id, new.bill_split_id, new.restaurant_id;
  end if;

  return new;
end
$fn$;

drop trigger if exists validate_bill_split_item_parent on public.bill_split_items;
create trigger validate_bill_split_item_parent
  before insert or update of bill_split_id, order_item_id, restaurant_id
  on public.bill_split_items
  for each row execute function public.validate_bill_split_item_parent();

create or replace function public.validate_payment_session()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_split_session uuid;
  v_split_restaurant uuid;
begin
  if new.table_session_id is not null and not exists (
    select 1 from public.table_sessions s
    where s.id = new.table_session_id and s.restaurant_id = new.restaurant_id
  ) then
    raise exception 'session % does not belong to restaurant %',
      new.table_session_id, new.restaurant_id;
  end if;

  if new.bill_split_id is not null then
    if new.table_session_id is null then
      raise exception 'bill split % requires a table session', new.bill_split_id;
    end if;
    select bs.table_session_id, bs.restaurant_id
    into v_split_session, v_split_restaurant
    from public.bill_splits bs
    where bs.id = new.bill_split_id;

    if not found or v_split_restaurant <> new.restaurant_id
       or v_split_session <> new.table_session_id then
      raise exception 'bill split % does not belong to session % in restaurant %',
        new.bill_split_id, new.table_session_id, new.restaurant_id;
    end if;
  end if;

  return new;
end
$fn$;

drop trigger if exists validate_payment_session on public.payments;
create trigger validate_payment_session
  before insert or update of table_session_id, bill_split_id, restaurant_id
  on public.payments
  for each row execute function public.validate_payment_session();

revoke all on function public.validate_floor_section_parent() from public, anon;
revoke all on function public.validate_dining_table_layout() from public, anon;
revoke all on function public.validate_table_session_parent() from public, anon;
revoke all on function public.validate_order_session() from public, anon;
revoke all on function public.validate_reservation_session() from public, anon;
revoke all on function public.validate_bill_split_parent() from public, anon;
revoke all on function public.validate_bill_split_item_parent() from public, anon;
revoke all on function public.validate_payment_session() from public, anon;
grant execute on function public.validate_floor_section_parent() to authenticated, service_role;
grant execute on function public.validate_dining_table_layout() to authenticated, service_role;
grant execute on function public.validate_table_session_parent() to authenticated, service_role;
grant execute on function public.validate_order_session() to authenticated, service_role;
grant execute on function public.validate_reservation_session() to authenticated, service_role;
grant execute on function public.validate_bill_split_parent() to authenticated, service_role;
grant execute on function public.validate_bill_split_item_parent() to authenticated, service_role;
grant execute on function public.validate_payment_session() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Derived table status
-- ---------------------------------------------------------------------------

-- One shared function for every status change. Manual `inactive` is sticky so
-- the existing tables repository keeps working until the editor also writes
-- dining_tables.is_active. No manual 'occupied'/'reserved' override survives a
-- session/reservation event: §15 defines status as derived, not stored.
-- A reservation is "active" only inside its seating window, which keeps 0010's
-- future-slot availability query correct.
create or replace function public.reconcile_dining_table_status(p_table_id uuid)
returns public.table_status
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_restaurant_id uuid;
  v_is_active boolean;
  v_current public.table_status;
  v_next public.table_status;
begin
  if p_table_id is null then
    return null;
  end if;

  select t.restaurant_id, t.is_active, t.status
  into v_restaurant_id, v_is_active, v_current
  from public.dining_tables t
  where t.id = p_table_id;

  if not found then
    return null;
  end if;

  if coalesce(v_is_active, true) is not true or v_current = 'inactive'::public.table_status then
    v_next := 'inactive'::public.table_status;
  elsif exists (
    select 1 from public.table_sessions s
    where s.table_id = p_table_id and s.closed_at is null
  ) then
    v_next := 'occupied'::public.table_status;
  elsif exists (
    select 1 from public.reservations r
    where r.restaurant_id = v_restaurant_id
      and r.table_id = p_table_id
      and r.status in (
        'pending'::public.reservation_status,
        'confirmed'::public.reservation_status,
        'seated'::public.reservation_status
      )
      and r.reserved_at <= now()
      and now() < r.reserved_at + pg_catalog.make_interval(mins => r.duration_minutes)
  ) then
    v_next := 'reserved'::public.table_status;
  else
    v_next := 'available'::public.table_status;
  end if;

  update public.dining_tables t
  set status = v_next, updated_at = now()
  where t.id = p_table_id and t.status is distinct from v_next;

  return v_next;
end
$fn$;

comment on function public.reconcile_dining_table_status(uuid) is
  'Derived status for one table: inactive > open session > in-window reservation > available; called by trusted triggers.';

create or replace function public.on_table_sessions_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  if tg_op <> 'INSERT' then
    perform public.reconcile_dining_table_status(old.table_id);
  end if;
  if tg_op <> 'DELETE' then
    perform public.reconcile_dining_table_status(new.table_id);
  end if;
  return null;
end
$fn$;

drop trigger if exists on_table_sessions_changed on public.table_sessions;
create trigger on_table_sessions_changed
  after insert or update of table_id, status, closed_at, restaurant_id or delete
  on public.table_sessions
  for each row execute function public.on_table_sessions_changed();

create or replace function public.on_reservations_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  if tg_op <> 'INSERT' then
    perform public.reconcile_dining_table_status(old.table_id);
  end if;
  if tg_op <> 'DELETE' then
    perform public.reconcile_dining_table_status(new.table_id);
  end if;
  return null;
end
$fn$;

drop trigger if exists on_reservations_changed on public.reservations;
create trigger on_reservations_changed
  after insert or update of table_id, table_session_id, status, reserved_at,
    duration_minutes, restaurant_id or delete
  on public.reservations
  for each row execute function public.on_reservations_changed();

create or replace function public.on_dining_tables_active_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  perform public.reconcile_dining_table_status(new.id);
  return null;
end
$fn$;

-- Only is_active is watched: reconciling on status writes would fight the
-- existing owner/manager status action and could recurse.
drop trigger if exists on_dining_tables_active_changed on public.dining_tables;
create trigger on_dining_tables_active_changed
  after insert or update of is_active on public.dining_tables
  for each row execute function public.on_dining_tables_active_changed();

revoke all on function public.reconcile_dining_table_status(uuid) from public, anon;
revoke all on function public.on_table_sessions_changed() from public, anon;
revoke all on function public.on_reservations_changed() from public, anon;
revoke all on function public.on_dining_tables_active_changed() from public, anon;
grant execute on function public.reconcile_dining_table_status(uuid) to authenticated, service_role;
grant execute on function public.on_table_sessions_changed() to authenticated, service_role;
grant execute on function public.on_reservations_changed() to authenticated, service_role;
grant execute on function public.on_dining_tables_active_changed() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Balance helper
-- ---------------------------------------------------------------------------

-- Returns null when the session does not exist or belongs to another tenant.
-- Completed payments are counted once, whether they were attached to the
-- session directly (new RPC) or only to one of its orders (0008 legacy rows).
create or replace function public.table_session_balance_cents(
  p_session_id uuid,
  p_restaurant_id uuid
)
returns integer
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_restaurant uuid;
  v_total integer := 0;
  v_paid integer := 0;
begin
  select s.restaurant_id into v_restaurant
  from public.table_sessions s
  where s.id = p_session_id;

  if not found or (p_restaurant_id is not null and v_restaurant <> p_restaurant_id) then
    return null;
  end if;

  select coalesce(sum(o.total_cents), 0) into v_total
  from public.orders o
  where o.table_session_id = p_session_id and o.restaurant_id = v_restaurant;

  select coalesce(sum(p.amount_cents), 0) into v_paid
  from public.payments p
  where p.restaurant_id = v_restaurant
    and p.status = 'completed'::public.payment_status
    and (
      p.table_session_id = p_session_id
      or p.order_id in (
        select o.id from public.orders o
        where o.table_session_id = p_session_id and o.restaurant_id = v_restaurant
      )
    );

  return greatest(v_total - v_paid, 0);
end
$fn$;

revoke all on function public.table_session_balance_cents(uuid, uuid) from public, anon;
grant execute on function public.table_session_balance_cents(uuid, uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Table-session RPCs
-- ---------------------------------------------------------------------------

create or replace function public.open_table_session(
  p_session_id uuid,
  p_table_id uuid,
  p_party_size integer,
  p_customer_id uuid default null,
  p_reservation_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := auth.uid();
  v_restaurant_id uuid;
  v_is_active boolean;
  v_status public.table_status;
  v_existing public.table_sessions%rowtype;
  v_reservation public.reservations%rowtype;
begin
  if v_actor is null or p_session_id is null or p_table_id is null
     or p_party_size is null or p_party_size < 1 then
    return jsonb_build_object('ok', false, 'error', 'invalidInput');
  end if;

  -- Lock the table: concurrent seat attempts serialize here and the second
  -- caller sees the first caller's committed (or uncommitted) open session.
  select t.restaurant_id, t.is_active into v_restaurant_id, v_is_active
  from public.dining_tables t
  where t.id = p_table_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalidTable');
  end if;

  if not exists (
    select 1 from public.memberships m
    where m.restaurant_id = v_restaurant_id
      and m.user_id = v_actor
      and m.is_active
      and m.role = any (
        array['owner', 'manager', 'server', 'cashier']::public.member_role[]
      )
  ) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  -- Client-generated id: a retry from a flaky tablet replays the same visit.
  select s.* into v_existing from public.table_sessions s where s.id = p_session_id;
  if found then
    if v_existing.restaurant_id <> v_restaurant_id
       or v_existing.table_id <> p_table_id
       or v_existing.party_size <> p_party_size
       or v_existing.reservation_id is distinct from p_reservation_id
       or (p_customer_id is not null and v_existing.customer_id is distinct from p_customer_id) then
      return jsonb_build_object('ok', false, 'error', 'conflict');
    end if;
    return jsonb_build_object(
      'ok', true, 'replayed', true, 'sessionId', v_existing.id,
      'tableId', v_existing.table_id, 'status', v_existing.status,
      'restaurantId', v_existing.restaurant_id
    );
  end if;

  if coalesce(v_is_active, true) is not true then
    return jsonb_build_object('ok', false, 'error', 'tableInactive');
  end if;

  v_status := public.reconcile_dining_table_status(p_table_id);
  if v_status = 'inactive'::public.table_status then
    return jsonb_build_object('ok', false, 'error', 'tableInactive');
  end if;

  if exists (
    select 1 from public.table_sessions s
    where s.table_id = p_table_id and s.closed_at is null
  ) then
    return jsonb_build_object('ok', false, 'error', 'tableOccupied');
  end if;

  if p_customer_id is not null and not exists (
    select 1 from public.customers c
    where c.id = p_customer_id and c.restaurant_id = v_restaurant_id
  ) then
    return jsonb_build_object('ok', false, 'error', 'invalidCustomer');
  end if;

  if p_reservation_id is not null then
    select r.* into v_reservation
    from public.reservations r
    where r.id = p_reservation_id and r.restaurant_id = v_restaurant_id
    for update;
    if not found or v_reservation.table_id is distinct from p_table_id
       or v_reservation.status not in (
         'pending'::public.reservation_status,
         'confirmed'::public.reservation_status,
         'seated'::public.reservation_status
       ) then
      return jsonb_build_object('ok', false, 'error', 'invalidReservation');
    end if;
    if v_reservation.status = 'seated'::public.reservation_status
       and v_reservation.table_session_id is not null
       and v_reservation.table_session_id <> p_session_id then
      return jsonb_build_object('ok', false, 'error', 'reservationSeated');
    end if;
  end if;

  begin
    insert into public.table_sessions
      (id, restaurant_id, table_id, reservation_id, party_size, status,
       opened_by, customer_id)
    values
      (p_session_id, v_restaurant_id, p_table_id, p_reservation_id,
       p_party_size, 'open', v_actor, p_customer_id);
  exception when unique_violation then
    -- Same id inserted concurrently: only replay if all inputs still match.
    select s.* into v_existing from public.table_sessions s where s.id = p_session_id;
    if found and v_existing.restaurant_id = v_restaurant_id
       and v_existing.table_id = p_table_id
       and v_existing.party_size = p_party_size
       and v_existing.reservation_id is not distinct from p_reservation_id then
      return jsonb_build_object(
        'ok', true, 'replayed', true, 'sessionId', v_existing.id,
        'tableId', v_existing.table_id, 'status', v_existing.status,
        'restaurantId', v_existing.restaurant_id
      );
    end if;
    return jsonb_build_object('ok', false, 'error', 'conflict');
  end;

  if p_reservation_id is not null then
    update public.reservations r
    set status = 'seated'::public.reservation_status,
        table_session_id = p_session_id,
        updated_at = now()
    where r.id = p_reservation_id and r.restaurant_id = v_restaurant_id;
  end if;

  perform public.reconcile_dining_table_status(p_table_id);

  insert into public.audit_logs
    (restaurant_id, actor_id, action, entity, entity_id, metadata)
  values
    (v_restaurant_id, v_actor, 'table_session_opened', 'table_session',
     p_session_id::text,
     jsonb_build_object(
       'tableId', p_table_id, 'partySize', p_party_size,
       'customerId', p_customer_id, 'reservationId', p_reservation_id
     ));

  return jsonb_build_object(
    'ok', true, 'replayed', false, 'sessionId', p_session_id,
    'tableId', p_table_id, 'status', 'open', 'restaurantId', v_restaurant_id
  );
end
$fn$;

comment on function public.open_table_session(uuid, uuid, integer, uuid, uuid) is
  'Role-gated, row-locked seat: idempotent by client session id, rejects inactive/occupied tables, seats an optional reservation and audits.';

create or replace function public.close_table_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := auth.uid();
  v_restaurant_id uuid;
  v_table_id uuid;
  v_status text;
  v_closed_at timestamptz;
  v_balance integer;
begin
  if v_actor is null or p_session_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalidInput');
  end if;

  select s.restaurant_id, s.table_id, s.status::text, s.closed_at
  into v_restaurant_id, v_table_id, v_status, v_closed_at
  from public.table_sessions s
  where s.id = p_session_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalidSession');
  end if;

  if not exists (
    select 1 from public.memberships m
    where m.restaurant_id = v_restaurant_id
      and m.user_id = v_actor
      and m.is_active
      and m.role = any (
        array['owner', 'manager', 'server', 'cashier']::public.member_role[]
      )
  ) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if v_closed_at is not null then
    return jsonb_build_object(
      'ok', true, 'replayed', true, 'sessionId', p_session_id,
      'status', v_status, 'closedAt', v_closed_at
    );
  end if;

  v_balance := public.table_session_balance_cents(p_session_id, v_restaurant_id);
  if v_balance is null then
    return jsonb_build_object('ok', false, 'error', 'invalidSession');
  end if;
  if v_balance > 0 then
    return jsonb_build_object(
      'ok', false, 'error', 'unpaidBalance', 'balanceCents', v_balance
    );
  end if;

  update public.table_sessions s
  set status = 'closed', closed_at = now(), updated_at = now()
  where s.id = p_session_id;

  perform public.reconcile_dining_table_status(v_table_id);

  insert into public.audit_logs
    (restaurant_id, actor_id, action, entity, entity_id, metadata)
  values
    (v_restaurant_id, v_actor, 'table_session_closed', 'table_session',
     p_session_id::text,
     jsonb_build_object('tableId', v_table_id, 'balanceCents', 0));

  return jsonb_build_object(
    'ok', true, 'replayed', false, 'sessionId', p_session_id,
    'tableId', v_table_id, 'status', 'closed'
  );
end
$fn$;

comment on function public.close_table_session(uuid) is
  'Role-gated close: rejects an unpaid session balance, reconciles the table and is idempotent on repeat calls.';

create or replace function public.transfer_table_session(
  p_session_id uuid,
  p_to_table_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := auth.uid();
  v_restaurant_id uuid;
  v_from_table_id uuid;
  v_source_status text;
  v_target_restaurant uuid;
  v_target_active boolean;
  v_target_status public.table_status;
begin
  if v_actor is null or p_session_id is null or p_to_table_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalidInput');
  end if;

  select s.restaurant_id, s.table_id, s.status::text
  into v_restaurant_id, v_from_table_id, v_source_status
  from public.table_sessions s
  where s.id = p_session_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalidSession');
  end if;
  if coalesce(v_source_status, '') <> 'open' then
    return jsonb_build_object('ok', false, 'error', 'sessionNotOpen');
  end if;

  if not exists (
    select 1 from public.memberships m
    where m.restaurant_id = v_restaurant_id
      and m.user_id = v_actor
      and m.is_active
      and m.role = any (
        array['owner', 'manager', 'server', 'cashier']::public.member_role[]
      )
  ) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if v_from_table_id = p_to_table_id then
    return jsonb_build_object('ok', false, 'error', 'sameTable');
  end if;

  select s.status::text into v_target_status
  from public.table_sessions s
  where s.table_id = p_to_table_id and s.closed_at is null;
  if found and v_target_status = 'open' then
    return jsonb_build_object('ok', false, 'error', 'targetOccupied');
  end if;

  select t.restaurant_id, t.is_active into v_target_restaurant, v_target_active
  from public.dining_tables t
  where t.id = p_to_table_id
  for update;
  if not found or v_target_restaurant <> v_restaurant_id
     or coalesce(v_target_active, true) is not true then
    return jsonb_build_object('ok', false, 'error', 'invalidTargetTable');
  end if;

  v_target_status := public.reconcile_dining_table_status(p_to_table_id)::text;
  if v_target_status = 'inactive'::public.table_status then
    return jsonb_build_object('ok', false, 'error', 'invalidTargetTable');
  end if;

  -- Update the session first so the orders/reservations parent-consistency
  -- triggers see the new table when those rows are moved. A reservation may
  -- collide with the target table's booking exclusion constraint; in that case
  -- the whole transfer is rolled back by the exception block.
  begin
    update public.table_sessions s
    set table_id = p_to_table_id, updated_at = now()
    where s.id = p_session_id;

    update public.orders o
    set table_id = p_to_table_id, updated_at = now()
    where o.table_session_id = p_session_id and o.restaurant_id = v_restaurant_id;

    update public.reservations r
    set table_id = p_to_table_id, updated_at = now()
    where r.table_session_id = p_session_id and r.restaurant_id = v_restaurant_id;
  exception when exclusion_violation then
    return jsonb_build_object('ok', false, 'error', 'reservationConflict');
  end;

  perform public.reconcile_dining_table_status(v_from_table_id);
  perform public.reconcile_dining_table_status(p_to_table_id);

  insert into public.audit_logs
    (restaurant_id, actor_id, action, entity, entity_id, metadata)
  values
    (v_restaurant_id, v_actor, 'table_session_transferred', 'table_session',
     p_session_id::text,
     jsonb_build_object('fromTableId', v_from_table_id, 'toTableId', p_to_table_id));

  return jsonb_build_object(
    'ok', true, 'sessionId', p_session_id,
    'fromTableId', v_from_table_id, 'toTableId', p_to_table_id
  );
end
$fn$;

comment on function public.transfer_table_session(uuid, uuid) is
  'Role-gated transfer of an open visit to an available same-tenant table; moves orders and reconciles both tables.';

create or replace function public.merge_table_session(
  p_session_id uuid,
  p_target_session_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := auth.uid();
  v_restaurant_id uuid;
  v_from_table_id uuid;
  v_target_restaurant uuid;
  v_target_table_id uuid;
  v_status text;
  v_target_status text;
  v_moved_orders integer;
  v_moved_reservations integer;
begin
  if v_actor is null or p_session_id is null or p_target_session_id is null
     or p_session_id = p_target_session_id then
    return jsonb_build_object('ok', false, 'error', 'invalidInput');
  end if;

  -- Lock in id order so two simultaneous merges cannot deadlock.
  if p_session_id < p_target_session_id then
    select s.restaurant_id, s.table_id, s.status::text into v_restaurant_id, v_from_table_id, v_status
    from public.table_sessions s where s.id = p_session_id for update;
    select s.restaurant_id, s.table_id, s.status::text into v_target_restaurant, v_target_table_id, v_target_status
    from public.table_sessions s where s.id = p_target_session_id for update;
  else
    select s.restaurant_id, s.table_id, s.status::text into v_target_restaurant, v_target_table_id, v_target_status
    from public.table_sessions s where s.id = p_target_session_id for update;
    select s.restaurant_id, s.table_id, s.status::text into v_restaurant_id, v_from_table_id, v_status
    from public.table_sessions s where s.id = p_session_id for update;
  end if;
  if v_restaurant_id is null or v_target_restaurant is null
     or v_restaurant_id <> v_target_restaurant then
    return jsonb_build_object('ok', false, 'error', 'invalidSession');
  end if;

  if not exists (
    select 1 from public.memberships m
    where m.restaurant_id = v_restaurant_id
      and m.user_id = v_actor
      and m.is_active
      and m.role = any (
        array['owner', 'manager', 'server', 'cashier']::public.member_role[]
      )
  ) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if coalesce(v_status, '') <> 'open' or coalesce(v_target_status, '') <> 'open' then
    return jsonb_build_object('ok', false, 'error', 'sessionNotOpen');
  end if;

  begin
    update public.orders o
    set table_session_id = p_target_session_id,
        table_id = v_target_table_id,
        updated_at = now()
    where o.table_session_id = p_session_id and o.restaurant_id = v_restaurant_id;
    get diagnostics v_moved_orders = row_count;

    update public.reservations r
    set table_session_id = p_target_session_id,
        table_id = v_target_table_id,
        updated_at = now()
    where r.table_session_id = p_session_id and r.restaurant_id = v_restaurant_id;
    get diagnostics v_moved_reservations = row_count;

    -- One seeded reservation per visit: keep the target's link if it already
    -- has one, otherwise adopt the first reservation moved onto its table.
    update public.table_sessions s
    set reservation_id = coalesce(s.reservation_id, (
      select r.id from public.reservations r
      where r.table_session_id = p_target_session_id
        and r.restaurant_id = v_restaurant_id
      order by r.reserved_at
      limit 1
    )), updated_at = now()
    where s.id = p_target_session_id;

    -- Open splits on a merged visit must not remain payable; paid history stays.
    update public.bill_splits bs
    set status = 'void', updated_at = now()
    where bs.table_session_id = p_session_id
      and bs.restaurant_id = v_restaurant_id
      and bs.status = 'open';

    update public.table_sessions s
    set status = 'merged', merged_into = p_target_session_id,
        reservation_id = null, closed_at = now(), updated_at = now()
    where s.id = p_session_id;
  exception when exclusion_violation then
    -- Moving a reservation onto the target table collided with its bookings.
    return jsonb_build_object('ok', false, 'error', 'reservationConflict');
  end;

  perform public.reconcile_dining_table_status(v_from_table_id);
  perform public.reconcile_dining_table_status(v_target_table_id);

  insert into public.audit_logs
    (restaurant_id, actor_id, action, entity, entity_id, metadata)
  values
    (v_restaurant_id, v_actor, 'table_session_merged', 'table_session',
     p_session_id::text,
     jsonb_build_object(
       'targetSessionId', p_target_session_id,
       'fromTableId', v_from_table_id, 'toTableId', v_target_table_id,
       'movedOrders', v_moved_orders, 'movedReservations', v_moved_reservations
     ));

  return jsonb_build_object(
    'ok', true, 'sessionId', p_session_id,
    'targetSessionId', p_target_session_id,
    'fromTableId', v_from_table_id, 'toTableId', v_target_table_id
  );
end
$fn$;

comment on function public.merge_table_session(uuid, uuid) is
  'Role-gated merge of two open same-tenant visits; moves orders/reservations, voids source open splits, marks the source merged and audits.';

-- ---------------------------------------------------------------------------
-- 9. Bill-split RPC
-- ---------------------------------------------------------------------------

-- splitIndex is 0-based (0 .. split_count - 1). For byItem/byGuest each
-- assignment is {orderItemId, splitIndex, quantity?}; quantity defaults to the
-- whole ordered quantity. Item weights are scaled to the session balance so
-- split and item amounts both add up to the balance even after partial payment
-- or order-level tax. With no usable assignments the mode falls back to even.
create or replace function public.recalculate_bill_splits(
  p_session_id uuid,
  p_mode text,
  p_split_count integer,
  p_assignments jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := auth.uid();
  v_restaurant_id uuid;
  v_status text;
  v_mode text := lower(btrim(coalesce(p_mode, '')));
  v_balance integer := 0;
  v_paid_split_total integer := 0;
  v_voided integer := 0;
  v_assignment jsonb;
  v_order_item_id uuid;
  v_split_index integer;
  v_qty integer;
  v_item_qty integer;
  v_line_total integer;
  v_item_restaurant uuid;
  v_item_session uuid;
  v_weight numeric;
  v_total_weight numeric := 0;
  v_share integer;
  v_running integer;
  v_i integer;
  v_split_id uuid;
  v_amounts integer[];
  v_split_ids uuid[] := array[]::uuid[];
  v_item_ids uuid[] := array[]::uuid[];
  v_item_split_idx integer[] := array[]::integer[];
  v_item_qtys integer[] := array[]::integer[];
  v_item_weights numeric[] := array[]::numeric[];
  v_item_amounts integer[] := array[]::integer[];
  v_seen_items uuid[] := array[]::uuid[];
  v_seen_qty integer[] := array[]::integer[];
  v_seen_index integer;
begin
  if v_actor is null or p_session_id is null or p_split_count is null
     or p_split_count < 1 or p_split_count > 50
     or v_mode not in ('even', 'byitem', 'byguest') then
    return jsonb_build_object('ok', false, 'error', 'invalidInput');
  end if;

  select s.restaurant_id, s.status::text into v_restaurant_id, v_status
  from public.table_sessions s
  where s.id = p_session_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalidSession');
  end if;

  if not exists (
    select 1 from public.memberships m
    where m.restaurant_id = v_restaurant_id
      and m.user_id = v_actor
      and m.is_active
      and m.role = any (
        array['owner', 'manager', 'server', 'cashier']::public.member_role[]
      )
  ) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if v_status <> 'open' then
    return jsonb_build_object('ok', false, 'error', 'sessionNotOpen');
  end if;

  v_balance := public.table_session_balance_cents(p_session_id, v_restaurant_id);
  if v_balance is null then
    return jsonb_build_object('ok', false, 'error', 'invalidSession');
  end if;
  select coalesce(sum(bs.amount_cents), 0) into v_paid_split_total
  from public.bill_splits bs
  where bs.table_session_id = p_session_id
    and bs.restaurant_id = v_restaurant_id
    and bs.status = 'paid';

  -- Validation below can still fail; do not void anything until every input
  -- has been checked and the new amounts are known.
  v_amounts := array_fill(0, array[p_split_count]);

  if v_mode = 'even' then
    v_share := v_balance / p_split_count;
    for v_i in 1..p_split_count loop
      v_amounts[v_i] := v_share;
    end loop;
    -- Remainder always lands on the last split.
    v_amounts[p_split_count] := v_balance - (p_split_count - 1) * v_share;
  else
    if p_assignments is null or jsonb_typeof(p_assignments) <> 'array' then
      return jsonb_build_object('ok', false, 'error', 'invalidAssignments');
    end if;

    for v_assignment in select value from jsonb_array_elements(p_assignments) loop
      begin
        v_order_item_id := nullif(btrim(coalesce(v_assignment ->> 'orderItemId', '')), '')::uuid;
        v_split_index := (v_assignment ->> 'splitIndex')::integer;
      exception when others then
        return jsonb_build_object('ok', false, 'error', 'invalidAssignments');
      end;

      if v_order_item_id is null or v_split_index is null
         or v_split_index < 0 or v_split_index >= p_split_count then
        return jsonb_build_object('ok', false, 'error', 'invalidAssignments');
      end if;

      select oi.quantity, oi.line_total_cents, o.restaurant_id, o.table_session_id
      into v_item_qty, v_line_total, v_item_restaurant, v_item_session
      from public.order_items oi
      join public.orders o on o.id = oi.order_id
      where oi.id = v_order_item_id;

      if not found or v_item_restaurant is distinct from v_restaurant_id
         or v_item_session is distinct from p_session_id then
        return jsonb_build_object('ok', false, 'error', 'invalidAssignment');
      end if;

      begin
        if v_assignment ? 'quantity' and v_assignment -> 'quantity' <> 'null'::jsonb then
          v_qty := (v_assignment ->> 'quantity')::integer;
        else
          v_qty := v_item_qty;
        end if;
      exception when others then
        return jsonb_build_object('ok', false, 'error', 'invalidAssignments');
      end;

      if v_qty is null or v_qty < 1 or v_qty > v_item_qty then
        return jsonb_build_object('ok', false, 'error', 'invalidAssignments');
      end if;

      -- Multiple guest assignments for one item must not oversell its quantity.
      v_seen_index := array_position(v_seen_items, v_order_item_id);
      if v_seen_index is null then
        v_seen_items := array_append(v_seen_items, v_order_item_id);
        v_seen_qty := array_append(v_seen_qty, v_qty);
      else
        v_seen_qty[v_seen_index] := v_seen_qty[v_seen_index] + v_qty;
        if v_seen_qty[v_seen_index] > v_item_qty then
          return jsonb_build_object('ok', false, 'error', 'invalidAssignments');
        end if;
      end if;

      v_weight := case
        when coalesce(v_item_qty, 0) > 0
          then greatest(v_line_total, 0)::numeric * v_qty / v_item_qty
        else 0
      end;

      v_item_ids := array_append(v_item_ids, v_order_item_id);
      v_item_split_idx := array_append(v_item_split_idx, v_split_index);
      v_item_qtys := array_append(v_item_qtys, v_qty);
      v_item_weights := array_append(v_item_weights, v_weight);
      v_item_amounts := array_append(v_item_amounts, 0);
      v_total_weight := v_total_weight + v_weight;
    end loop;

    if v_total_weight > 0 then
      for v_i in 1..coalesce(array_length(v_item_weights, 1), 0) loop
        v_share := floor(v_balance::numeric * v_item_weights[v_i] / v_total_weight)::integer;
        v_item_amounts[v_i] := v_share;
        v_amounts[v_item_split_idx[v_i] + 1] :=
          v_amounts[v_item_split_idx[v_i] + 1] + v_share;
      end loop;
      v_running := 0;
      for v_i in 1..(p_split_count - 1) loop
        v_running := v_running + v_amounts[v_i];
      end loop;
      -- Floor rounding can only leave a non-negative remainder for the last split.
      v_amounts[p_split_count] := v_balance - v_running;
    else
      v_share := v_balance / p_split_count;
      for v_i in 1..p_split_count loop
        v_amounts[v_i] := v_share;
      end loop;
      v_amounts[p_split_count] := v_balance - (p_split_count - 1) * v_share;
    end if;
  end if;

  update public.bill_splits bs
  set status = 'void', updated_at = now()
  where bs.table_session_id = p_session_id
    and bs.restaurant_id = v_restaurant_id
    and bs.status = 'open';
  get diagnostics v_voided = row_count;

  for v_i in 1..p_split_count loop
    insert into public.bill_splits
      (restaurant_id, table_session_id, label, amount_cents, status, created_by)
    values
      (v_restaurant_id, p_session_id, 'Split ' || v_i::text,
       v_amounts[v_i], 'open', v_actor)
    returning id into v_split_id;
    v_split_ids := array_append(v_split_ids, v_split_id);
  end loop;

  for v_i in 1..coalesce(array_length(v_item_ids, 1), 0) loop
    insert into public.bill_split_items
      (restaurant_id, bill_split_id, order_item_id, quantity, amount_cents)
    values
      (v_restaurant_id, v_split_ids[v_item_split_idx[v_i] + 1],
       v_item_ids[v_i], v_item_qtys[v_i], v_item_amounts[v_i]);
  end loop;

  insert into public.audit_logs
    (restaurant_id, actor_id, action, entity, entity_id, metadata)
  values
    (v_restaurant_id, v_actor, 'bill_splits_recalculated', 'table_session',
     p_session_id::text,
     jsonb_build_object(
       'mode', case v_mode
         when 'byitem' then 'byItem' when 'byguest' then 'byGuest' else v_mode end,
       'splitCount', p_split_count,
       'balanceCents', v_balance,
       'paidSplitCents', v_paid_split_total,
       'voidedCount', v_voided,
       'assignmentCount', case
         when jsonb_typeof(p_assignments) = 'array'
           then jsonb_array_length(p_assignments)
         else 0
       end,
       'splitIds', to_jsonb(v_split_ids)
     ));

  return jsonb_build_object(
    'ok', true, 'sessionId', p_session_id,
    'mode', case v_mode
      when 'byitem' then 'byItem' when 'byguest' then 'byGuest' else v_mode end,
    'splitCount', p_split_count, 'balanceCents', v_balance,
    'paidSplitCents', v_paid_split_total, 'voidedCount', v_voided,
    'splitIds', to_jsonb(v_split_ids)
  );
end
$fn$;

comment on function public.recalculate_bill_splits(uuid, text, integer, jsonb) is
  'Role-gated checkout split recalculation (even/byItem/byGuest): voids open splits, keeps paid splits, writes item rows and audits; new splits sum to the session balance.';

-- ---------------------------------------------------------------------------
-- 10. Session/split-aware counter payment
-- ---------------------------------------------------------------------------

-- Mirrors 0008 public.record_cash_payment (4-arg version is untouched): same
-- input checks, order row lock, role gate, id replay, tender limit and audited
-- paid transition. The extra ids are optional and validated before insert.
create or replace function public.record_cash_payment_with_session(
  p_order_id uuid,
  p_payment_id uuid,
  p_amount_cents integer,
  p_method text default 'cash',
  p_table_session_id uuid default null,
  p_bill_split_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := auth.uid();
  v_method public.payment_method;
  v_restaurant_id uuid;
  v_status public.order_status;
  v_total integer;
  v_paid integer;
  v_role public.member_role;
  v_existing public.payments%rowtype;
  v_split_status text;
  v_split_amount integer := 0;
  v_split_paid integer := 0;
  v_order_session uuid;
begin
  if v_actor is null or p_order_id is null or p_payment_id is null
     or p_amount_cents is null or p_amount_cents <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalidInput');
  end if;

  v_method := case
    when btrim(coalesce(p_method, 'cash')) in ('cash', 'interac')
      then btrim(p_method)::public.payment_method
    else null
  end;
  if v_method is null then
    return jsonb_build_object('ok', false, 'error', 'invalidInput');
  end if;

  select o.restaurant_id, o.status, o.total_cents, o.table_session_id
  into v_restaurant_id, v_status, v_total, v_order_session
  from public.orders o
  where o.id = p_order_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalidOrder');
  end if;

  select m.role into v_role
  from public.memberships m
  where m.restaurant_id = v_restaurant_id
    and m.user_id = v_actor
    and m.is_active;
  if not found or v_role is null
     or not (v_role = any (
       array['owner', 'manager', 'cashier']::public.member_role[]
     )) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  select p.* into v_existing
  from public.payments p
  where p.id = p_payment_id;
  if found then
    if v_existing.order_id <> p_order_id
       or v_existing.restaurant_id <> v_restaurant_id
       or v_existing.method <> v_method
       or v_existing.amount_cents <> p_amount_cents
       or v_existing.status <> 'completed'::public.payment_status
       or v_existing.table_session_id is distinct from p_table_session_id
       or v_existing.bill_split_id is distinct from p_bill_split_id then
      return jsonb_build_object('ok', false, 'error', 'conflict');
    end if;
    if v_status = 'served'::public.order_status then
      select coalesce(sum(p.amount_cents), 0) into v_paid
      from public.payments p
      where p.order_id = p_order_id
        and p.restaurant_id = v_restaurant_id
        and p.status = 'completed'::public.payment_status;
      if v_paid >= v_total
         and not public.update_order_status(p_order_id, 'paid'::public.order_status) then
        return jsonb_build_object('ok', false, 'error', 'invalidStatus');
      end if;
    end if;
    return jsonb_build_object(
      'ok', true, 'alreadyRecorded', true, 'orderStatus', v_status::text,
      'tableSessionId', v_existing.table_session_id,
      'billSplitId', v_existing.bill_split_id
    );
  end if;

  if v_status <> 'served'::public.order_status then
    return jsonb_build_object('ok', false, 'error', 'invalidStatus');
  end if;

  if p_bill_split_id is not null and p_table_session_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalidSplit');
  end if;

  if p_table_session_id is not null then
    if not exists (
      select 1 from public.table_sessions s
      where s.id = p_table_session_id and s.restaurant_id = v_restaurant_id
    ) or (v_order_session is not null and v_order_session <> p_table_session_id) then
      return jsonb_build_object('ok', false, 'error', 'invalidSession');
    end if;
  end if;

  if p_bill_split_id is not null then
    select bs.status::text, bs.amount_cents into v_split_status, v_split_amount
    from public.bill_splits bs
    where bs.id = p_bill_split_id
      and bs.restaurant_id = v_restaurant_id
      and bs.table_session_id = p_table_session_id;
    if not found or v_split_status not in ('open', 'paid') then
      return jsonb_build_object('ok', false, 'error', 'invalidSplit');
    end if;

    select coalesce(sum(p.amount_cents), 0) into v_split_paid
    from public.payments p
    where p.restaurant_id = v_restaurant_id
      and p.bill_split_id = p_bill_split_id
      and p.status = 'completed'::public.payment_status;
    if v_split_status = 'paid' or p_amount_cents > v_split_amount - v_split_paid then
      return jsonb_build_object('ok', false, 'error', 'invalidAmount');
    end if;
  end if;

  select coalesce(sum(p.amount_cents), 0) into v_paid
  from public.payments p
  where p.order_id = p_order_id
    and p.restaurant_id = v_restaurant_id
    and p.status = 'completed'::public.payment_status;

  if v_paid >= v_total or p_amount_cents > v_total - v_paid then
    return jsonb_build_object('ok', false, 'error', 'invalidAmount');
  end if;

  insert into public.payments
    (id, restaurant_id, order_id, method, amount_cents, status, created_by,
     table_session_id, bill_split_id)
  values
    (p_payment_id, v_restaurant_id, p_order_id, v_method, p_amount_cents,
     'completed'::public.payment_status, v_actor,
     p_table_session_id, p_bill_split_id);

  if p_bill_split_id is not null then
    if v_split_paid + p_amount_cents >= v_split_amount then
      update public.bill_splits bs
      set status = 'paid', updated_at = now()
      where bs.id = p_bill_split_id and bs.status = 'open';
    end if;
  end if;

  if v_paid + p_amount_cents >= v_total
     and not public.update_order_status(p_order_id, 'paid'::public.order_status) then
    raise exception 'order could not be marked paid';
  end if;

  insert into public.audit_logs
    (restaurant_id, actor_id, action, entity, entity_id, metadata)
  values
    (v_restaurant_id, v_actor, 'payment_recorded_with_session', 'payment',
     p_payment_id::text,
     jsonb_build_object(
       'orderId', p_order_id, 'amountCents', p_amount_cents,
       'method', v_method::text, 'tableSessionId', p_table_session_id,
       'billSplitId', p_bill_split_id
     ));

  return jsonb_build_object(
    'ok', true, 'alreadyRecorded', false,
    'orderStatus', case when v_paid + p_amount_cents >= v_total
      then 'paid' else v_status::text end,
    'tableSessionId', p_table_session_id, 'billSplitId', p_bill_split_id
  );
end
$fn$;

comment on function public.record_cash_payment_with_session(uuid, uuid, integer, text, uuid, uuid) is
  'Same guarantees as record_cash_payment, plus validated optional session/split ids and an audit row; the original 4-arg RPC is unchanged.';

revoke all on function public.open_table_session(uuid, uuid, integer, uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.close_table_session(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.transfer_table_session(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.merge_table_session(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.recalculate_bill_splits(uuid, text, integer, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.record_cash_payment_with_session(uuid, uuid, integer, text, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.open_table_session(uuid, uuid, integer, uuid, uuid) to authenticated;
grant execute on function public.close_table_session(uuid) to authenticated;
grant execute on function public.transfer_table_session(uuid, uuid) to authenticated;
grant execute on function public.merge_table_session(uuid, uuid) to authenticated;
grant execute on function public.recalculate_bill_splits(uuid, text, integer, jsonb) to authenticated;
grant execute on function public.record_cash_payment_with_session(uuid, uuid, integer, text, uuid, uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 11. RLS and grants
-- ---------------------------------------------------------------------------

alter table public.floor_plans enable row level security;
alter table public.floor_sections enable row level security;
alter table public.table_sessions enable row level security;
alter table public.bill_splits enable row level security;
alter table public.bill_split_items enable row level security;

-- Floor layout: all staff may read it; only owner/manager may edit it (§15).
drop policy if exists floor_plans_select_member on public.floor_plans;
create policy floor_plans_select_member on public.floor_plans
  for select to authenticated using (public.is_member(restaurant_id));

drop policy if exists floor_plans_insert_admin on public.floor_plans;
create policy floor_plans_insert_admin on public.floor_plans
  for insert to authenticated with check (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

drop policy if exists floor_plans_update_admin on public.floor_plans;
create policy floor_plans_update_admin on public.floor_plans
  for update to authenticated
  using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists floor_plans_delete_admin on public.floor_plans;
create policy floor_plans_delete_admin on public.floor_plans
  for delete to authenticated using (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

drop policy if exists floor_sections_select_member on public.floor_sections;
create policy floor_sections_select_member on public.floor_sections
  for select to authenticated using (public.is_member(restaurant_id));

drop policy if exists floor_sections_insert_admin on public.floor_sections;
create policy floor_sections_insert_admin on public.floor_sections
  for insert to authenticated with check (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

drop policy if exists floor_sections_update_admin on public.floor_sections;
create policy floor_sections_update_admin on public.floor_sections
  for update to authenticated
  using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists floor_sections_delete_admin on public.floor_sections;
create policy floor_sections_delete_admin on public.floor_sections
  for delete to authenticated using (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

-- Sessions: staff (not kitchen) may read the live floor. Write policies are
-- documentation/backstop only; direct table writes are revoked below so every
-- mutation goes through the audited RPCs.
drop policy if exists table_sessions_select_staff on public.table_sessions;
create policy table_sessions_select_staff on public.table_sessions
  for select to authenticated using (
    public.has_role(
      restaurant_id,
      array['owner', 'manager', 'server', 'cashier']::public.member_role[]
    )
  );

drop policy if exists table_sessions_insert_staff on public.table_sessions;
create policy table_sessions_insert_staff on public.table_sessions
  for insert to authenticated with check (
    public.has_role(
      restaurant_id,
      array['owner', 'manager', 'server', 'cashier']::public.member_role[]
    )
  );

drop policy if exists table_sessions_update_staff on public.table_sessions;
create policy table_sessions_update_staff on public.table_sessions
  for update to authenticated
  using (
    public.has_role(
      restaurant_id,
      array['owner', 'manager', 'server', 'cashier']::public.member_role[]
    )
  )
  with check (
    public.has_role(
      restaurant_id,
      array['owner', 'manager', 'server', 'cashier']::public.member_role[]
    )
  );

drop policy if exists table_sessions_delete_admin on public.table_sessions;
create policy table_sessions_delete_admin on public.table_sessions
  for delete to authenticated using (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

-- Bills follow the same staff surface; kitchen is excluded.
drop policy if exists bill_splits_select_staff on public.bill_splits;
create policy bill_splits_select_staff on public.bill_splits
  for select to authenticated using (
    public.has_role(
      restaurant_id,
      array['owner', 'manager', 'server', 'cashier']::public.member_role[]
    )
  );

drop policy if exists bill_splits_insert_staff on public.bill_splits;
create policy bill_splits_insert_staff on public.bill_splits
  for insert to authenticated with check (
    public.has_role(
      restaurant_id,
      array['owner', 'manager', 'server', 'cashier']::public.member_role[]
    )
  );

drop policy if exists bill_splits_update_staff on public.bill_splits;
create policy bill_splits_update_staff on public.bill_splits
  for update to authenticated
  using (
    public.has_role(
      restaurant_id,
      array['owner', 'manager', 'server', 'cashier']::public.member_role[]
    )
  )
  with check (
    public.has_role(
      restaurant_id,
      array['owner', 'manager', 'server', 'cashier']::public.member_role[]
    )
  );

drop policy if exists bill_split_items_select_staff on public.bill_split_items;
create policy bill_split_items_select_staff on public.bill_split_items
  for select to authenticated using (
    public.has_role(
      restaurant_id,
      array['owner', 'manager', 'server', 'cashier']::public.member_role[]
    )
  );

drop policy if exists bill_split_items_insert_staff on public.bill_split_items;
create policy bill_split_items_insert_staff on public.bill_split_items
  for insert to authenticated with check (
    public.has_role(
      restaurant_id,
      array['owner', 'manager', 'server', 'cashier']::public.member_role[]
    )
  );

revoke all on public.floor_plans from anon;
revoke all on public.floor_sections from anon;
revoke all on public.table_sessions from anon;
revoke all on public.bill_splits from anon;
revoke all on public.bill_split_items from anon;

grant select, insert, update, delete on public.floor_plans to authenticated;
grant select, insert, update, delete on public.floor_sections to authenticated;
grant select on public.table_sessions, public.bill_splits, public.bill_split_items
  to authenticated;
-- No authenticated INSERT/UPDATE/DELETE: the trusted RPCs are the write path.
revoke insert, update, delete on public.table_sessions from authenticated;
revoke insert, update, delete on public.bill_splits from authenticated;
revoke insert, update, delete on public.bill_split_items from authenticated;

grant all on public.floor_plans, public.floor_sections, public.table_sessions,
  public.bill_splits, public.bill_split_items to service_role;

-- ---------------------------------------------------------------------------
-- 12. Rollback (manual, in a maintenance window)
-- ---------------------------------------------------------------------------
--
--   -- Drops the session/split audit history; do this only for a real rollback.
--   alter table public.payments drop column if exists table_session_id;
--   alter table public.payments drop column if exists bill_split_id;
--   alter table public.orders drop column if exists table_session_id;
--   alter table public.reservations drop column if exists table_session_id;
--   -- table_sessions.reservation_id goes away with the table; the enum types
--   -- public.table_shape, public.table_session_status and
--   -- public.bill_split_status may also be dropped once no column uses them.
--   alter table public.dining_tables drop column if exists floor_plan_id;
--   alter table public.dining_tables drop column if exists section_id;
--   alter table public.dining_tables drop column if exists x;
--   alter table public.dining_tables drop column if exists y;
--   alter table public.dining_tables drop column if exists width;
--   alter table public.dining_tables drop column if exists height;
--   alter table public.dining_tables drop column if exists shape;
--   alter table public.dining_tables drop column if exists rotation;
--   alter table public.dining_tables drop column if exists is_active;
--   drop table if exists public.bill_split_items;
--   drop table if exists public.bill_splits;
--   drop table if exists public.table_sessions;
--   drop table if exists public.floor_sections;
--   drop table if exists public.floor_plans;
--   -- Then drop the functions/triggers created above and remove
--   -- table_sessions/bill_splits from supabase_realtime (see 0012).
