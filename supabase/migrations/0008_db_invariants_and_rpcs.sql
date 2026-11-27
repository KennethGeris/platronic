-- Platoric — database invariants and trusted RPCs
--
-- Hardening pass for the flows that already exist in src/. Every object below
-- is created idempotently, no data is deleted, and legacy rows are never
-- rewritten. The application continues to use the same RPC names and argument
-- names; only privileged table writes are tightened.
--
--   * invitation acceptance is a service-role-only, row-locked RPC;
--   * loyalty changes and order status changes are audited RPCs backed by
--     trigger guards (not by SECURITY DEFINER alone);
--   * payments are append-only until a dedicated refund RPC exists;
--   * reservations gain an overlap exclusion constraint when legacy data is
--     clean; conflicting legacy data fails the migration loudly;
--   * NOT VALID tenant foreign keys from 0003 are validated when possible;
--   * the KDS publication from 0006 gets FULL replica identity where needed.

-- ---------------------------------------------------------------------------
-- Prerequisites: unique membership key and loyalty audit actor
-- ---------------------------------------------------------------------------

-- 0001 already declares UNIQUE (restaurant_id, user_id). Add it explicitly if
-- that table was created outside 0001; duplicates must be repaired first because
-- invitation acceptance relies on the arbiter index.
do $do$
declare
  v_restaurant_attnum smallint;
  v_user_attnum smallint;
begin
  select attnum into v_restaurant_attnum
  from pg_attribute
  where attrelid = 'public.memberships'::regclass and attname = 'restaurant_id';
  select attnum into v_user_attnum
  from pg_attribute
  where attrelid = 'public.memberships'::regclass and attname = 'user_id';

  if not exists (
    select 1
    from pg_index i
    where i.indrelid = 'public.memberships'::regclass
      and i.indisunique
      and i.indnkeyatts = 2
      and i.indkey[0] = v_restaurant_attnum
      and i.indkey[1] = v_user_attnum
  ) then
    if exists (
      select 1 from public.memberships
      group by restaurant_id, user_id
      having count(*) > 1
    ) then
      -- accept_staff_invitation() uses ON CONFLICT (restaurant_id, user_id),
      -- which requires this arbiter index. Continuing would silently break
      -- every invitation acceptance with a generic error.
      raise exception 'Cannot create memberships_restaurant_user_uidx: duplicate (restaurant_id, user_id) rows exist';
    else
      execute 'create unique index memberships_restaurant_user_uidx '
           || 'on public.memberships (restaurant_id, user_id)';
    end if;
  end if;
end
$do$;

-- 0005 records when an invitation was accepted but not who accepted it. The
-- trusted RPC below must be able to make repeat acceptance idempotent per user.
alter table public.staff_invitations
  add column if not exists accepted_by uuid
  references auth.users (id) on delete set null;

-- loyalty_transactions did not record an actor in 0001. The trusted RPC writes
-- auth.uid() here; service-role calls leave it null.
alter table public.loyalty_transactions
  add column if not exists created_by uuid references auth.users (id) on delete set null;

comment on column public.customers.loyalty_points is
  'Change only through public.adjust_customer_loyalty(); direct UPDATEs are rejected by guard_customer_loyalty_points.';

-- ---------------------------------------------------------------------------
-- 1. public.accept_staff_invitation (service role only)
-- ---------------------------------------------------------------------------

