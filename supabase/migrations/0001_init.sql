-- Platoric — initial schema
-- Run this in the Supabase SQL editor (or with the Supabase CLI once installed).
-- It is safe to re-run: tables use IF NOT EXISTS and policies are dropped first.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

do $$ begin
  create type public.member_role as enum ('owner', 'manager', 'server', 'cashier', 'kitchen');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.order_status as enum ('draft', 'placed', 'preparing', 'ready', 'served', 'paid', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.order_type as enum ('dine_in', 'takeout', 'qr');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_method as enum ('cash', 'card', 'interac', 'other');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_status as enum ('pending', 'completed', 'refunded', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.reservation_status as enum ('pending', 'confirmed', 'seated', 'cancelled', 'no_show');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.table_status as enum ('available', 'occupied', 'reserved', 'inactive');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  locale text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  currency text not null default 'CAD',
  timezone text not null default 'America/Toronto',
  default_locale text not null default 'en',
  address text,
  phone text,
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null default 'server',
  pin_hash text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, user_id)
);

create table if not exists public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name_en text not null,
  name_fr text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  category_id uuid references public.menu_categories (id) on delete set null,
  name_en text not null,
  name_fr text not null,
  description_en text,
  description_fr text,
  price_cents integer not null default 0 check (price_cents >= 0),
  tax_rate_bps integer not null default 500 check (tax_rate_bps >= 0 and tax_rate_bps <= 3000),
  is_active boolean not null default true,
  is_available boolean not null default true,
  image_url text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.menu_modifiers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  menu_item_id uuid not null references public.menu_items (id) on delete cascade,
  name_en text not null,
  name_fr text not null,
  price_delta_cents integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null,
  unit text not null default 'unit',
  quantity numeric(12, 2) not null default 0,
  low_stock_threshold numeric(12, 2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dining_tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  label text not null,
  seats integer not null default 2 check (seats > 0),
  status public.table_status not null default 'available',
  qr_token text not null unique default encode(gen_random_bytes(6), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null,
  email text,
  phone text,
  notes text,
  loyalty_points integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  table_id uuid references public.dining_tables (id) on delete set null,
  customer_id uuid references public.customers (id) on delete set null,
  customer_name text not null,
  customer_phone text,
  party_size integer not null check (party_size > 0),
  reserved_at timestamptz not null,
  duration_minutes integer not null default 90,
  status public.reservation_status not null default 'pending',
  notes text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  order_number bigint generated always as identity,
  table_id uuid references public.dining_tables (id) on delete set null,
  customer_id uuid references public.customers (id) on delete set null,
  order_type public.order_type not null default 'dine_in',
  status public.order_status not null default 'placed',
  subtotal_cents integer not null default 0 check (subtotal_cents >= 0),
  tax_cents integer not null default 0 check (tax_cents >= 0),
  total_cents integer not null default 0 check (total_cents >= 0),
  notes text,
  created_by uuid references auth.users (id) on delete set null,
  client_created_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  menu_item_id uuid references public.menu_items (id) on delete set null,
  name_en text not null,
  name_fr text not null,
  unit_price_cents integer not null default 0 check (unit_price_cents >= 0),
  quantity integer not null default 1 check (quantity > 0),
  notes text,
  line_total_cents integer not null default 0 check (line_total_cents >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  method public.payment_method not null default 'cash',
  amount_cents integer not null check (amount_cents >= 0),
  status public.payment_status not null default 'completed',
  provider_ref text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  points_delta integer not null,
  reason text not null default 'order',
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid references public.restaurants (id) on delete set null,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  entity text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index if not exists memberships_user_idx on public.memberships (user_id);
create index if not exists memberships_restaurant_idx on public.memberships (restaurant_id);
create index if not exists menu_categories_restaurant_idx on public.menu_categories (restaurant_id, sort_order);
create index if not exists menu_items_restaurant_idx on public.menu_items (restaurant_id, category_id, sort_order);
create index if not exists menu_modifiers_item_idx on public.menu_modifiers (menu_item_id);
create index if not exists inventory_restaurant_idx on public.inventory_items (restaurant_id);
create index if not exists dining_tables_restaurant_idx on public.dining_tables (restaurant_id);
create index if not exists customers_restaurant_idx on public.customers (restaurant_id);
create index if not exists reservations_restaurant_time_idx on public.reservations (restaurant_id, reserved_at);
create index if not exists orders_restaurant_created_idx on public.orders (restaurant_id, created_at desc);
create index if not exists orders_restaurant_status_idx on public.orders (restaurant_id, status);
create index if not exists order_items_order_idx on public.order_items (order_id);
create index if not exists payments_restaurant_created_idx on public.payments (restaurant_id, created_at desc);
create index if not exists payments_order_idx on public.payments (order_id);
create index if not exists loyalty_customer_idx on public.loyalty_transactions (restaurant_id, customer_id);
create index if not exists audit_restaurant_created_idx on public.audit_logs (restaurant_id, created_at desc);

-- ---------------------------------------------------------------------------
-- updated_at trigger
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'restaurants', 'memberships', 'menu_categories', 'menu_items',
    'menu_modifiers', 'inventory_items', 'dining_tables', 'customers',
    'reservations', 'orders', 'payments'
  ] loop
    execute format('drop trigger if exists set_updated_at on public.%I', table_name);
    execute format(
      'create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      table_name
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- New auth user -> profile
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, new.raw_user_meta_data ->> 'full_name')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- RLS helpers
-- ---------------------------------------------------------------------------

create or replace function public.is_member(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships m
    where m.restaurant_id = p_restaurant_id
      and m.user_id = auth.uid()
      and m.is_active
  );
$$;

create or replace function public.has_role(
  p_restaurant_id uuid,
  p_roles public.member_role[]
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships m
    where m.restaurant_id = p_restaurant_id
      and m.user_id = auth.uid()
      and m.is_active
      and m.role = any (p_roles)
  );
$$;

create or replace function public.current_restaurant_ids()
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(m.restaurant_id), '{}'::uuid[])
  from public.memberships m
  where m.user_id = auth.uid()
    and m.is_active;
$$;

create or replace function public.is_published_restaurant(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.restaurants r
    where r.id = p_restaurant_id
      and r.is_published
  );
$$;

-- ---------------------------------------------------------------------------
-- Enable RLS
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.restaurants enable row level security;
alter table public.memberships enable row level security;
alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.menu_modifiers enable row level security;
alter table public.inventory_items enable row level security;
alter table public.dining_tables enable row level security;
alter table public.customers enable row level security;
alter table public.reservations enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.loyalty_transactions enable row level security;
alter table public.audit_logs enable row level security;

-- ---------------------------------------------------------------------------
-- Policies: profiles
-- ---------------------------------------------------------------------------

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select using (id = auth.uid());

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert with check (id = auth.uid());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- ---------------------------------------------------------------------------
-- Policies: restaurants
-- ---------------------------------------------------------------------------

drop policy if exists restaurants_select_member on public.restaurants;
create policy restaurants_select_member on public.restaurants
  for select using (public.is_member(id));

drop policy if exists restaurants_select_published on public.restaurants;
create policy restaurants_select_published on public.restaurants
  for select using (is_published);

drop policy if exists restaurants_update_managers on public.restaurants;
create policy restaurants_update_managers on public.restaurants
  for update
  using (public.has_role(id, array['owner', 'manager']::public.member_role[]))
  with check (public.has_role(id, array['owner', 'manager']::public.member_role[]));

drop policy if exists restaurants_delete_owner on public.restaurants;
create policy restaurants_delete_owner on public.restaurants
  for delete using (public.has_role(id, array['owner']::public.member_role[]));

-- No INSERT policy: restaurant creation goes through the service role.

-- ---------------------------------------------------------------------------
-- Policies: memberships
-- ---------------------------------------------------------------------------

drop policy if exists memberships_select_member_or_self on public.memberships;
create policy memberships_select_member_or_self on public.memberships
  for select using (user_id = auth.uid() or public.is_member(restaurant_id));

drop policy if exists memberships_insert_owner on public.memberships;
create policy memberships_insert_owner on public.memberships
  for insert with check (public.has_role(restaurant_id, array['owner']::public.member_role[]));

drop policy if exists memberships_update_owner on public.memberships;
create policy memberships_update_owner on public.memberships
  for update
  using (public.has_role(restaurant_id, array['owner']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner']::public.member_role[]));

drop policy if exists memberships_delete_owner on public.memberships;
create policy memberships_delete_owner on public.memberships
  for delete using (public.has_role(restaurant_id, array['owner']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Policies: menu categories
-- ---------------------------------------------------------------------------

drop policy if exists menu_categories_select on public.menu_categories;
create policy menu_categories_select on public.menu_categories
  for select using (
    public.is_member(restaurant_id)
    or (is_active and public.is_published_restaurant(restaurant_id))
  );

drop policy if exists menu_categories_insert on public.menu_categories;
create policy menu_categories_insert on public.menu_categories
  for insert with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists menu_categories_update on public.menu_categories;
create policy menu_categories_update on public.menu_categories
  for update
  using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists menu_categories_delete on public.menu_categories;
create policy menu_categories_delete on public.menu_categories
  for delete using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Policies: menu items
-- ---------------------------------------------------------------------------

drop policy if exists menu_items_select on public.menu_items;
create policy menu_items_select on public.menu_items
  for select using (
    public.is_member(restaurant_id)
    or (is_active and public.is_published_restaurant(restaurant_id))
  );

drop policy if exists menu_items_insert on public.menu_items;
create policy menu_items_insert on public.menu_items
  for insert with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists menu_items_update on public.menu_items;
create policy menu_items_update on public.menu_items
  for update
  using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists menu_items_delete on public.menu_items;
create policy menu_items_delete on public.menu_items
  for delete using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Policies: menu modifiers
-- ---------------------------------------------------------------------------

drop policy if exists menu_modifiers_select on public.menu_modifiers;
create policy menu_modifiers_select on public.menu_modifiers
  for select using (
    public.is_member(restaurant_id)
    or (is_active and public.is_published_restaurant(restaurant_id))
  );

drop policy if exists menu_modifiers_insert on public.menu_modifiers;
create policy menu_modifiers_insert on public.menu_modifiers
  for insert with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists menu_modifiers_update on public.menu_modifiers;
create policy menu_modifiers_update on public.menu_modifiers
  for update
  using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists menu_modifiers_delete on public.menu_modifiers;
create policy menu_modifiers_delete on public.menu_modifiers
  for delete using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Policies: inventory
-- ---------------------------------------------------------------------------

drop policy if exists inventory_select on public.inventory_items;
create policy inventory_select on public.inventory_items
  for select using (public.is_member(restaurant_id));

drop policy if exists inventory_insert on public.inventory_items;
create policy inventory_insert on public.inventory_items
  for insert with check (public.has_role(restaurant_id, array['owner', 'manager', 'kitchen']::public.member_role[]));

drop policy if exists inventory_update on public.inventory_items;
create policy inventory_update on public.inventory_items
  for update
  using (public.has_role(restaurant_id, array['owner', 'manager', 'kitchen']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager', 'kitchen']::public.member_role[]));

drop policy if exists inventory_delete on public.inventory_items;
create policy inventory_delete on public.inventory_items
  for delete using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Policies: dining tables
-- ---------------------------------------------------------------------------

drop policy if exists dining_tables_select on public.dining_tables;
create policy dining_tables_select on public.dining_tables
  for select using (
    public.is_member(restaurant_id)
    or (status <> 'inactive' and public.is_published_restaurant(restaurant_id))
  );

drop policy if exists dining_tables_insert on public.dining_tables;
create policy dining_tables_insert on public.dining_tables
  for insert with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists dining_tables_update on public.dining_tables;
create policy dining_tables_update on public.dining_tables
  for update
  using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists dining_tables_delete on public.dining_tables;
create policy dining_tables_delete on public.dining_tables
  for delete using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Policies: customers
-- ---------------------------------------------------------------------------

drop policy if exists customers_select on public.customers;
create policy customers_select on public.customers
  for select using (public.is_member(restaurant_id));

drop policy if exists customers_insert on public.customers;
create policy customers_insert on public.customers
  for insert with check (public.has_role(restaurant_id, array['owner', 'manager', 'server', 'cashier']::public.member_role[]));

drop policy if exists customers_update on public.customers;
create policy customers_update on public.customers
  for update
  using (public.has_role(restaurant_id, array['owner', 'manager', 'server', 'cashier']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager', 'server', 'cashier']::public.member_role[]));

drop policy if exists customers_delete on public.customers;
create policy customers_delete on public.customers
  for delete using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Policies: reservations
-- ---------------------------------------------------------------------------

drop policy if exists reservations_select on public.reservations;
create policy reservations_select on public.reservations
  for select using (public.is_member(restaurant_id));

drop policy if exists reservations_insert on public.reservations;
create policy reservations_insert on public.reservations
  for insert with check (public.has_role(restaurant_id, array['owner', 'manager', 'server']::public.member_role[]));

drop policy if exists reservations_update on public.reservations;
create policy reservations_update on public.reservations
  for update
  using (public.has_role(restaurant_id, array['owner', 'manager', 'server']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager', 'server']::public.member_role[]));

drop policy if exists reservations_delete on public.reservations;
create policy reservations_delete on public.reservations
  for delete using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Policies: orders
-- ---------------------------------------------------------------------------

drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders
  for select using (public.is_member(restaurant_id));

drop policy if exists orders_insert on public.orders;
create policy orders_insert on public.orders
  for insert with check (public.has_role(restaurant_id, array['owner', 'manager', 'server', 'cashier']::public.member_role[]));

drop policy if exists orders_update on public.orders;
create policy orders_update on public.orders
  for update
  using (public.has_role(restaurant_id, array['owner', 'manager', 'server', 'cashier', 'kitchen']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager', 'server', 'cashier', 'kitchen']::public.member_role[]));

drop policy if exists orders_delete on public.orders;
create policy orders_delete on public.orders
  for delete using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

-- Anonymous QR orders go through a server route handler using the service role.

-- ---------------------------------------------------------------------------
-- Policies: order items
-- ---------------------------------------------------------------------------

drop policy if exists order_items_select on public.order_items;
create policy order_items_select on public.order_items
  for select using (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id and public.is_member(o.restaurant_id)
    )
  );

drop policy if exists order_items_insert on public.order_items;
create policy order_items_insert on public.order_items
  for insert with check (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id
        and public.has_role(o.restaurant_id, array['owner', 'manager', 'server', 'cashier']::public.member_role[])
    )
  );

drop policy if exists order_items_update on public.order_items;
create policy order_items_update on public.order_items
  for update using (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id
        and public.has_role(o.restaurant_id, array['owner', 'manager', 'server', 'cashier']::public.member_role[])
    )
  ) with check (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id
        and public.has_role(o.restaurant_id, array['owner', 'manager', 'server', 'cashier']::public.member_role[])
    )
  );

drop policy if exists order_items_delete on public.order_items;
create policy order_items_delete on public.order_items
  for delete using (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id
        and public.has_role(o.restaurant_id, array['owner', 'manager', 'server', 'cashier']::public.member_role[])
    )
  );

-- ---------------------------------------------------------------------------
-- Policies: payments
-- ---------------------------------------------------------------------------

drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments
  for select using (public.has_role(restaurant_id, array['owner', 'manager', 'cashier']::public.member_role[]));

drop policy if exists payments_insert on public.payments;
create policy payments_insert on public.payments
  for insert with check (public.has_role(restaurant_id, array['owner', 'manager', 'cashier']::public.member_role[]));

drop policy if exists payments_update on public.payments;
create policy payments_update on public.payments
  for update
  using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists payments_delete on public.payments;
create policy payments_delete on public.payments
  for delete using (public.has_role(restaurant_id, array['owner']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Policies: loyalty
-- ---------------------------------------------------------------------------

drop policy if exists loyalty_select on public.loyalty_transactions;
create policy loyalty_select on public.loyalty_transactions
  for select using (public.is_member(restaurant_id));

drop policy if exists loyalty_insert on public.loyalty_transactions;
create policy loyalty_insert on public.loyalty_transactions
  for insert with check (public.has_role(restaurant_id, array['owner', 'manager', 'cashier']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Policies: audit logs
-- ---------------------------------------------------------------------------

drop policy if exists audit_select on public.audit_logs;
create policy audit_select on public.audit_logs
  for select using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists audit_insert on public.audit_logs;
create policy audit_insert on public.audit_logs
  for insert with check (restaurant_id is not null and public.is_member(restaurant_id));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Anonymous visitors only need read access to the public menu surface.
grant select on public.restaurants to anon;
grant select on public.menu_categories to anon;
grant select on public.menu_items to anon;
grant select on public.menu_modifiers to anon;
grant select on public.dining_tables to anon;

grant execute on function public.is_member(uuid) to anon, authenticated;
grant execute on function public.has_role(uuid, public.member_role[]) to anon, authenticated;
grant execute on function public.current_restaurant_ids() to authenticated;
grant execute on function public.is_published_restaurant(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime (Phase 3 kitchen display)
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.orders;
    exception when duplicate_object then null; end;
    begin
      alter publication supabase_realtime add table public.order_items;
    exception when duplicate_object then null; end;
  end if;
end $$;
