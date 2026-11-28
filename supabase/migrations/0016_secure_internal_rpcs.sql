-- Platoric — lock down internal table-session helpers
--
-- 0011 granted EXECUTE on two SECURITY DEFINER helpers to `authenticated`.
-- The trigger path needs that privilege, but a client could call them directly:
-- `reconcile_dining_table_status(uuid)` could rewrite another tenant's table
-- status, and `table_session_balance_cents(uuid, uuid)` could disclose a
-- foreign session balance when the caller supplied a matching tenant id.
--
-- These functions are now internal: only `service_role` and trusted triggers
-- (which run as the function owner) may execute them. They also re-derive and
-- check membership from the target row whenever an authenticated user is
-- present, so a future accidental grant cannot reintroduce a cross-tenant write.
--
-- Every statement is idempotent.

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

  -- NULL actor means a trusted trigger or service_role; authenticated callers
  -- must belong to the restaurant that owns this table.
  if auth.uid() is not null and not public.has_role(
    v_restaurant_id,
    array['owner', 'manager', 'server', 'cashier']::public.member_role[]
  ) then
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
  'Internal derived-status helper for trusted triggers and service_role; never callable by authenticated clients.';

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
  -- The tenant is never inferred from the session alone: callers must state it
  -- so a foreign id cannot be used to probe another restaurant's balance.
  if p_session_id is null or p_restaurant_id is null then
    return null;
  end if;

  select s.restaurant_id into v_restaurant
  from public.table_sessions s
  where s.id = p_session_id;

  if not found or v_restaurant <> p_restaurant_id then
    return null;
  end if;

  if auth.uid() is not null and not public.has_role(
    p_restaurant_id,
    array['owner', 'manager', 'server', 'cashier']::public.member_role[]
  ) then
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

comment on function public.table_session_balance_cents(uuid, uuid) is
  'Internal balance helper for trusted session RPCs; requires an explicit tenant and is never callable by authenticated clients.';

revoke all on function public.reconcile_dining_table_status(uuid)
  from public, anon, authenticated;
revoke all on function public.table_session_balance_cents(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.reconcile_dining_table_status(uuid)
  to service_role;
grant execute on function public.table_session_balance_cents(uuid, uuid)
  to service_role;

-- Rollback (manual, in a maintenance window):
--   grant execute on function public.reconcile_dining_table_status(uuid) to authenticated;
--   grant execute on function public.table_session_balance_cents(uuid, uuid) to authenticated;