create or replace function public.accept_staff_invitation(
  p_token text,
  p_user_id uuid,
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_invite public.staff_invitations%rowtype;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_already boolean := false;
begin
  if p_token is null or btrim(p_token) = '' or p_user_id is null or v_email = '' then
    return jsonb_build_object('ok', false, 'error', 'invalidInvite');
  end if;

  -- Never create a membership for an id that is not a real auth user.
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    return jsonb_build_object('ok', false, 'error', 'invalidInvite');
  end if;

  -- The row lock serializes concurrent accept/revoke calls for one token.
  select i.* into v_invite
  from public.staff_invitations i
  where i.token = btrim(p_token)
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalidInvite');
  end if;

  if v_invite.revoked_at is not null then
    return jsonb_build_object('ok', false, 'error', 'revoked');
  end if;

  -- An owner token must never be accepted through this path, even if the role
  -- enum or a legacy row allows it.
  if v_invite.role is null
     or not (v_invite.role = any (
       array['manager', 'server', 'cashier', 'kitchen']::public.member_role[]
     )) then
    return jsonb_build_object('ok', false, 'error', 'invalidInvite');
  end if;

  if lower(btrim(v_invite.email)) <> v_email then
    return jsonb_build_object('ok', false, 'error', 'emailMismatch');
  end if;

  v_already := v_invite.accepted_at is not null;
  if v_already and v_invite.accepted_by is distinct from p_user_id then
    return jsonb_build_object('ok', false, 'error', 'invalidInvite');
  end if;

  -- A repeat acceptance by the same user is idempotent, including after the
  -- token has expired. A fresh acceptance of an expired token is rejected.
  if not v_already and (v_invite.expires_at is null or v_invite.expires_at <= now()) then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;

  begin
    insert into public.memberships as m (restaurant_id, user_id, role, is_active)
    values (v_invite.restaurant_id, p_user_id, v_invite.role, true)
    on conflict (restaurant_id, user_id) do update
      set role = excluded.role,
          is_active = true,
          updated_at = now()
      where m.role <> 'owner'::public.member_role
        and (m.is_active is not true or m.role is distinct from excluded.role);

    -- An existing owner membership is left untouched; any other conflicting
    -- membership must match the invitation and be active.
    if not exists (
      select 1 from public.memberships m
      where m.restaurant_id = v_invite.restaurant_id
        and m.user_id = p_user_id
        and m.is_active
        and (m.role = v_invite.role or m.role = 'owner'::public.member_role)
    ) then
      return jsonb_build_object('ok', false, 'error', 'invalidInvite');
    end if;

    update public.staff_invitations i
    set accepted_at = coalesce(i.accepted_at, now()),
        accepted_by = coalesce(i.accepted_by, p_user_id),
        updated_at = now()
    where i.id = v_invite.id;

    return jsonb_build_object('ok', true, 'alreadyAccepted', v_already);
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'generic');
  end;
end
$fn$;

comment on function public.accept_staff_invitation(text, uuid, text) is
  'Service-role-only token acceptance: validates user, email, expiry and revocation under a row lock, then upserts a non-owner membership.';

