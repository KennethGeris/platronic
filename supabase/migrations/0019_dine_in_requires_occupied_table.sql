-- Dine-in and QR tickets always belong to an occupied table. Takeout tickets
-- are table-less. The application checks this before insert; this trigger
-- closes the check/insert race and protects direct PostgREST writes too.
--
-- Existing rows are intentionally untouched: the trigger only runs on INSERT
-- or when one of the destination columns changes.

create or replace function public.enforce_order_table_occupancy()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_status public.table_status;
begin
  if NEW.order_type::text in ('dine_in', 'qr') then
    if NEW.table_id is null then
      raise exception 'dine-in orders require a table'
        using errcode = '23514', constraint = 'dine_in_orders_require_table';
    end if;

    select status into v_status
    from public.dining_tables
    where id = NEW.table_id
      and restaurant_id = NEW.restaurant_id;

    if not found then
      raise exception 'dine-in order table does not belong to this restaurant'
        using errcode = '23503', constraint = 'orders_table_tenant_fkey';
    end if;

    if v_status <> 'occupied'::public.table_status then
      raise exception 'dine-in orders require an occupied table'
        using errcode = '23514', constraint = 'dine_in_orders_require_occupied_table';
    end if;
  elsif NEW.order_type::text = 'takeout' and NEW.table_id is not null then
    raise exception 'takeout orders must not have a table'
      using errcode = '23514', constraint = 'takeout_orders_must_not_have_table';
  end if;

  return NEW;
end
$fn$;

drop trigger if exists orders_enforce_table_occupancy on public.orders;

create trigger orders_enforce_table_occupancy
  before insert or update of order_type, table_id, restaurant_id
  on public.orders
  for each row
  execute function public.enforce_order_table_occupancy();

comment on function public.enforce_order_table_occupancy() is
  'Service-role/application guard: dine-in and QR orders need an occupied tenant table; takeout orders must not carry a table.';
