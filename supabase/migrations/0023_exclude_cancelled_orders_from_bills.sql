-- Platoric — cancelled orders are voided tickets
--
-- Floor snapshots already omit cancelled orders. Session balances and bill
-- panels must agree, and an order with completed tenders cannot be voided.
-- Re-runnable.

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
  where o.table_session_id = p_session_id
    and o.restaurant_id = v_restaurant
    and o.status <> 'cancelled'::public.order_status;

  select coalesce(sum(p.amount_cents), 0) into v_paid
  from public.payments p
  where p.restaurant_id = v_restaurant
    and p.status = 'completed'::public.payment_status
    and (
      p.table_session_id = p_session_id
      or p.order_id in (
        select o.id from public.orders o
        where o.table_session_id = p_session_id
          and o.restaurant_id = v_restaurant
          and o.status <> 'cancelled'::public.order_status
      )
    );

  return greatest(v_total - v_paid, 0);
end
$fn$;

comment on function public.table_session_balance_cents(uuid, uuid) is
  'Internal balance helper for trusted session RPCs; cancelled orders and their tenders are excluded.';

revoke all on function public.table_session_balance_cents(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.table_session_balance_cents(uuid, uuid)
  to service_role;

create or replace function public.update_order_status(
  p_order_id uuid,
  p_status public.order_status
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := auth.uid();
  v_role public.member_role;
  v_restaurant_id uuid;
  v_from public.order_status;
  v_total_cents integer;
  v_paid integer;
  v_allowed boolean := false;
begin
  if v_actor is null or p_status is null then
    return false;
  end if;

  select o.restaurant_id, o.status, o.total_cents
  into v_restaurant_id, v_from, v_total_cents
  from public.orders o
  where o.id = p_order_id
  for update;
  if not found then
    return false;
  end if;

  select m.role into v_role
  from public.memberships m
  where m.restaurant_id = v_restaurant_id
    and m.user_id = v_actor
    and m.is_active;
  if not found or v_role is null
     or not (v_role = any (
       array['owner', 'manager', 'server', 'cashier', 'kitchen']::public.member_role[]
     )) then
    return false;
  end if;

  if v_from in ('paid', 'cancelled') or v_from = p_status then
    return false;
  end if;

  if p_status = 'cancelled'::public.order_status then
    v_allowed := v_role in ('owner', 'manager');
  elsif v_from = 'draft'::public.order_status then
    v_allowed := p_status = 'placed'::public.order_status
      and v_role in ('owner', 'manager', 'server');
  elsif v_from = 'placed'::public.order_status then
    v_allowed := p_status = 'preparing'::public.order_status
      and v_role in ('owner', 'manager', 'kitchen');
  elsif v_from = 'preparing'::public.order_status then
    v_allowed := p_status = 'ready'::public.order_status
      and v_role in ('owner', 'manager', 'kitchen');
  elsif v_from = 'ready'::public.order_status then
    v_allowed := p_status = 'served'::public.order_status
      and v_role in ('owner', 'manager', 'server');
  elsif v_from = 'served'::public.order_status then
    v_allowed := p_status = 'paid'::public.order_status
      and v_role in ('owner', 'manager', 'cashier');
  end if;

  if not v_allowed then
    return false;
  end if;

  -- A voided ticket cannot leave completed tenders behind. Refunds are not
  -- modelled yet, so cancellation is refused once cash has been recorded.
  if p_status = 'cancelled'::public.order_status then
    select coalesce(sum(p.amount_cents), 0) into v_paid
    from public.payments p
    where p.order_id = p_order_id
      and p.restaurant_id = v_restaurant_id
      and p.status = 'completed'::public.payment_status;
    if v_paid > 0 then
      return false;
    end if;
  end if;

  if p_status = 'paid'::public.order_status and v_total_cents > 0 then
    select coalesce(sum(p.amount_cents), 0) into v_paid
    from public.payments p
    where p.order_id = p_order_id
      and p.restaurant_id = v_restaurant_id
      and p.status = 'completed'::public.payment_status;
    if v_paid < v_total_cents then
      return false;
    end if;
  end if;

  update public.orders o
  set status = p_status, updated_at = now()
  where o.id = p_order_id;

  insert into public.audit_logs
    (restaurant_id, actor_id, action, entity, entity_id, metadata)
  values
    (v_restaurant_id, v_actor, 'order_status_changed', 'order', p_order_id::text,
     jsonb_build_object(
       'from', coalesce(v_from::text, 'unknown'),
       'to', coalesce(p_status::text, 'unknown'),
       'actor_id', coalesce(v_actor::text, ''),
       'role', coalesce(v_role::text, '')
     ));

  return true;
end
$fn$;

comment on function public.update_order_status(uuid, public.order_status) is
  'Role-gated, row-locked order state machine; refuses cancellation after a completed tender.';

revoke all on function public.update_order_status(uuid, public.order_status)
  from public, anon, authenticated, service_role;
grant execute on function public.update_order_status(uuid, public.order_status)
  to authenticated;
