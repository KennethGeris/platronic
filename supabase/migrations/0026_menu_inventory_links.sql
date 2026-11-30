-- Platoric — explicit menu/inventory ingredient links
--
-- Adds tenant-scoped links so inventory can control menu availability without
-- guessing from names:
--   menu_item_ingredients:     a core ingredient below its required quantity
--                              makes the whole item unavailable (no buns => no burger)
--   menu_modifier_ingredients: an out-of-stock ingredient hides just that
--                              modifier (no tomato => burger without tomato)
--
-- Low stock (quantity <= low_stock_threshold) is informational only. It never
-- hides an item or modifier by itself.
--
-- Application reads fail soft while this migration has not been applied, so the
-- existing menu keeps working unchanged until links are created. Every
-- statement is idempotent. Apply this file in the Supabase SQL editor; do not
-- name-match inventory rows to menu names in application code.

create table if not exists public.menu_item_ingredients (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  menu_item_id uuid not null,
  inventory_item_id uuid not null,
  quantity_required numeric(12,2) not null default 1 check (quantity_required > 0),
  is_core boolean not null default false,
  created_at timestamptz not null default now(),
  constraint menu_item_ingredients_unique_link
    unique (menu_item_id, inventory_item_id)
);

create table if not exists public.menu_modifier_ingredients (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  menu_modifier_id uuid not null,
  inventory_item_id uuid not null,
  quantity_required numeric(12,2) not null default 1 check (quantity_required > 0),
  created_at timestamptz not null default now(),
  constraint menu_modifier_ingredients_unique_link
    unique (menu_modifier_id, inventory_item_id)
);

comment on column public.menu_item_ingredients.is_core is
  'When true, insufficient stock makes the whole menu item unavailable.';
comment on column public.menu_item_ingredients.quantity_required is
  'Units of the linked inventory item needed for one menu item.';
comment on column public.menu_modifier_ingredients.quantity_required is
  'Units of the linked inventory item needed for one modifier choice.';

-- ---------------------------------------------------------------------------
-- Parent uniqueness required by the composite foreign keys below
-- ---------------------------------------------------------------------------

do $do$
declare
  parent_table text;
  constraint_name text;
begin
  foreach parent_table in array array[
    'menu_items', 'menu_modifiers', 'inventory_items'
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
-- Composite foreign keys: every parent must belong to the same tenant
-- ---------------------------------------------------------------------------

do $do$
declare
  fk record;
begin
  for fk in
    select *
    from (values
      (
        'menu_item_ingredients_item_tenant_fkey',
        'menu_item_ingredients',
        $ddl$
        alter table public.menu_item_ingredients
          add constraint menu_item_ingredients_item_tenant_fkey
          foreign key (menu_item_id, restaurant_id)
          references public.menu_items (id, restaurant_id)
          on delete cascade
        $ddl$
      ),
      (
        'menu_item_ingredients_inventory_tenant_fkey',
        'menu_item_ingredients',
        $ddl$
        alter table public.menu_item_ingredients
          add constraint menu_item_ingredients_inventory_tenant_fkey
          foreign key (inventory_item_id, restaurant_id)
          references public.inventory_items (id, restaurant_id)
          on delete cascade
        $ddl$
      ),
      (
        'menu_modifier_ingredients_modifier_tenant_fkey',
        'menu_modifier_ingredients',
        $ddl$
        alter table public.menu_modifier_ingredients
          add constraint menu_modifier_ingredients_modifier_tenant_fkey
          foreign key (menu_modifier_id, restaurant_id)
          references public.menu_modifiers (id, restaurant_id)
          on delete cascade
        $ddl$
      ),
      (
        'menu_modifier_ingredients_inventory_tenant_fkey',
        'menu_modifier_ingredients',
        $ddl$
        alter table public.menu_modifier_ingredients
          add constraint menu_modifier_ingredients_inventory_tenant_fkey
          foreign key (inventory_item_id, restaurant_id)
          references public.inventory_items (id, restaurant_id)
          on delete cascade
        $ddl$
      )
    ) as v(name, target_table, ddl)
  loop
    if not exists (
      select 1
      from pg_constraint
      where conname = fk.name
        and conrelid = to_regclass(format('public.%I', fk.target_table))::oid
    ) then
      execute fk.ddl;
    end if;
  end loop;
end
$do$;

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index if not exists menu_item_ingredients_restaurant_item_idx
  on public.menu_item_ingredients (restaurant_id, menu_item_id);
create index if not exists menu_item_ingredients_inventory_idx
  on public.menu_item_ingredients (inventory_item_id);
create index if not exists menu_modifier_ingredients_restaurant_modifier_idx
  on public.menu_modifier_ingredients (restaurant_id, menu_modifier_id);
create index if not exists menu_modifier_ingredients_inventory_idx
  on public.menu_modifier_ingredients (inventory_item_id);

-- ---------------------------------------------------------------------------
-- RLS: members may read, only menu editors may manage links
-- ---------------------------------------------------------------------------

alter table public.menu_item_ingredients enable row level security;
alter table public.menu_modifier_ingredients enable row level security;

drop policy if exists menu_item_ingredients_select on public.menu_item_ingredients;
create policy menu_item_ingredients_select on public.menu_item_ingredients
  for select using (public.is_member(restaurant_id));

drop policy if exists menu_item_ingredients_insert on public.menu_item_ingredients;
create policy menu_item_ingredients_insert on public.menu_item_ingredients
  for insert with check (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

drop policy if exists menu_item_ingredients_update on public.menu_item_ingredients;
create policy menu_item_ingredients_update on public.menu_item_ingredients
  for update
  using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists menu_item_ingredients_delete on public.menu_item_ingredients;
create policy menu_item_ingredients_delete on public.menu_item_ingredients
  for delete using (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

drop policy if exists menu_modifier_ingredients_select on public.menu_modifier_ingredients;
create policy menu_modifier_ingredients_select on public.menu_modifier_ingredients
  for select using (public.is_member(restaurant_id));

drop policy if exists menu_modifier_ingredients_insert on public.menu_modifier_ingredients;
create policy menu_modifier_ingredients_insert on public.menu_modifier_ingredients
  for insert with check (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

drop policy if exists menu_modifier_ingredients_update on public.menu_modifier_ingredients;
create policy menu_modifier_ingredients_update on public.menu_modifier_ingredients
  for update
  using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists menu_modifier_ingredients_delete on public.menu_modifier_ingredients;
create policy menu_modifier_ingredients_delete on public.menu_modifier_ingredients
  for delete using (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

-- Public reads and order validation use the service role. These policies keep
-- the intended flow explicit if RLS is ever forced for service_role.
drop policy if exists menu_item_ingredients_select_service_role on public.menu_item_ingredients;
create policy menu_item_ingredients_select_service_role
  on public.menu_item_ingredients
  for select to service_role
  using (true);

drop policy if exists menu_modifier_ingredients_select_service_role on public.menu_modifier_ingredients;
create policy menu_modifier_ingredients_select_service_role
  on public.menu_modifier_ingredients
  for select to service_role
  using (true);

-- ---------------------------------------------------------------------------
-- Grants: no anon access to inventory data or its links
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.menu_item_ingredients to authenticated;
grant select, insert, update, delete on public.menu_modifier_ingredients to authenticated;
grant all on public.menu_item_ingredients to service_role;
grant all on public.menu_modifier_ingredients to service_role;
