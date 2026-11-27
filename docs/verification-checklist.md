# Manual verification checklist

Automated checks (`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`) cover code correctness. The items below need a real browser or the live Supabase project.

## Supabase SQL editor

Apply migrations in this order. Do not run them against a database that has not been backed up.

1. `supabase/migrations/0001_init.sql` — already applied.
2. `supabase/migrations/0002_service_role_grants.sql` — already applied.
3. `supabase/migrations/0003_composite_fks.sql` — tenant-boundary foreign keys.
4. `supabase/migrations/0004_per_tenant_order_numbers.sql` — per-restaurant counters.
5. `supabase/migrations/0005_staff_invitations.sql` — invite table and owner-only policies.
6. `supabase/migrations/0006_realtime_publication.sql` — realtime tables.
7. `supabase/migrations/0007_order_item_modifiers.sql` — persisted modifier selections.

Then run `supabase/tests/two_tenant_rls.sql` and confirm each assertion passes. It ends in `ROLLBACK`, so it does not leave test data behind.

## Browser smoke test

Use a clean browser profile so no stale cookies or IndexedDB data remain.

1. Visit `/` and confirm the landing page renders in EN and FR.
2. Sign up, confirm the auth callback, and land on `/onboarding`.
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
14. In `/staff`, invite a manager, copy the link, sign in with that email, and accept. Confirm the role appears and that the last owner cannot be demoted.
15. Switch restaurants and confirm no data from the other tenant is visible.
16. Sign out and confirm IndexedDB outbox/menu snapshots are purged.

## Offline / PWA production test

1. Run `npm run build && npm start` (not `npm run dev`).
2. Load the app once online so the service worker installs.
3. Go offline in DevTools, reload `/offline`, and confirm the fallback page appears.
4. While offline, create a staff order. Confirm it appears as queued in the global queue status.
5. Go back online and confirm the queued order drains exactly once. Replay the same order ID and confirm it is not duplicated.
6. Confirm authenticated pages were not served from the service worker cache.
7. Sign out while offline items are queued, then sign back in; confirm the queue is empty.

## Deployment readiness

- Set `NEXT_PUBLIC_APP_URL` to the production origin before printing QR sheets.
- Set both `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` before multi-instance traffic.
- Set Stripe/POS env keys only in the deployment environment; never commit them.
- Upgrade Node to 22+ before deployment and re-run `npm audit`.
