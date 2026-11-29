# Manual verification checklist

Automated checks (`npm run lint`, `npm run typecheck`, `npm test -- --run`, `npm run build`) cover code correctness; run them before using this checklist. A production smoke check should return 200 for `/`, `/login`, `/r/demo-bistro/t1`, `/r/demo-bistro/book?table=t1`, and `/r/demo-bistro`, and 307 redirects to sign-in for `/floor` and `/floor-plan`. The items below need a real browser or the live Supabase project.

## Supabase SQL editor

Apply migrations in this order. Do not run them against a database that has not been backed up. 0001 and 0002 were applied earlier; read-only probes show the 0004, 0005, 0007, 0008, 0009, and 0010 objects are present in the current project. Confirm the 0003 constraints and 0006 publication below; no pass in this repo applied migrations.

1. `supabase/migrations/0001_init.sql` — already applied.
2. `supabase/migrations/0002_service_role_grants.sql` — already applied.
3. `supabase/migrations/0003_composite_fks.sql` — tenant-boundary foreign keys.
4. `supabase/migrations/0004_per_tenant_order_numbers.sql` — per-restaurant counters.
5. `supabase/migrations/0005_staff_invitations.sql` — invite table and owner-only policies.
6. `supabase/migrations/0006_realtime_publication.sql` — realtime tables.
7. `supabase/migrations/0007_order_item_modifiers.sql` — persisted modifier selections.
8. `supabase/migrations/0008_db_invariants_and_rpcs.sql` — `accept_staff_invitation`, `adjust_customer_loyalty`, `update_order_status`, and `record_cash_payment` RPCs; loyalty/payment write guards and audit logging; an immutable UTC reservation overlap exclusion constraint that fails loudly on legacy conflicts; replica identity FULL; guarded 0003 FK validation; membership unique-index guard; orphan sequence cleanup. Required before invite acceptance, loyalty adjustments, order-status changes, or counter payment recording will work.
9. `supabase/migrations/0009_order_contact_and_payment_settings.sql` — guest contact columns on orders and per-restaurant payment method / POS mode settings. Required before QR contact fields and owner payment controls persist.
10. `supabase/migrations/0010_public_table_bookings.sql` — `get_public_booking_availability` and `create_public_booking` service-role RPCs plus the `booking_requests` idempotency ledger. Required before the Book tab can read live availability or confirm a reservation. A read-only service-key probe confirmed both RPCs exist in the live project.
11. `supabase/migrations/0011_floor_plan_and_sessions.sql` — floor plan/section/session/split tables, layout columns, status-reconciliation triggers, tenant-bound composite FKs, RLS, grants, and the session/split/payment RPCs. Required before `/floor-plan` and `/floor` can save or settle anything.
12. `supabase/migrations/0012_floor_realtime.sql` — publishes `table_sessions` and `bill_splits` with FULL replica identity; guarded by the 0006 publication check. Required for live status and split updates.
13. `supabase/migrations/0013_opening_hours_and_closures.sql` — weekly hours, dated closures, staff RLS/grants, and hours-aware versions of both 0010 booking RPCs. Required before `/settings` hours save or guest bookings respect open dates. Backfill keeps the old 10:00–22:00 window. Apply `0021_closure_date_ranges.sql` afterwards and confirm a multi-day range blocks its start, middle, and end while the next day stays bookable, and that a second overlapping range for the same restaurant is rejected.
14. `supabase/migrations/0014_default_tax_rate_with_item_override.sql` — adds `restaurants.default_tax_rate_bps`, makes `menu_items.tax_rate_bps` nullable, and backfills each restaurant default from its most common item rate (5% fallback). Required before `/settings` default tax saves or blank item overrides inherit correctly.
15. `supabase/migrations/0015_default_modifiers.sql` — adds `menu_modifiers.is_default` and `remove_delta_cents`. Required before default-on ingredients can start selected and apply a negative delta when removed.
16. `supabase/migrations/0016_secure_internal_rpcs.sql` — revokes public access to `reconcile_dining_table_status` and `table_session_balance_cents`; grants execution only to `service_role`. Required before trusting internal session RPCs.
17. `supabase/migrations/0017_tax_backfill_marker.sql` — seeds the tax backfill marker on existing databases.
18. `supabase/migrations/0018_order_idempotency_fingerprints.sql` — adds `orders.idempotency_fingerprint` for server-side replay protection. Required before order writes will work.
19. `supabase/migrations/0019_dine_in_requires_occupied_table.sql` — database trigger requiring an occupied table for dine-in/QR orders and forbidding a table on takeout orders.
20. `supabase/migrations/0020_link_order_payments_to_sessions.sql` — backfills order-level counter payments with their table session, keeps future payments linked, and publishes payment/reservation changes for the live floor.
21. `supabase/migrations/0021_closure_date_ranges.sql` — canonical inclusive `starts_on`/`ends_on` ranges, backfill, range-aware booking RPCs, and a tenant-scoped GiST exclusion constraint. Check a multi-day range blocks its start, middle, and end while the next day stays bookable, and that an overlapping range is rejected.
22. `supabase/migrations/0022_order_tips.sql` — adds server-calculated `orders.tip_cents` with a 0–$100 check. Required before guest tips persist.
23. `supabase/migrations/0023_exclude_cancelled_orders_from_bills.sql` — excludes cancelled orders from `table_session_balance_cents` and refuses cancellation after a completed tender. Required before voided tickets can be ignored at close.

