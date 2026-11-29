-- QR tokens are table secrets: knowing one is enough to place a QR ticket for
-- that table. Public menu, booking, and order routes read dining tables with
-- the service role, so no anonymous or non-member browser needs SELECT here.
--
-- Every statement is idempotent; this migration only changes privileges and
-- the read policy, never existing rows.

revoke select on public.dining_tables from anon;

drop policy if exists dining_tables_select on public.dining_tables;
create policy dining_tables_select on public.dining_tables
  for select to authenticated
  using (public.is_member(restaurant_id));
