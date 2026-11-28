-- Platoric â€” inclusive closure date ranges
--
-- 0013 stored one row per closed date. Owners need a single canonical row for a
-- holiday or renovation stretch instead of one row per day. This migration
-- extends those rows with an inclusive [starts_on, ends_on] range, backfills
-- existing data, and redefines both service-role-only booking RPCs to check
-- the range. All statements are safe to re-run.
--
-- Prerequisites: 0008 (btree_gist in the `extensions` schema) and 0013.

-- ---------------------------------------------------------------------------
-- 1. Canonical range columns and backfill
-- ---------------------------------------------------------------------------

alter table public.restaurant_closures add column if not exists starts_on date;
alter table public.restaurant_closures add column if not exists ends_on date;

-- The legacy column only exists until the backfill below completes; the
-- information_schema guard keeps this migration re-runnable after the drop.
do $do$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'restaurant_closures'
      and column_name = 'closed_on'
  ) then
    execute $sql$
      update public.restaurant_closures
         set starts_on = closed_on,
             ends_on = closed_on
       where starts_on is null
          or ends_on is null
    $sql$;
  end if;
end
$do$;

alter table public.restaurant_closures alter column starts_on set not null;
alter table public.restaurant_closures alter column ends_on set not null;

do $do$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'restaurant_closures_start_end_check'
      and conrelid = 'public.restaurant_closures'::regclass
  ) then
    alter table public.restaurant_closures
      add constraint restaurant_closures_start_end_check
      check (starts_on <= ends_on);
  end if;
end
$do$;

alter table public.restaurant_closures
  drop constraint if exists restaurant_closures_restaurant_date_key;
drop index if exists public.restaurant_closures_restaurant_date_idx;

create index if not exists restaurant_closures_restaurant_range_idx
  on public.restaurant_closures (restaurant_id, starts_on desc, ends_on desc);

-- A tenant-leading GiST exclusion constraint prevents two stored ranges from
-- covering the same date under concurrent writes. btree_gist supplies `with =`
-- for uuid; 0008 already installs it, but the guard keeps this self-contained.
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
set search_path = public, extensions;

do $do$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'restaurant_closures_no_overlap'
      and conrelid = 'public.restaurant_closures'::regclass
  ) then
    alter table public.restaurant_closures
      add constraint restaurant_closures_no_overlap
      exclude using gist (
        restaurant_id with =,
        (daterange(starts_on, ends_on, '[]')) with &&
      );
  end if;
end
$do$;

-- Drop the legacy single-day column only after its values are preserved in
-- both range columns. A re-run skips this because the column is already gone.
do $do$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'restaurant_closures'
      and column_name = 'closed_on'
  ) then
    alter table public.restaurant_closures drop column closed_on;
  end if;
end
$do$;

comment on table public.restaurant_closures is
  'Inclusive closure date ranges that override weekly hours for bookings and public hours.';

-- ---------------------------------------------------------------------------
-- 2. Hours-aware RPCs: inclusive closure range checks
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
  day_closure as (
    select c.reason
    from public.restaurant_closures c
    join restaurant r on r.id = c.restaurant_id
    where p_date between c.starts_on and c.ends_on
    limit 1
  ),
  day_hours as (
    select h.open_time, h.close_time
    from public.restaurant_opening_hours h
    join restaurant r on r.id = h.restaurant_id
    where h.weekday = extract(dow from p_date)::smallint
      and h.is_closed = false
    order by h.open_time
  ),
  generated_slots as (
    select (time '00:00' + make_interval(mins => g.n * 30))::time as slot_time
    from generate_series(0, 47) as g(n)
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
      and not exists (select 1 from day_closure)
      and exists (
        select 1
        from day_hours h
        where h.open_time <= s.slot_time
          and (s.slot_time + make_interval(mins => 90)) <= h.close_time
      )
  ),
  payload as (
    select
      r.timezone,
      (
        exists (select 1 from day_closure)
        or not exists (select 1 from day_hours)
      ) as is_closed,
      (select nullif(btrim(c.reason), '') from day_closure c) as closed_reason,
      coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'open', to_char(h.open_time, 'HH24:MI'),
              'close', to_char(h.close_time, 'HH24:MI')
            )
            order by h.open_time
          )
          from day_hours h
        ),
        '[]'::jsonb
      ) as hours,
      coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'time', to_char(e.slot_time, 'HH24:MI'),
              'available', e.available
            )
            order by e.slot_time
          )
          from evaluated e
        ),
        '[]'::jsonb
      ) as slots
    from restaurant r
  )
  select jsonb_build_object(
    'ok', true,
    'date', p_date,
    'timezone', p.timezone,
    'isClosed', p.is_closed,
    'closedReason', p.closed_reason,
    'hours', p.hours,
    'slots', p.slots
  )
  from payload p;
$fn$;

comment on function public.get_public_booking_availability(text, date, integer) is
  'Service-role-only guest availability: published hours and closures, restaurant-local time, past times, live table status, and active reservations.';

revoke all on function public.get_public_booking_availability(text, date, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.get_public_booking_availability(text, date, integer)
  to service_role;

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

  if extract(hour from p_local_time) not between 0 and 23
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

  -- Any closure row blocks the date; the reason is only guest-facing copy.
  if exists (
    select 1
    from public.restaurant_closures c
    where c.restaurant_id = v_restaurant.id
      and p_local_date between c.starts_on and c.ends_on
  ) then
    return jsonb_build_object('ok', false, 'error', 'closedDate');
  end if;

  if not exists (
    select 1
    from public.restaurant_opening_hours h
    where h.restaurant_id = v_restaurant.id
      and h.weekday = extract(dow from p_local_date)::smallint
      and h.is_closed = false
      and h.open_time <= p_local_time
      and (p_local_time + make_interval(mins => 90)) <= h.close_time
  ) then
    return jsonb_build_object('ok', false, 'error', 'invalidSlot');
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
  'Service-role-only guest booking: enforces published hours and closures, locks a sufficiently large table, inserts a confirmed reservation, and replays by request id.';

revoke all on function public.create_public_booking(uuid, text, date, time, integer, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.create_public_booking(uuid, text, date, time, integer, text, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- Rollback (manual, in a maintenance window)
-- ---------------------------------------------------------------------------

-- Restoring the old single-day schema would require re-materialising one
-- closed_on row for every date in every range. That is data-destructive unless
-- the current ranges are archived first. Prefer restoring a database backup;
-- do not attempt a partial rollback without an archive and a maintenance
-- window. A full rollback also needs the 0013 function bodies restored.

reset search_path;