Then run `supabase/tests/two_tenant_rls.sql` and confirm each assertion passes. It ends in `ROLLBACK`, so it does not leave test data behind. Confirm all four 0008 RPCs, both 0010 RPCs (updated by 0013 and 0021), the six 0011 RPCs (with the balance helper updated by 0016 and 0023), the two 0013 schedule tables, and `orders.tip_cents` exist, and that no migration raised unexpected errors before testing those flows.

## Browser smoke test

Use a clean browser profile so no stale cookies or IndexedDB data remain.

1. Visit `/` and confirm the landing page renders in EN and FR.
2. Sign up, confirm the emailed link, follow the auth callback, and sign in; the restaurant is created on that first confirmed sign-in and you land on `/dashboard` (`/onboarding` is the fallback). If confirmation is disabled, signup signs in inline.
3. Create or select a restaurant and confirm the active restaurant appears in the header.
4. In `/menu`, create a category and item; add a modifier; switch locale and confirm bilingual names.
5. In `/inventory`, create an item below its low-stock threshold and confirm the badge.
6. In `/settings`, update the name/slug/timezone/default locale and publish the restaurant.
7. In `/tables`, create a table, regenerate its QR token, and print the QR sheet.
8. Open the printed QR URL in a private window and place a guest order with a modifier; confirm it appears in `/orders`.
9. In `/orders`, move the order through `placed → preparing → ready → served → paid` using the correct roles.
10. In `/kitchen`, confirm another tab updates in realtime when status changes.
11. In `/reservations`, create, confirm, and seat a reservation; assign a table with enough seats.
12. In `/reports`, confirm paid totals, tax, payment methods, and top items match the test order.
13. In `/customers`, create a customer and award loyalty points; confirm the transaction appears.
14. In `/staff`, invite a manager, copy the link, open it in a private window, and choose **Create account**. Confirm no restaurant fields are shown, the invited email is prefilled, password creation signs the user in and returns directly to the invitation with the accept button enabled, and accepting lands in the invited restaurant. Repeat with **I already have an account** for an existing user. Confirm the role appears and that the last owner cannot be demoted.
15. Switch restaurants and confirm no data from the other tenant is visible.
16. Sign out and confirm IndexedDB outbox/menu snapshots are purged.
17. Replay a QR order id whose modifier rows are missing and confirm it is refused instead of returning an empty ticket.
18. Submit the same cash payment id twice and confirm only one payment is recorded; confirm generic status buttons cannot mark an order paid.
19. Open a disabled module route and its API route and confirm both return 404; try an overlapping reservation on the same active table and confirm it is rejected.
20. Visit `/r/demo-bistro/t1`, leave one contact field blank, and confirm the QR form blocks submission; submit a complete order and confirm the name/email/phone appear on the staff order card and the kitchen ticket.
21. Sign in as a server and cashier: confirm they see no revenue, reports, low-stock card, inventory, staff, settings link, or payment-integration controls, and that opening those URLs directly returns 404. Confirm the restaurant switcher shows each restaurant once with no duplicate-key warning. Sign in as kitchen: confirm only the kitchen screen is reachable and sign-in lands there.
22. As an owner, open `/settings`, toggle Interac off and on, confirm the card option is disabled when Stripe is absent, and confirm export mode is disabled when `POS_ADAPTER`/`POS_EXPORT_URL` are absent.
23. As a manager, confirm `/settings` payment controls are read-only and a direct POST to the action is refused; confirm no Stripe key or export URL is visible anywhere in the page source.
24. Confirm the sidebar footer no longer shows `Offline-ready · EN / FR · CAD` and there is no language toggle in the authenticated header. Open `/profile`, switch to French, confirm the whole app (including the public QR menu) changes language, sign out and back in, and confirm the choice persists via `profiles.locale`.
25. Open the QR menu and confirm the Order tab is active with a Book tab beside it. Follow Book, confirm the table token is preserved so Order works again, and confirm all 14 day chips wrap inside the card rather than scrolling off-screen. Choose a party/day/time, submit contact details, and confirm a reference card appears and the reservation is visible in `/reservations`.
26. In `/tables`, mark the booked table `occupied` or `reserved`, then reload the guest Book tab. Confirm the table's slots become unavailable within the 20-second refresh window and return to `available` when staff restore the status. Try a full slot and confirm the guest is asked to pick another time instead of creating a duplicate booking.
27. Replay the same booking request id twice and confirm only one reservation exists. Confirm a foreign `Origin` POST is rejected and that an unknown client IP is rejected in production.
28. On a desktop viewport, confirm the QR order menu fills the wider page and the basket/contact form stays in a sticky right panel while scrolling. On a phone viewport, confirm the same form returns to the bottom sticky checkout and all fields remain reachable.
29. Sign in as owner/manager and open `/floor-plan`: add a section and table, drag a table, confirm it snaps to the grid and stays inside the canvas, change an existing table's seat count and confirm its chairs update, save, and reload to confirm persistence. Archive a table, confirm it disappears from the public QR/booking choice, then re-enable it in the editor and confirm it returns.
30. Sign in as server, cashier, and kitchen: confirm only owner/manager can open `/floor-plan` (others get 404), only front-of-house roles can open `/floor`, servers see status but no bill totals, cashiers can take payment, and kitchen gets 404 for both routes.
31. In `/floor`, seat a party of four, confirm the table becomes occupied on another signed-in tablet within a few seconds, and confirm the guest Book tab stops offering that table. Close the session and confirm availability returns.
32. Create two open sessions and use transfer and merge; confirm the source table is released, the target keeps one open session with both orders, and a second transfer of a closed session is refused. Replay the same session id twice and confirm no duplicate visit is created.
33. In the bill panel, save an even split, a by-item split, and a by-guest split. Confirm the split amounts add up to the balance, the remainder lands on the last split, and a partial payment followed by a split edit preserves the paid split and writes an audit row.
34. Take a cash and an Interac counter payment against a session/split; confirm overpayment is rejected, the split becomes paid, and the remaining balance matches the order total less completed payments. Confirm no card fields or card data are stored in the QR flow.
35. Confirm the Realtime badge reaches Live, then stop the Supabase channel (or block WebSockets) and confirm the 30-second polling fallback still refreshes statuses only while the tab is visible. Confirm a second restaurant's channel events never change this tenant's floor.
36. Seat a reservation from `/floor` and confirm its table becomes occupied, the reservation links to the session, and `/reservations` shows it as seated; confirm closing the session does not delete the reservation history.
37. In `/settings`, change weekly hours and add a multi-day closed range with and without a reason. Confirm the guest pages show only today's hours in EN/FR, the address opens Google Maps, every date in the range is marked closed in the Book picker while the day after remains open, and no slot is offered outside hours or on closed dates. Try a direct booking POST for the range's start, middle, and end dates and confirm each is refused; adding an overlapping range must show the duplicate-range error.
38. In `/settings`, set the default tax to 8.25%, leave a menu item's tax override blank, and place a staff and a QR order. Confirm both lines show 8.25% tax in `/orders` and `/reports`. Then set an explicit 0% override on one item and confirm that item is tax-free while the others still use the restaurant default. Confirm past orders keep their original tax.
39. In `/menu`, add a default-on modifier such as bacon with a -$1.00 removal price, and a paid add-on such as extra cheese with +$1.50. In the staff and QR order forms, confirm the default-on choice starts checked and contributes $0, unchecking it reduces the line by $1 and shows the removal on the ticket, and the paid add-on increases the line by $1.50 when checked. Confirm the stored order snapshots keep those deltas after the modifier is later edited.

