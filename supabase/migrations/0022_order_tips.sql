-- Platoric â€” optional guest tips
--
-- Guest checkout lets diners choose no tip, a percentage, or a flat amount.
-- The server calculates the cents from its own menu prices and stores the
-- result on the order. `total_cents` remains the payable amount, so existing
-- payment, bill, and report queries need no changes. Re-runnable.

alter table public.orders add column if not exists tip_cents integer not null default 0;

do $do$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'orders_tip_cents_check'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_tip_cents_check
      check (tip_cents >= 0 and tip_cents <= 1000000);
  end if;
end
$do$;

comment on column public.orders.tip_cents is
  'Server-calculated optional tip in integer cents; total_cents includes it.';
