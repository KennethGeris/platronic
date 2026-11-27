-- Optional demo data.
-- Creates a published restaurant with a bilingual menu, three tables, and
-- inventory so you can try the public QR menu at /r/demo-bistro/t1 without
-- signing in. It has no owner membership: create your own account separately.

insert into public.restaurants (
  id, name, slug, currency, timezone, default_locale, address, phone, is_published
) values (
  '11111111-1111-4111-8111-111111111111',
  'Demo Bistro',
  'demo-bistro',
  'CAD',
  'America/Toronto',
  'en',
  '12 Rue Principale, Sainte-Anne, QC',
  '555-0100',
  true
)
on conflict (id) do nothing;

insert into public.menu_categories (id, restaurant_id, name_en, name_fr, sort_order) values
  ('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111111', 'Breakfast', 'Déjeuner', 1),
  ('22222222-2222-4222-8222-222222222202', '11111111-1111-4111-8111-111111111111', 'Mains', 'Plats principaux', 2),
  ('22222222-2222-4222-8222-222222222203', '11111111-1111-4111-8111-111111111111', 'Drinks', 'Boissons', 3)
on conflict (id) do nothing;

insert into public.menu_items (
  id, restaurant_id, category_id, name_en, name_fr, description_en, description_fr,
  price_cents, tax_rate_bps, is_active, is_available, sort_order
) values
  (
    '33333333-3333-4333-8333-333333333301',
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222201',
    'Canadian breakfast', 'Déjeuner canadien',
    'Eggs, bacon, home fries, and toast.', 'Œufs, bacon, pommes de terre et pain grillé.',
    1450, 500, true, true, 1
  ),
  (
    '33333333-3333-4333-8333-333333333302',
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222201',
    'Maple syrup pancakes', 'Crêpes au sirop d''érable',
    'Three pancakes with local maple syrup.', 'Trois crêpes au sirop d''érable local.',
    1200, 500, true, true, 2
  ),
  (
    '33333333-3333-4333-8333-333333333303',
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222202',
    'House poutine', 'Poutine maison',
    'Fries, cheese curds, and house gravy.', 'Frites, fromage en grains et sauce maison.',
    1350, 500, true, true, 1
  ),
  (
    '33333333-3333-4333-8333-333333333304',
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222202',
    'Village burger', 'Burger du village',
    'Beef patty, cheddar, lettuce, tomato, and fries.', 'Galette de bœuf, cheddar, laitue, tomate et frites.',
    1600, 500, true, true, 2
  ),
  (
    '33333333-3333-4333-8333-333333333305',
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222202',
    'Grilled salmon', 'Saumon grillé',
    'Atlantic salmon with seasonal vegetables.', 'Saumon de l''Atlantique avec légumes de saison.',
    2400, 500, true, true, 3
  ),
  (
    '33333333-3333-4333-8333-333333333306',
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222203',
    'Coffee', 'Café',
    'Freshly brewed, refills available.', 'Fraîchement infusé, recharge disponible.',
    275, 500, true, true, 1
  ),
  (
    '33333333-3333-4333-8333-333333333307',
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222203',
    'Tea', 'Thé',
    'Black, green, or herbal.', 'Noir, vert ou aux herbes.',
    250, 500, true, true, 2
  ),
  (
    '33333333-3333-4333-8333-333333333308',
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222203',
    'House lemonade', 'Limonade maison',
    'Fresh lemon, mint, and a touch of maple.', 'Citron frais, menthe et un soupçon d''érable.',
    400, 500, true, false, 3
  )
on conflict (id) do nothing;

insert into public.dining_tables (id, restaurant_id, label, seats, status, qr_token) values
  ('44444444-4444-4444-8444-444444444401', '11111111-1111-4111-8111-111111111111', 'T1', 2, 'available', 't1'),
  ('44444444-4444-4444-8444-444444444402', '11111111-1111-4111-8111-111111111111', 'T2', 4, 'available', 't2'),
  ('44444444-4444-4444-8444-444444444403', '11111111-1111-4111-8111-111111111111', 'T3', 6, 'available', 't3')
on conflict (id) do nothing;

insert into public.inventory_items (
  id, restaurant_id, name, unit, quantity, low_stock_threshold
) values
  ('55555555-5555-4555-8555-555555555501', '11111111-1111-4111-8111-111111111111', 'Coffee beans', 'kg', 5, 2),
  ('55555555-5555-4555-8555-555555555502', '11111111-1111-4111-8111-111111111111', 'Potatoes', 'kg', 20, 5),
  ('55555555-5555-4555-8555-555555555503', '11111111-1111-4111-8111-111111111111', 'Cheese curds', 'kg', 3, 4),
  ('55555555-5555-4555-8555-555555555504', '11111111-1111-4111-8111-111111111111', 'Burger buns', 'unit', 24, 12),
  ('55555555-5555-4555-8555-555555555505', '11111111-1111-4111-8111-111111111111', 'Salmon fillets', 'kg', 2, 3)
on conflict (id) do nothing;
