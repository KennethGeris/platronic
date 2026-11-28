-- Platoric — fingerprint-based order replay verification
--
-- Order creation writes a SHA-256 fingerprint of the canonical client intent
-- only after every order item and modifier row exists. A retry with the same
-- order ID is treated as a success only when this fingerprint matches; NULL
-- (legacy orders or writes that stopped early) fails closed as a conflict.
--
-- The fingerprint intentionally excludes prices, taxes, and derived
-- default-on choices because those are resolved server-side and may change
-- between the original attempt and an offline replay.
--
-- Every statement is idempotent.

alter table public.orders
  add column if not exists idempotency_fingerprint text;

alter table public.orders
  drop constraint if exists orders_idempotency_fingerprint_check;
alter table public.orders
  add constraint orders_idempotency_fingerprint_check
  check (
    idempotency_fingerprint is null
    or idempotency_fingerprint ~ '^[0-9a-f]{64}$'
  );

comment on column public.orders.idempotency_fingerprint is
  'Server-written SHA-256 of canonical order intent; NULL means incomplete or legacy and must never be replayed as success.';
