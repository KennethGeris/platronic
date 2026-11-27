-- Platoric — public table booking
--
-- Guest availability and booking are served by service-role-only functions.
-- The browser never reads dining_tables or reservations directly, so QR tokens,
-- staff notes, and other guests' contact details stay off the public surface.
--
-- A "taken" table is any table not currently marked `available` by staff.
-- Active reservations also hold their table for their full duration. Booking
-- re-checks both conditions inside the same transaction that inserts the row,
-- and a request id makes network retries idempotent.
--
-- Every statement is idempotent. No existing row is rewritten.

create table if not exists public.booking_requests (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  reservation_id uuid not null references public.reservations (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists booking_requests_restaurant_created_idx
  on public.booking_requests (restaurant_id, created_at desc);

alter table public.booking_requests enable row level security;

revoke all on table public.booking_requests from anon, authenticated;
grant select, insert on public.booking_requests to service_role;

comment on table public.booking_requests is
  'Idempotency ledger for anonymous table bookings created through the public guest flow.';

-- ---------------------------------------------------------------------------
-- 1. Public availability
-- ---------------------------------------------------------------------------

create or replace function public.get_public_booking_availability(
  p_slug text,
  p_date date,
  p_party integer
)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $fn$
  with restaurant as (
    select id, timezone
    from public.restaurants
    where slug = btrim(p_slug)
      and is_published = true
  ),
  generated_slots as (
    select g.slot::time as slot_time
    from generate_series(
      timestamp '2000-01-01 10:00:00',
      timestamp '2000-01-01 21:30:00',
      interval '30 minutes'
    ) as g(slot)
  ),
  evaluated as (
    select
      s.slot_time,
      (
        now() < ((p_date + s.slot_time) at time zone r.timezone)
        and exists (
          select 1
          from public.dining_tables t
          where t.restaurant_id = r.id
            and t.status = 'available'::public.table_status
            and t.seats >= p_party
            and not exists (
              select 1
              from public.reservations v
              where v.restaurant_id = r.id
                and v.table_id = t.id
                and v.status not in (
                  'cancelled'::public.reservation_status,
                  'no_show'::public.reservation_status
                )
                and tsrange(
                  pg_catalog.timezone('UTC', v.reserved_at),
                  pg_catalog.timezone('UTC', v.reserved_at)
                    + pg_catalog.make_interval(mins => v.duration_minutes),
                  '[)'
                ) && tsrange(
                  pg_catalog.timezone(
                    'UTC',
                    (p_date + s.slot_time) at time zone r.timezone
                  ),
                  pg_catalog.timezone(
                    'UTC',
                    (p_date + s.slot_time) at time zone r.timezone
                  ) + pg_catalog.make_interval(mins => 90),
                  '[)'
                )
            )
        )
      ) as available
    from restaurant r
    cross join generated_slots s
    where p_party between 1 and 20
  )
  select jsonb_build_object(
    'ok', true,
    'date', p_date,
    'timezone', r.timezone,
    'slots', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'time', to_char(e.slot_time, 'HH24:MI'),
          'available', e.available
        )
        order by e.slot_time
      ),
      '[]'::jsonb
    )
  )
  from restaurant r
  left join evaluated e on true
  group by r.timezone;
$fn$;

comment on function public.get_public_booking_availability(text, date, integer) is
  'Service-role-only guest availability: 30-minute slots filtered by the restaurant timezone, past times, live table status, and active reservations.';

