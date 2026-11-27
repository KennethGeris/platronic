-- Platoric — opening hours, closed days, and booking availability
--
-- Owners configure one half-hour-aligned service window per weekday and add
-- date-specific closures for holidays or private events. The public
-- booking RPCs read these tables so guests can only reserve inside published
-- hours, and the order/booking pages can show today's hours and a map link.
--
-- Weekday numbers follow PostgreSQL `extract(dow date)`: 0 = Sunday.
-- Every statement is idempotent and no existing row is rewritten: existing
-- restaurants get a default 10:00–22:00 window only where no row exists yet.
--
-- Prerequisites: 0001–0012 (restaurant, dining table, reservation, and public
-- booking functions from 0010).

-- ---------------------------------------------------------------------------
-- 1. Staff-managed schedule tables
-- ---------------------------------------------------------------------------

create table if not exists public.restaurant_opening_hours (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  open_time time not null,
  close_time time not null,
  is_closed boolean not null default false,
  primary key (restaurant_id, weekday),
  constraint restaurant_opening_hours_range_check
    check (close_time > open_time),
  constraint restaurant_opening_hours_alignment_check
    check (
      extract(hour from open_time) between 0 and 23
      and extract(minute from open_time) in (0, 30)
      and extract(second from open_time) = 0
      and extract(hour from close_time) between 0 and 23
      and extract(minute from close_time) in (0, 30)
      and extract(second from close_time) = 0
    )
);

create table if not exists public.restaurant_closures (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  closed_on date not null,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint restaurant_closures_restaurant_date_key unique (restaurant_id, closed_on),
  constraint restaurant_closures_reason_check
    check (reason is null or char_length(btrim(reason)) between 1 and 80)
);

create index if not exists restaurant_closures_restaurant_date_idx
  on public.restaurant_closures (restaurant_id, closed_on desc);

comment on table public.restaurant_opening_hours is
  'Weekly service windows used by guest ordering and booking pages.';
comment on table public.restaurant_closures is
  'Date-specific closures that override weekly hours for bookings and public hours.';
comment on column public.restaurant_opening_hours.weekday is
  'PostgreSQL DOW number: 0 is Sunday and 6 is Saturday.';

-- Existing restaurants keep working with the previous 10:00–22:00 window.
insert into public.restaurant_opening_hours (
  restaurant_id, weekday, open_time, close_time
)
select r.id, d.weekday, time '10:00', time '22:00'
from public.restaurants r
cross join generate_series(0, 6) as d(weekday)
on conflict (restaurant_id, weekday) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Public availability: hours, closures, then live tables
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
    where c.closed_on = p_date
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

-- ---------------------------------------------------------------------------
-- 3. Atomic public booking: re-check hours and closures before inserting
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
      and c.closed_on = p_local_date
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
-- 4. RLS and grants: all staff may read, owner/manager may edit
-- ---------------------------------------------------------------------------

alter table public.restaurant_opening_hours enable row level security;
alter table public.restaurant_closures enable row level security;

revoke all on public.restaurant_opening_hours from anon;
revoke all on public.restaurant_closures from anon;
grant select, insert, update, delete on public.restaurant_opening_hours to authenticated;
grant select, insert, update, delete on public.restaurant_closures to authenticated;

drop policy if exists restaurant_opening_hours_select_member on public.restaurant_opening_hours;
create policy restaurant_opening_hours_select_member on public.restaurant_opening_hours
  for select to authenticated using (public.is_member(restaurant_id));

drop policy if exists restaurant_opening_hours_insert_admin on public.restaurant_opening_hours;
create policy restaurant_opening_hours_insert_admin on public.restaurant_opening_hours
  for insert to authenticated with check (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

drop policy if exists restaurant_opening_hours_update_admin on public.restaurant_opening_hours;
create policy restaurant_opening_hours_update_admin on public.restaurant_opening_hours
  for update to authenticated
  using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists restaurant_opening_hours_delete_admin on public.restaurant_opening_hours;
create policy restaurant_opening_hours_delete_admin on public.restaurant_opening_hours
  for delete to authenticated using (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

drop policy if exists restaurant_closures_select_member on public.restaurant_closures;
create policy restaurant_closures_select_member on public.restaurant_closures
  for select to authenticated using (public.is_member(restaurant_id));

drop policy if exists restaurant_closures_insert_admin on public.restaurant_closures;
create policy restaurant_closures_insert_admin on public.restaurant_closures
  for insert to authenticated with check (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

drop policy if exists restaurant_closures_update_admin on public.restaurant_closures;
create policy restaurant_closures_update_admin on public.restaurant_closures
  for update to authenticated
  using (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[]));

drop policy if exists restaurant_closures_delete_admin on public.restaurant_closures;
create policy restaurant_closures_delete_admin on public.restaurant_closures
  for delete to authenticated using (
    public.has_role(restaurant_id, array['owner', 'manager']::public.member_role[])
  );

-- ---------------------------------------------------------------------------
-- Rollback (manual, in a maintenance window)
-- ---------------------------------------------------------------------------

-- drop policy if exists restaurant_opening_hours_delete_admin on public.restaurant_opening_hours;
-- drop policy if exists restaurant_opening_hours_update_admin on public.restaurant_opening_hours;
-- drop policy if exists restaurant_opening_hours_insert_admin on public.restaurant_opening_hours;
-- drop policy if exists restaurant_opening_hours_select_member on public.restaurant_opening_hours;
-- drop policy if exists restaurant_closures_delete_admin on public.restaurant_closures;
-- drop policy if exists restaurant_closures_update_admin on public.restaurant_closures;
-- drop policy if exists restaurant_closures_insert_admin on public.restaurant_closures;
-- drop policy if exists restaurant_closures_select_member on public.restaurant_closures;
-- drop table if exists public.restaurant_closures;
-- drop table if exists public.restaurant_opening_hours;
-- re-apply 0010's function definitions if 0013 is rolled back.
