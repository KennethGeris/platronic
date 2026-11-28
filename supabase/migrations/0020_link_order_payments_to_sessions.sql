-- Counter payments recorded from /orders use the legacy four-argument RPC,
-- which only stores order_id. The floor bill and close-session balance both
-- need those tenders to be visible to the order's table session. This migration
-- backfills existing rows and makes future order-level payments inherit the
-- session from their order.

-- Existing order-level payments are append-only, so the trusted migration
-- session must opt into a metadata-only update.
do $do$
begin
  perform set_config('platoric.payment_rpc', 'on', true);

  update public.payments p
     set table_session_id = o.table_session_id,
         updated_at = now()
    from public.orders o
   where p.order_id = o.id
     and p.restaurant_id = o.restaurant_id
     and p.table_session_id is null
     and o.table_session_id is not null;
end
$do$;

create or replace function public.set_payment_session_from_order()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  if new.table_session_id is null and new.order_id is not null then
    select o.table_session_id
      into new.table_session_id
      from public.orders o
     where o.id = new.order_id
       and o.restaurant_id = new.restaurant_id;
  end if;
  return new;
end
$fn$;

drop trigger if exists set_payment_session_from_order on public.payments;

-- Trigger names run alphabetically: this fills the session before
-- validate_payment_session checks it.
create trigger set_payment_session_from_order
  before insert or update of order_id, restaurant_id
  on public.payments
  for each row
  execute function public.set_payment_session_from_order();

revoke all on function public.set_payment_session_from_order() from public, anon, authenticated;
grant execute on function public.set_payment_session_from_order() to service_role;

comment on function public.set_payment_session_from_order() is
  'Links order-level counter tenders to their order table session so floor bills do not undercount payments.';

-- The live floor subscribes to these tables; without publication, a payment
-- made on /orders cannot invalidate an already-open floor detail panel.
do $$
declare
  target_table text;
begin
  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    create publication supabase_realtime;
  end if;

  foreach target_table in array array['payments', 'reservations'] loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = target_table
    ) then
      execute format(
        'alter publication supabase_realtime add table public.%I',
        target_table
      );
    end if;
  end loop;
end
$$;

do $do$
declare
  v_table text;
begin
  foreach v_table in array array['payments', 'reservations'] loop
    if exists (
      select 1
      from pg_class c
      where c.oid = to_regclass(format('public.%I', v_table))
        and c.relreplident <> 'f'
    ) then
      execute format('alter table public.%I replica identity full', v_table);
    end if;
  end loop;
end
$do$;

-- Rollback (manual, in a maintenance window):
--   DROP TRIGGER IF EXISTS set_payment_session_from_order ON public.payments;
--   DROP FUNCTION IF EXISTS public.set_payment_session_from_order();
--   ALTER PUBLICATION supabase_realtime DROP TABLE public.payments;
--   ALTER PUBLICATION supabase_realtime DROP TABLE public.reservations;
--   ALTER TABLE public.payments REPLICA IDENTITY DEFAULT;
--   ALTER TABLE public.reservations REPLICA IDENTITY DEFAULT;