revoke all on function public.get_public_booking_availability(text, date, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.get_public_booking_availability(text, date, integer)
  to service_role;

-- ---------------------------------------------------------------------------
-- 2. Atomic public booking
-- ---------------------------------------------------------------------------

create or replace function public.create_public_booking(
  p_request_id uuid,
  p_slug text,
  p_local_date date,
  p_local_time time,
  p_party integer,
  p_customer_name text,
  p_customer_phone text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_restaurant public.restaurants%rowtype;
  v_table_id uuid;
  v_table_label text;
  v_reservation_id uuid;
  v_reserved_at timestamptz;
  v_today date;
  v_request_restaurant uuid;
  v_existing jsonb;
  v_booking jsonb;
begin
  if p_request_id is null
    or p_slug is null
    or p_local_date is null
    or p_local_time is null
    or p_party is null
    or p_party < 1
    or p_party > 20
    or p_customer_name is null
    or char_length(btrim(p_customer_name)) not between 1 and 120
    or p_customer_phone is null
    or char_length(btrim(p_customer_phone)) not between 3 and 40 then
    return jsonb_build_object('ok', false, 'error', 'invalidInput');
  end if;

  if extract(hour from p_local_time) not between 10 and 21
    or extract(minute from p_local_time) not in (0, 30)
    or extract(second from p_local_time) <> 0 then
    return jsonb_build_object('ok', false, 'error', 'invalidSlot');
  end if;

  select * into v_restaurant
  from public.restaurants
  where slug = btrim(p_slug)
    and is_published = true;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'restaurantUnavailable');
  end if;

  v_today := (now() at time zone v_restaurant.timezone)::date;
  if p_local_date < v_today or p_local_date > v_today + 30 then
    return jsonb_build_object('ok', false, 'error', 'invalidDate');
  end if;

  v_reserved_at := (p_local_date + p_local_time) at time zone v_restaurant.timezone;
  if v_reserved_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'slotUnavailable');
  end if;

  select br.restaurant_id into v_request_restaurant
  from public.booking_requests br
  where br.id = p_request_id;

  if found and v_request_restaurant <> v_restaurant.id then
    return jsonb_build_object('ok', false, 'error', 'invalidInput');
  end if;

  select jsonb_build_object(
    'id', r.id,
    'reference', upper(substr(r.id::text, 1, 8)),
    'date', to_char(r.reserved_at at time zone v_restaurant.timezone, 'YYYY-MM-DD'),
    'time', to_char(r.reserved_at at time zone v_restaurant.timezone, 'HH24:MI'),
    'party', r.party_size,
    'tableLabel', t.label,
    'restaurantName', v_restaurant.name,
    'status', r.status
  )
  into v_existing
  from public.booking_requests br
  join public.reservations r on r.id = br.reservation_id
  left join public.dining_tables t on t.id = r.table_id
  where br.id = p_request_id
    and br.restaurant_id = v_restaurant.id;

  if v_existing is not null then
    return jsonb_build_object('ok', true, 'replayed', true, 'booking', v_existing);
  end if;

  begin
    select t.id, t.label into v_table_id, v_table_label
    from public.dining_tables t
    where t.restaurant_id = v_restaurant.id
      and t.status = 'available'::public.table_status
      and t.seats >= p_party
      and not exists (
        select 1
        from public.reservations r
        where r.restaurant_id = v_restaurant.id
          and r.table_id = t.id
          and r.status not in (
            'cancelled'::public.reservation_status,
            'no_show'::public.reservation_status
          )
          and tsrange(
            pg_catalog.timezone('UTC', r.reserved_at),
            pg_catalog.timezone('UTC', r.reserved_at)
              + pg_catalog.make_interval(mins => r.duration_minutes),
            '[)'
          ) && tsrange(
            pg_catalog.timezone('UTC', v_reserved_at),
            pg_catalog.timezone('UTC', v_reserved_at)
              + pg_catalog.make_interval(mins => 90),
            '[)'
          )
      )
    order by t.seats, t.label
    limit 1
    for update skip locked;

    if not found then
      return jsonb_build_object('ok', false, 'error', 'slotUnavailable');
    end if;

    insert into public.reservations (
      restaurant_id,
      table_id,
      customer_name,
      customer_phone,
      party_size,
      reserved_at,
      duration_minutes,
      status,
      notes,
      created_by
    )
    values (
      v_restaurant.id,
      v_table_id,
      btrim(p_customer_name),
      btrim(p_customer_phone),
      p_party,
      v_reserved_at,
      90,
      'confirmed'::public.reservation_status,
      case
        when nullif(btrim(coalesce(p_notes, '')), '') is null then 'Online booking'
        else 'Online booking: ' || btrim(p_notes)
      end,
      null
    )
    returning id into v_reservation_id;

  exception
    when exclusion_violation then
      return jsonb_build_object('ok', false, 'error', 'slotUnavailable');
  end;

  begin
    insert into public.booking_requests (id, restaurant_id, reservation_id)
    values (p_request_id, v_restaurant.id, v_reservation_id);

  exception
    when unique_violation then
      delete from public.reservations where id = v_reservation_id;

      select jsonb_build_object(
        'id', r.id,
        'reference', upper(substr(r.id::text, 1, 8)),
        'date', to_char(r.reserved_at at time zone v_restaurant.timezone, 'YYYY-MM-DD'),
        'time', to_char(r.reserved_at at time zone v_restaurant.timezone, 'HH24:MI'),
        'party', r.party_size,
        'tableLabel', t.label,
        'restaurantName', v_restaurant.name,
        'status', r.status
      )
      into v_existing
      from public.booking_requests br
      join public.reservations r on r.id = br.reservation_id
      left join public.dining_tables t on t.id = r.table_id
      where br.id = p_request_id
        and br.restaurant_id = v_restaurant.id;

      if v_existing is null then
        return jsonb_build_object('ok', false, 'error', 'invalidInput');
      end if;
      return jsonb_build_object('ok', true, 'replayed', true, 'booking', v_existing);
  end;

  v_booking := jsonb_build_object(
    'id', v_reservation_id,
    'reference', upper(substr(v_reservation_id::text, 1, 8)),
    'date', to_char(v_reserved_at at time zone v_restaurant.timezone, 'YYYY-MM-DD'),
    'time', to_char(v_reserved_at at time zone v_restaurant.timezone, 'HH24:MI'),
    'party', p_party,
    'tableLabel', v_table_label,
    'restaurantName', v_restaurant.name,
    'status', 'confirmed'
  );

  return jsonb_build_object('ok', true, 'replayed', false, 'booking', v_booking);
end
$fn$;

comment on function public.create_public_booking(uuid, text, date, time, integer, text, text, text) is
  'Service-role-only guest booking: validates published restaurant and slot, locks a sufficiently large available table, inserts a confirmed reservation, and replays by request id.';

revoke all on function public.create_public_booking(uuid, text, date, time, integer, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.create_public_booking(uuid, text, date, time, integer, text, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- Rollback (manual, in a maintenance window)
-- ---------------------------------------------------------------------------

-- revoke all on function public.create_public_booking(uuid, text, date, time, integer, text, text, text) from service_role;
-- drop function if exists public.create_public_booking(uuid, text, date, time, integer, text, text, text);
-- revoke all on function public.get_public_booking_availability(text, date, integer) from service_role;
-- drop function if exists public.get_public_booking_availability(text, date, integer);
-- drop table if exists public.booking_requests;
