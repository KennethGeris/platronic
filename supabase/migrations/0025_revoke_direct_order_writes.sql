-- Order creation and pricing are trusted server flows: the public order route
-- and counter actions use service_role after re-reading tenant-scoped menu
-- prices and modifiers. Staff clients only read orders and change status via
-- role-gated RPCs.
--
-- Leaving INSERT on orders (or direct writes to their line items) available to
-- authenticated clients lets any member forge a paid ticket, arbitrary totals,
-- or modifier snapshots without a completed payment or audit entry.
--
-- Idempotent privilege-only change; service_role grants are untouched.

revoke insert, update, delete on public.orders from anon, authenticated;
revoke insert, update, delete on public.order_items from anon, authenticated;
revoke insert, update, delete on public.order_item_modifiers from anon, authenticated;
