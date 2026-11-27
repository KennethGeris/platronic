-- Platoric — persisted order-item modifier selections
--
-- Requires 0003_composite_fks.sql to have run first: order_items.restaurant_id
-- and the unique (id, restaurant_id) parent keys on orders/menu parents depend
-- on that migration. This table stores a snapshot of every selected modifier
-- so historical orders keep their names and cent deltas after a menu changes.

create table if not exists public.order_item_modifiers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  order_id uuid not null,
  order_item_id uuid not null,
  menu_modifier_id uuid,
  name_en text not null check (char_length(name_en) between 1 and 80),
  name_fr text not null check (char_length(name_fr) between 1 and 80),
  price_delta_cents integer not null default 0
    check (price_delta_cents between -1000000 and 1000000),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Parent uniqueness required by the composite foreign keys below
-- ---------------------------------------------------------------------------

do $do$
declare
  parent_table text;
  constraint_name text;
begin
  foreach parent_table in array array['menu_modifiers', 'order_items'] loop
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
        'order_item_modifiers_order_tenant_fkey',
        $ddl$
        alter table public.order_item_modifiers
          add constraint order_item_modifiers_order_tenant_fkey
          foreign key (order_id, restaurant_id)
          references public.orders (id, restaurant_id)
          on delete cascade
        $ddl$
      ),
      (
        'order_item_modifiers_item_tenant_fkey',
        $ddl$
        alter table public.order_item_modifiers
          add constraint order_item_modifiers_item_tenant_fkey
          foreign key (order_item_id, restaurant_id)
          references public.order_items (id, restaurant_id)
          on delete cascade
        $ddl$
      ),
      (
        'order_item_modifiers_modifier_tenant_fkey',
        $ddl$
        alter table public.order_item_modifiers
          add constraint order_item_modifiers_modifier_tenant_fkey
          foreign key (menu_modifier_id, restaurant_id)
          references public.menu_modifiers (id, restaurant_id)
          on delete set null (menu_modifier_id)
        $ddl$
      )
    ) as v(name, ddl)
  loop
    if not exists (
      select 1
      from pg_constraint
      where conname = fk.name
        and conrelid = 'public.order_item_modifiers'::regclass
    ) then
      execute fk.ddl;
    end if;
  end loop;
end
$do$;

-- The two parent FKs above cannot express that the order item belongs to the
-- same order, so enforce that relationship explicitly on every write.
create or replace function public.validate_order_item_modifier_parent()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if not exists (
    select 1
    from public.order_items oi
    where oi.id = new.order_item_id
      and oi.order_id = new.order_id
      and oi.restaurant_id = new.restaurant_id
  ) then
    raise exception 'order item % does not belong to order % in restaurant %',
      new.order_item_id, new.order_id, new.restaurant_id;
  end if;
  return new;
end
$fn$;

drop trigger if exists validate_order_item_modifier_parent
  on public.order_item_modifiers;
create trigger validate_order_item_modifier_parent
  before insert or update of order_id, order_item_id, restaurant_id
  on public.order_item_modifiers
  for each row execute function public.validate_order_item_modifier_parent();

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index if not exists order_item_modifiers_restaurant_order_idx
  on public.order_item_modifiers (restaurant_id, order_id);
create index if not exists order_item_modifiers_order_item_idx
  on public.order_item_modifiers (order_item_id);
create index if not exists order_item_modifiers_menu_modifier_idx
  on public.order_item_modifiers (menu_modifier_id);
create index if not exists order_item_modifiers_restaurant_created_idx
  on public.order_item_modifiers (restaurant_id, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.order_item_modifiers enable row level security;

drop policy if exists order_item_modifiers_select_member
  on public.order_item_modifiers;
create policy order_item_modifiers_select_member
  on public.order_item_modifiers
  for select to authenticated
  using (public.is_member(restaurant_id));

drop policy if exists order_item_modifiers_insert_member
  on public.order_item_modifiers;
create policy order_item_modifiers_insert_member
  on public.order_item_modifiers
  for insert to authenticated
  with check (
    public.has_role(
      restaurant_id,
      array['owner', 'manager', 'server', 'cashier']::public.member_role[]
    )
  );

-- The anonymous QR route writes through the service role. Supabase bypasses
-- RLS for that role, but these policies document and allow the controlled flow
-- explicitly if RLS is ever forced for service_role.
drop policy if exists order_item_modifiers_select_service_role
  on public.order_item_modifiers;
create policy order_item_modifiers_select_service_role
  on public.order_item_modifiers
  for select to service_role
  using (true);

drop policy if exists order_item_modifiers_insert_service_role
  on public.order_item_modifiers;
create policy order_item_modifiers_insert_service_role
  on public.order_item_modifiers
  for insert to service_role
  with check (restaurant_id is not null);

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.order_item_modifiers to authenticated;
grant all on public.order_item_modifiers to service_role;
grant execute on function public.validate_order_item_modifier_parent()
  to authenticated, service_role;
