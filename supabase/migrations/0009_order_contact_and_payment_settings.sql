-- Platoric — guest contact details and per-restaurant payment preferences
--
-- The QR menu is an online ordering surface: every guest order carries the
-- contact information the restaurant needs to follow up. Owners also control
-- which counter methods and POS mode are active for their restaurant. Secrets
-- (Stripe keys, the POS export URL) stay in server environment variables; only
-- configured/unconfigured status is shown in the UI.
--
-- Every statement is idempotent and no existing data is rewritten.

alter table public.orders
  add column if not exists customer_name text,
  add column if not exists customer_email text,
  add column if not exists customer_phone text;

alter table public.orders
  drop constraint if exists orders_customer_contact_check;
alter table public.orders
  add constraint orders_customer_contact_check check (
    (customer_name is null or char_length(btrim(customer_name)) between 1 and 120)
    and (
      customer_email is null
      or (char_length(btrim(customer_email)) between 3 and 254
          and customer_email like '%@%')
    )
    and (customer_phone is null or char_length(btrim(customer_phone)) between 3 and 40)
  );

alter table public.restaurants
  add column if not exists payment_methods_enabled text[] not null default array['cash', 'interac']::text[],
  add column if not exists pos_mode text not null default 'demo';

alter table public.restaurants
  drop constraint if exists restaurants_payment_methods_check;
alter table public.restaurants
  add constraint restaurants_payment_methods_check check (
    cardinality(payment_methods_enabled) between 1 and 3
    and payment_methods_enabled <@ array['cash', 'card', 'interac']::text[]
    -- Card is not in the guest cart or counter tender form in this MVP.
    and payment_methods_enabled && array['cash', 'interac']::text[]
  );

alter table public.restaurants
  drop constraint if exists restaurants_pos_mode_check;
alter table public.restaurants
  add constraint restaurants_pos_mode_check check (pos_mode in ('demo', 'export'));

comment on column public.orders.customer_name is
  'Name supplied by the guest on the public QR order form.';
comment on column public.orders.customer_email is
  'Email supplied by the guest on the public QR order form.';
comment on column public.orders.customer_phone is
  'Phone supplied by the guest on the public QR order form.';
comment on column public.restaurants.payment_methods_enabled is
  'Owner-managed counter/gateway methods. Stripe (card) requires STRIPE_SECRET_KEY on the server.';
comment on column public.restaurants.pos_mode is
  'Per-restaurant POS pilot mode. Export is only effective when POS_ADAPTER=export and POS_EXPORT_URL is set.';

-- Rollback (manual, in a maintenance window):
--   alter table public.orders drop constraint if exists orders_customer_contact_check;
--   alter table public.orders drop column if exists customer_name;
--   alter table public.orders drop column if exists customer_email;
--   alter table public.orders drop column if exists customer_phone;
--   alter table public.restaurants drop constraint if exists restaurants_payment_methods_check;
--   alter table public.restaurants drop constraint if exists restaurants_pos_mode_check;
--   alter table public.restaurants drop column if exists payment_methods_enabled;
--   alter table public.restaurants drop column if exists pos_mode;