revoke all on function public.accept_staff_invitation(text, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.accept_staff_invitation(text, uuid, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 2. public.adjust_customer_loyalty + unaudited-write guard
-- ---------------------------------------------------------------------------

create or replace function public.guard_customer_loyalty_points()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if tg_op = 'INSERT' then
    if coalesce(new.loyalty_points, 0) <> 0
       and coalesce(pg_catalog.current_setting('platoric.loyalty_rpc', true), '') <> 'on' then
      raise exception 'new customers must start at zero loyalty points';
    end if;
  elsif new.loyalty_points is distinct from old.loyalty_points
        and coalesce(pg_catalog.current_setting('platoric.loyalty_rpc', true), '') <> 'on' then
    raise exception 'loyalty_points may only be changed by adjust_customer_loyalty()';
  end if;
  return new;
end
$fn$;

drop trigger if exists guard_customer_loyalty_points on public.customers;
create trigger guard_customer_loyalty_points
  before update of loyalty_points on public.customers
  for each row execute function public.guard_customer_loyalty_points();

drop trigger if exists guard_customer_loyalty_points_insert on public.customers;
create trigger guard_customer_loyalty_points_insert
  before insert on public.customers
  for each row execute function public.guard_customer_loyalty_points();

create or replace function public.adjust_customer_loyalty(
  p_customer_id uuid,
  p_restaurant_id uuid,
  p_points_delta integer,
  p_reason text,
  p_allow_negative boolean default false
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_balance integer;
  v_next integer;
  v_reason text := btrim(coalesce(p_reason, ''));
  -- A PostgREST service-role call still carries a role claim but no user sub.
  -- Requiring both prevents a direct SQL session from spoofing service access
  -- by setting only the role GUC.
  v_service_call boolean :=
    auth.uid() is null
    and coalesce(auth.role(),
                 pg_catalog.current_setting('request.jwt.claim.role', true), '')
      = 'service_role';
begin
  -- auth.uid() is still the JWT subject inside a SECURITY DEFINER function.
  if not v_service_call and (
    auth.uid() is null or not exists (
      select 1 from public.memberships m
      where m.restaurant_id = p_restaurant_id
        and m.user_id = auth.uid()
        and m.is_active
        and m.role = any (
          array['owner', 'manager', 'cashier']::public.member_role[]
        )
    )
  ) then
    raise exception 'forbidden';
  end if;

  if p_points_delta is null or p_points_delta = 0 then
    raise exception 'points delta must be non-zero';
  end if;
  -- Matches loyaltyReasonSchema in src/lib/customers/schemas.ts.
  if char_length(v_reason) > 280 then
    raise exception 'reason must be at most 280 characters';
  end if;
  if v_reason = '' then
    v_reason := 'manual adjustment';
  end if;

  -- Row lock keeps the balance and its audit row atomic under concurrency.
  select c.loyalty_points into v_balance
  from public.customers c
  where c.id = p_customer_id and c.restaurant_id = p_restaurant_id
  for update;
  if not found then
    raise exception 'customer not found in restaurant';
  end if;

  v_next := v_balance + p_points_delta;
  if v_next < 0 and coalesce(p_allow_negative, false) is not true then
    raise exception 'loyalty balance cannot go negative';
  end if;

  -- Transaction-local capability for the guard; reset on every path.
  perform pg_catalog.set_config('platoric.loyalty_rpc', 'on', true);
  begin
    update public.customers c
    set loyalty_points = v_next, updated_at = now()
    where c.id = p_customer_id and c.restaurant_id = p_restaurant_id;

    insert into public.loyalty_transactions
      (restaurant_id, customer_id, points_delta, reason, created_by)
    values
      (p_restaurant_id, p_customer_id, p_points_delta, v_reason, auth.uid());

    perform pg_catalog.set_config('platoric.loyalty_rpc', '', true);
  exception when others then
    perform pg_catalog.set_config('platoric.loyalty_rpc', '', true);
    raise;
  end;

  return v_next;
end
$fn$;

comment on function public.adjust_customer_loyalty(uuid, uuid, integer, text, boolean) is
  'Atomic tenant-scoped loyalty adjustment with an audit row; the only path allowed to change customers.loyalty_points.';

revoke all on function public.guard_customer_loyalty_points() from public, anon, authenticated;
revoke all on function public.adjust_customer_loyalty(uuid, uuid, integer, text, boolean)
  from public, anon;
grant execute on function public.adjust_customer_loyalty(uuid, uuid, integer, text, boolean)
  to authenticated, service_role;

-- Audit rows are written only by the trusted RPC above; existing SELECT
-- policies and reader UI are unchanged.
revoke insert, update, delete on public.loyalty_transactions from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. public.update_order_status + staff-write lockdown
-- ---------------------------------------------------------------------------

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

  -- Lock first: concurrent KDS/cashier clicks then see the committed status.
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

  -- Station boundaries: kitchen prepares, server serves, cashier takes
  -- payment; owner/manager may cover any active step. Draft may only become
  -- placed (owner/manager/server).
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

  -- Cashier/owner promotion requires a completed tender covering the total.
  -- A comped/zero-total order has no cash to collect and no payment row.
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

  -- 0001 calls this column `entity` and the detail blob `metadata`.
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
  'Role-gated, row-locked order state machine with completed-payment check and an audit_logs entry.';

revoke all on function public.update_order_status(uuid, public.order_status)
  from public, anon, authenticated, service_role;
grant execute on function public.update_order_status(uuid, public.order_status)
  to authenticated;

-- All staff/KDS status writes go through the RPC. service_role keeps INSERT /
-- DELETE for the server-side order flows from 0001/0004; SELECT/INSERT/DELETE
-- grants for authenticated users are untouched.
revoke update on public.orders from anon, authenticated;

-- Audit rows are written by trusted SECURITY DEFINER functions only. SELECT
-- stays available to the existing RLS policy; no policy is changed here.
revoke insert, update, delete on public.audit_logs from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Payments are append-only until a refund RPC is introduced
-- ---------------------------------------------------------------------------

create or replace function public.guard_payment_updates()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if coalesce(pg_catalog.current_setting('platoric.payment_rpc', true), '') <> 'on' then
    raise exception 'payments are append-only; use a trusted RPC';
  end if;
  return new;
end
$fn$;

drop trigger if exists guard_payment_updates on public.payments;
create trigger guard_payment_updates
  before update on public.payments
  for each row execute function public.guard_payment_updates();

revoke all on function public.guard_payment_updates() from public, anon, authenticated;

-- Counter tender is append-only: direct INSERT/UPDATE/DELETE would let a
-- client erase or duplicate a completed payment. The RPC below is the only
-- authenticated write path; service_role keeps administrative access for
-- future migrations and support tooling.
revoke insert, update, delete on public.payments from anon, authenticated;

comment on trigger guard_payment_updates on public.payments is
  'Append-only guard; a future trusted refund RPC may set platoric.payment_rpc locally.';

-- ---------------------------------------------------------------------------
-- 4b. public.record_cash_payment — atomic counter tender
-- ---------------------------------------------------------------------------

create or replace function public.record_cash_payment(
  p_order_id uuid,
  p_payment_id uuid,
  p_amount_cents integer,
  p_method text default 'cash'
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

  -- Lock the order first so two distinct payment IDs cannot both read the
  -- same outstanding balance and overpay.
  select o.restaurant_id, o.status, o.total_cents
  into v_restaurant_id, v_status, v_total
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

  -- A repeated submit must replay the identical tender, never silently accept
  -- a different amount or method under the same client-generated ID.
  select p.* into v_existing
  from public.payments p
  where p.id = p_payment_id;
  if found then
    if v_existing.order_id <> p_order_id
       or v_existing.restaurant_id <> v_restaurant_id
       or v_existing.method <> v_method
       or v_existing.amount_cents <> p_amount_cents
       or v_existing.status <> 'completed'::public.payment_status then
      return jsonb_build_object('ok', false, 'error', 'conflict');
    end if;
    -- A replay can still complete promotion if an earlier request inserted the
    -- tender but crashed before the status update.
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
      'ok', true, 'alreadyRecorded', true, 'orderStatus', v_status::text
    );
  end if;

  if v_status <> 'served'::public.order_status then
    return jsonb_build_object('ok', false, 'error', 'invalidStatus');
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
    (id, restaurant_id, order_id, method, amount_cents, status, created_by)
  values
    (p_payment_id, v_restaurant_id, p_order_id, v_method, p_amount_cents,
     'completed'::public.payment_status, v_actor);

  if v_paid + p_amount_cents >= v_total
     and not public.update_order_status(p_order_id, 'paid'::public.order_status) then
    -- Roll back the tender instead of leaving an unpromoted paid order.
    raise exception 'order could not be marked paid';
  end if;

  return jsonb_build_object(
    'ok', true, 'alreadyRecorded', false,
    'orderStatus', case when v_paid + p_amount_cents >= v_total
      then 'paid' else v_status::text end
  );
end
$fn$;

comment on function public.record_cash_payment(uuid, uuid, integer, text) is
  'Atomic tenant-scoped counter tender: row lock, idempotency, overpayment check, then audited paid transition.';

revoke all on function public.record_cash_payment(uuid, uuid, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.record_cash_payment(uuid, uuid, integer, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Reservation overlap protection
-- ---------------------------------------------------------------------------

-- btree_gist supplies the uuid equality operator class. Supabase installs it
-- in `extensions`; keep that schema on the search path while creating the
-- exclusion constraint so `with =` resolves for uuid columns.
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
set search_path = public, extensions;

-- A zero or negative duration would produce an invalid range at write time.
alter table public.reservations
  drop constraint if exists reservations_duration_positive_check;
alter table public.reservations
  add constraint reservations_duration_positive_check check (duration_minutes > 0);

do $do$
declare
  v_overlap_pairs bigint;
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'reservations_no_overlap'
      and conrelid = 'public.reservations'::regclass
  ) then
    return;
  end if;

  -- timestamptz + interval is STABLE (DST depends on TimeZone), so the old
  -- tstzrange expression could never back an index. Convert to UTC wall time
  -- and add the duration there: timezone(text, timestamptz), make_interval,
  -- timestamp + interval, and tsrange are all IMMUTABLE. The same expression
  -- is used in the constraint itself.
  select count(*) into v_overlap_pairs
  from public.reservations a
  join public.reservations b
    on b.id < a.id
   and b.restaurant_id = a.restaurant_id
   and b.table_id = a.table_id
   and a.status not in ('cancelled'::public.reservation_status, 'no_show'::public.reservation_status)
   and b.status not in ('cancelled'::public.reservation_status, 'no_show'::public.reservation_status)
   and tsrange(
         pg_catalog.timezone('UTC', a.reserved_at),
         pg_catalog.timezone('UTC', a.reserved_at)
           + pg_catalog.make_interval(mins => a.duration_minutes),
         '[)'
       ) && tsrange(
         pg_catalog.timezone('UTC', b.reserved_at),
         pg_catalog.timezone('UTC', b.reserved_at)
           + pg_catalog.make_interval(mins => b.duration_minutes),
         '[)'
       );

  if v_overlap_pairs > 0 then
    -- Fail loudly: a silent NOTICE would leave the application check as the
    -- only overlap protection and allow double bookings under concurrency.
    raise exception 'reservations_no_overlap: % overlapping legacy pairs; repair data before 0008', v_overlap_pairs;
  end if;

  alter table public.reservations
    add constraint reservations_no_overlap
    exclude using gist (
      restaurant_id with =,
      table_id with =,
      (tsrange(
        pg_catalog.timezone('UTC', reserved_at),
        pg_catalog.timezone('UTC', reserved_at)
          + pg_catalog.make_interval(mins => duration_minutes),
        '[)'
      )) with &&
    )
    where (
      table_id is not null
      and status not in ('cancelled'::public.reservation_status, 'no_show'::public.reservation_status)
    );
end
$do$;

reset search_path;

-- ---------------------------------------------------------------------------
-- 6. Realtime replica identity (0006 already publishes these tables)
-- ---------------------------------------------------------------------------

-- A whole-table publication such as supabase_realtime includes
-- order_items.restaurant_id automatically. FULL identity gives UPDATE/DELETE
-- payloads the old row values; RLS still filters what each client receives.
do $do$
declare
  v_table text;
begin
  foreach v_table in array array['orders', 'order_items', 'dining_tables'] loop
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

-- ---------------------------------------------------------------------------
-- 7. Validate 0003 tenant FKs when data is clean; orphan sequence guard
-- ---------------------------------------------------------------------------

-- These are the constraints 0003 added NOT VALID. Validation is attempted only
-- for real, still-unvalidated FKs in public; a legacy bad row logs a NOTICE
-- instead of aborting the migration. New writes have been constrained since
-- 0003 regardless of validation state.
do $do$
declare
  v_fk record;
begin
  for v_fk in
    select n.nspname as schema_name, c.relname as table_name, con.conname
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where con.contype = 'f'
      and con.convalidated = false
      and n.nspname = 'public'
      and con.conname = any (array[
        'menu_items_category_tenant_fkey',
        'menu_modifiers_item_tenant_fkey',
        'reservations_table_tenant_fkey',
        'reservations_customer_tenant_fkey',
        'orders_table_tenant_fkey',
        'orders_customer_tenant_fkey',
        'payments_order_tenant_fkey',
        'order_items_order_tenant_fkey',
        'loyalty_transactions_customer_tenant_fkey',
        'loyalty_transactions_order_tenant_fkey'
      ]::text[])
  loop
    begin
      execute format(
        'alter table %I.%I validate constraint %I',
        v_fk.schema_name, v_fk.table_name, v_fk.conname
      );
      raise notice 'Validated %.%', v_fk.table_name, v_fk.conname;
    exception when others then
      raise notice 'Skipped validation of %.%: %', v_fk.table_name, v_fk.conname, sqlerrm;
    end;
  end loop;
end
$do$;

-- 0004 replaced the global identity with per-tenant counters. If its old
-- sequence survived, drop it only when nothing depends on it; never touch data.
do $do$
declare
  v_sequence oid;
begin
  select c.oid into v_sequence
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'orders_order_number_seq'
    and c.relkind = 'S';

  if v_sequence is not null then
    if exists (
      -- Only dependencies where another relation/function refers to the
      -- sequence; ignore its normal dependency on the schema.
      select 1 from pg_depend d
      where d.refclassid = 'pg_class'::regclass
        and d.refobjid = v_sequence
        and d.objid <> v_sequence
    ) then
      raise notice 'Kept public.orders_order_number_seq: it is still referenced';
    else
      execute 'drop sequence if exists public.orders_order_number_seq';
      raise notice 'Dropped unused public.orders_order_number_seq';
    end if;
  end if;
end
$do$;

-- ---------------------------------------------------------------------------
-- Rollback (manual, in a maintenance window)
-- ---------------------------------------------------------------------------
--
--   alter table public.reservations drop constraint if exists reservations_no_overlap;
--   drop trigger if exists guard_payment_updates on public.payments;
--   drop function if exists public.guard_payment_updates();
--   drop trigger if exists guard_customer_loyalty_points on public.customers;
--   drop function if exists public.guard_customer_loyalty_points();
--   drop function if exists public.accept_staff_invitation(text, uuid, text);
--   drop function if exists public.adjust_customer_loyalty(uuid, uuid, integer, text, boolean);
--   drop function if exists public.update_order_status(uuid, public.order_status);
--
--   grant update on public.orders, public.payments to authenticated;
--   grant insert, update, delete on public.audit_logs to authenticated;
--   grant execute on function public.accept_staff_invitation(text, uuid, text) to service_role;
--   grant execute on function public.adjust_customer_loyalty(uuid, uuid, integer, text, boolean)
--     to authenticated, service_role;
--   grant execute on function public.update_order_status(uuid, public.order_status)
--     to authenticated, service_role;
--
--   alter table public.orders replica identity default;
--   alter table public.order_items replica identity default;
--   alter table public.dining_tables replica identity default;
--
--   -- Drops data in the added column; only do this during a real rollback.
--   alter table public.loyalty_transactions drop column if exists created_by;
--   drop index if exists public.memberships_restaurant_user_uidx;
--
-- Validated constraints cannot be reversed with VALIDATE; dropping/re-adding
-- the 0003 constraints as NOT VALID is only necessary if legacy rows return.
