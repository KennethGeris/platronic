-- Platoric — manual two-tenant RLS verification
--
-- Run this whole file in the Supabase SQL editor as `postgres` (the SQL editor
-- default). It creates two temporary restaurants, users, memberships, orders,
-- order items and payments, then switches to the `authenticated` role with a
-- different `request.jwt.claim.sub` for each tenant and asserts visibility.
--
-- Everything runs in one transaction and ends with ROLLBACK, so no test data
-- survives. If an assertion raises, run `rollback;` manually in the editor.
-- No passwords, API keys or other secrets are used.

begin;

create temp table rls_two_tenant_ids (
  user_a uuid,
  user_b uuid,
  restaurant_a uuid,
  restaurant_b uuid,
  order_a uuid,
  order_b uuid
);

insert into rls_two_tenant_ids
values (
  gen_random_uuid(), gen_random_uuid(),
  gen_random_uuid(), gen_random_uuid(),
  gen_random_uuid(), gen_random_uuid()
);

-- auth.users rows have no credentials; they exist only so auth.uid() resolves.
insert into auth.users (
  id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  user_a,
  'authenticated',
  'authenticated',
  'rls-check-a@example.invalid',
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{}'::jsonb,
  now(),
  now()
from rls_two_tenant_ids;

insert into auth.users (
  id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  user_b,
  'authenticated',
  'authenticated',
  'rls-check-b@example.invalid',
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{}'::jsonb,
  now(),
  now()
from rls_two_tenant_ids;

-- Unpublished so restaurants_select_published cannot make both tenants visible.
insert into public.restaurants (id, name, slug, is_published)
select restaurant_a, 'RLS Check A', 'rls-check-a-' || left(restaurant_a::text, 8), false
from rls_two_tenant_ids
union all
select restaurant_b, 'RLS Check B', 'rls-check-b-' || left(restaurant_b::text, 8), false
from rls_two_tenant_ids;

insert into public.memberships (restaurant_id, user_id, role)
select restaurant_a, user_a, 'owner' from rls_two_tenant_ids
union all
select restaurant_b, user_b, 'owner' from rls_two_tenant_ids;

insert into public.orders (id, restaurant_id, status, order_type, total_cents)
select order_a, restaurant_a, 'placed', 'qr', 1000 from rls_two_tenant_ids
union all
select order_b, restaurant_b, 'placed', 'qr', 2000 from rls_two_tenant_ids;

insert into public.order_items (order_id, name_en, name_fr, quantity, line_total_cents)
select order_a, 'A item', 'Article A', 1, 1000 from rls_two_tenant_ids
union all
select order_b, 'B item', 'Article B', 2, 2000 from rls_two_tenant_ids;

insert into public.payments (restaurant_id, order_id, amount_cents)
select restaurant_a, order_a, 1000 from rls_two_tenant_ids
union all
select restaurant_b, order_b, 2000 from rls_two_tenant_ids;

grant select on rls_two_tenant_ids to authenticated;

-- PostgREST runs requests as `authenticated` and sets the JWT subject claim.
set local request.jwt.claim.role = 'authenticated';
set local role authenticated;

do $do$
declare
  ids rls_two_tenant_ids%rowtype;
begin
  select * into ids from rls_two_tenant_ids;
  perform set_config('request.jwt.claim.sub', ids.user_a::text, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', ids.user_a, 'role', 'authenticated')::text,
    true
  );

  if (select count(*) from public.restaurants where id = ids.restaurant_a) <> 1
    or (select count(*) from public.restaurants where id = ids.restaurant_b) <> 0 then
    raise exception 'FAIL tenant A: restaurant visibility is not isolated';
  end if;

  if (select count(*) from public.orders where id = ids.order_a) <> 1
    or (select count(*) from public.orders where id = ids.order_b) <> 0 then
    raise exception 'FAIL tenant A: order visibility is not isolated';
  end if;

  if (select count(*) from public.order_items where order_id = ids.order_a) <> 1
    or (select count(*) from public.order_items where order_id = ids.order_b) <> 0 then
    raise exception 'FAIL tenant A: order item visibility is not isolated';
  end if;

  if (select count(*) from public.payments where order_id = ids.order_a) <> 1
    or (select count(*) from public.payments where order_id = ids.order_b) <> 0 then
    raise exception 'FAIL tenant A: payment visibility is not isolated';
  end if;
end
$do$;

do $do$
declare
  ids rls_two_tenant_ids%rowtype;
begin
  select * into ids from rls_two_tenant_ids;
  perform set_config('request.jwt.claim.sub', ids.user_b::text, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', ids.user_b, 'role', 'authenticated')::text,
    true
  );

  if (select count(*) from public.restaurants where id = ids.restaurant_b) <> 1
    or (select count(*) from public.restaurants where id = ids.restaurant_a) <> 0 then
    raise exception 'FAIL tenant B: restaurant visibility is not isolated';
  end if;

  if (select count(*) from public.orders where id = ids.order_b) <> 1
    or (select count(*) from public.orders where id = ids.order_a) <> 0 then
    raise exception 'FAIL tenant B: order visibility is not isolated';
  end if;

  if (select count(*) from public.order_items where order_id = ids.order_b) <> 1
    or (select count(*) from public.order_items where order_id = ids.order_a) <> 0 then
    raise exception 'FAIL tenant B: order item visibility is not isolated';
  end if;

  if (select count(*) from public.payments where order_id = ids.order_b) <> 1
    or (select count(*) from public.payments where order_id = ids.order_a) <> 0 then
    raise exception 'FAIL tenant B: payment visibility is not isolated';
  end if;
end
$do$;

-- Both assertions passed: remove every temporary row and the temp table.
rollback;