## Offline / PWA production test

1. Run `npm run build && npm start` (not `npm run dev`).
2. Load the app once online so the service worker installs.
3. Go offline in DevTools, reload `/offline`, and confirm the fallback page appears.
4. While offline, create a staff order. Confirm it appears as queued in the global queue status.
5. Go back online and confirm the queued order drains exactly once. Replay the same order ID and confirm it is not duplicated.
6. Confirm authenticated pages were not served from the service worker cache.
7. Sign out while offline items are queued, then sign back in; confirm the queue is empty.
8. With `/floor` already open, go offline and force a refresh. Confirm the last cached floor layout is shown with a stale-status warning instead of a blank page.
9. While offline, seat and then close a table session. Confirm both writes appear in the global queue and drain exactly once when back online; confirm payments are never queued or settled offline.
10. Confirm signing out also clears cached floor snapshots from IndexedDB, alongside orders and menu snapshots.

## Deployment readiness

- Set `NEXT_PUBLIC_APP_URL` to the public production origin before deployment: it is required for QR URLs, and request-derived origins are rejected in production. QR sheets should use that origin.
- Set `NEXT_PUBLIC_PORTAL_URL` to the staff subdomain when separating the promotion site from the app. Verify `/login`, `/signup`, and back-office paths redirect away from the public domain, and that staff links use the portal origin.
- Confirm the edge overwrites client-supplied `X-Real-IP` / `X-Forwarded-For` values; public QR writes fail closed without a trusted IP.
- Confirm the 0003 composite FKs, 0006 realtime publication, 0010 booking RPCs as replaced by 0013, 0011/0012 floor-session objects, 0013 hours/closure tables, and `supabase/tests/two_tenant_rls.sql` before pilot traffic; the other 0004–0010 objects were applied manually outside this repo.
- Set both `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` before multi-instance traffic.
- Set Stripe/POS env keys only in the deployment environment; never commit them.
- Upgrade Node to 22+ before deployment and re-run `npm audit`.
