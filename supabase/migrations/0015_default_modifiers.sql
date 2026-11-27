-- Platoric — default-on, removable menu modifiers
--
-- Modifiers already cover paid add-ons through price_delta_cents. This adds
-- "included by default" ingredients such as bacon, cheese, or tomatoes:
--   is_default = true  -> the choice starts selected
--   remove_delta_cents -> the price change when the guest opts out (0 or less)
--
-- For a default-on modifier, selecting it adds nothing because it is included
-- in the item price. Removing it applies remove_delta_cents, normally a refund.
-- For a regular add-on, is_default stays false, price_delta_cents keeps its
-- current meaning, and remove_delta_cents is ignored.
--
-- Existing modifiers stay add-ons. Historical orders are untouched because the
-- applied delta is snapshotted into order_item_modifiers at order time.
--
-- Every statement is idempotent.

alter table public.menu_modifiers
  add column if not exists is_default boolean not null default false,
  add column if not exists remove_delta_cents integer not null default 0;

alter table public.menu_modifiers
  drop constraint if exists menu_modifiers_remove_delta_check;
alter table public.menu_modifiers
  add constraint menu_modifiers_remove_delta_check check (
    remove_delta_cents between -1000000 and 1000000
    and (not is_default or remove_delta_cents <= 0)
  );

comment on column public.menu_modifiers.is_default is
  'When true, this modifier starts selected and removing it applies remove_delta_cents.';
comment on column public.menu_modifiers.remove_delta_cents is
  'Price change in cents when a default-on modifier is removed (0 or negative).';

-- Rollback (manual, in a maintenance window):
--   alter table public.menu_modifiers drop constraint if exists menu_modifiers_remove_delta_check;
--   alter table public.menu_modifiers drop column if exists is_default;
--   alter table public.menu_modifiers drop column if exists remove_delta_cents;
