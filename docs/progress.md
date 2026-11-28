# Progress

Last updated: 2026-11-27

Visual ecosystem map: [`docs/ecosystem.md`](./ecosystem.md) — Mermaid diagrams for the system, tenant flow, data model, roadmap, and product surface. Product scope and pricing: [`docs/product-strategy.md`](./product-strategy.md).

Legend: `[x]` done · `[~]` in progress · `[ ]` not started

## Current phase

**Phase 6 — Floor plan and table service**

Goal: turn the static table list into a live floor with seat-count layout, table sessions, running bills, and checkout splits. **Phase 6 is complete and committed** in `e72ec66` and `3e244d1`; lint, typecheck, 32 files / 246 tests, and build passed on `3e244d1`. Only the manual Supabase, browser/PWA, and production checks below remain.

- [x] `supabase/migrations/0011_floor_plan_and_sessions.sql` adds one floor plan per restaurant, sections, table layout columns, table sessions, session links, bill splits/items, tenant-bound FKs, triggers, status reconciliation, role-gated RPCs, RLS, grants, and audit entries
- [x] `supabase/migrations/0012_floor_realtime.sql` publishes `table_sessions` and `bill_splits` with FULL replica identity using the 0006 publication guard
- [x] Trusted RPCs open/close/transfer/merge sessions with row locks and client-UUID idempotency; split recalculation preserves paid history; split-aware counter payments reject overpayment
- [x] `dining_tables.status` stays authoritative for the 0010 public availability query: open sessions and active reservations remove tables from guest booking
- [x] Role helpers, module registry, and navigation add `floorPlan` (owner/manager) and `floor` (owner/manager/server/cashier); kitchen remains kitchen-only
- [x] EN/FR catalogs add complete `floorPlanAdmin`, `floorView`, `tableSessions`, and `billAdmin` namespaces with parity tests
- [x] `/floor-plan` editor: drag/snap layout, sections, seat-count chairs, editable seat counts on existing tables, add/archive tables, zoom, read-only mode, and QR print link
- [x] `/floor` live view: tenant-filtered Realtime, polling fallback, status legend, long-stay indicator, seat/reserve/transfer/merge/close/link-order actions, and bill panel
- [x] Bill panel: even/by-item/by-guest split preview and persistence, plus cash/Interac counter payment with no online card data
- [x] Dexie v2 adds `floorSnapshots` and queues open/close session writes with operation-aware idempotency; payments are never settled offline
- [x] New pure tests cover bill math, floor geometry, session schemas, roles, modules, messages, and outbox dedupe/sorting
- [x] 0010 is present in the live project (read-only service-key probe); the SQL editor still needs 0011/0012 plus the 0003/0006 confirmations and two-tenant RLS script
- [ ] Apply 0011/0012, confirm 0003 composite FKs and 0006 realtime publication, then run `supabase/tests/two_tenant_rls.sql` in the Supabase SQL editor
- [ ] Complete browser and production/PWA checks, including floor/session/bill flows, in `docs/verification-checklist.md`

### Phase 5 — Hardening and pilot (review pass, committed)

- [x] Public QR writes require a confirmed same-origin `Origin` and a proxy-trusted IP; reads reject foreign origins and inactive tables
- [x] Replays check the active table/live token before disclosing an order and verify item/modifier row counts; QR menu reads use the service role
- [x] Cash payments use UUID idempotency and tender accumulation with a conditional `served → paid`; signup no longer auto-confirms and restaurant creation waits for a confirmed sign-in
- [x] Invite acceptance and loyalty adjustments use Postgres RPCs; report windows use restaurant timezone; reservations reject inactive tables and overlaps
- [x] KDS realtime uses a stable tenant-scoped filter; quantity aria-labels are localized; disabled modules return 404 on pages and API routes
- [x] POS demo mode exports no real data; Stripe statuses and hashed idempotency keys are hardened; server-only boundaries and generated `OrderItemRow.restaurant_id` are in place
- [x] SQL review fixes: atomic `record_cash_payment` RPC with row lock/idempotency/overpayment rejection, immutable UTC reservation exclusion with fail-loud legacy check, `accepted_by` column for invitation replay, zero-total promotion, append-only tender and loyalty audit grants
- [x] Public QR checkout collects name, email, and phone for the restaurant; staff order cards and the KDS show the contact details
- [x] Dashboard is permission-based; reports, inventory, and settings are owner/manager only; staff is owner-only; kitchen staff see only the kitchen station and land there after sign-in
- [x] Memberships are explicitly scoped to the signed-in user and restaurant options are deduplicated, preventing cross-tenant role fallback and duplicate React keys
- [x] The sidebar footer and global language toggle are removed; signed-in users choose English or French on the new `/profile` screen, which also syncs `profiles.locale`
- [x] Owners manage per-restaurant accepted payment methods and POS mode; Stripe keys and the export URL stay in server env and are shown only as configured/unconfigured status
- [x] Invite links carry a sanitized return path through sign-in/sign-up; invited staff create accounts without restaurant onboarding or email-rate-limit failures and land back on the invitation
- [x] Public promotion page no longer offers sign-in/sign-up; optional `NEXT_PUBLIC_PORTAL_URL` host gate keeps staff routes on a separate subdomain while public QR routes stay available
- [x] Guided `/quick-start` flow takes a new owner from signup to first item, table, QR menu, and real test order; the dashboard links to it and its checklist checks live data
- [x] Platepoint-inspired guest shell: Order/Book tabs on the QR menu, `/r/[slug]/book`, party stepper, 14-day chips, 30-minute time chips, contact form, confirmation card, and `slotUnavailable` recovery
- [x] Guest order screen uses a wide two-column desktop layout: the menu fills the page while basket and customer details sit in a sticky side panel; phones keep the bottom sticky checkout
- [x] Live guest availability polls a service-role RPC; staff `dining_tables.status` changes and active reservations both remove slots, and the Book tab keeps the table token so guests can return to Order
- [x] Public booking writes use UUID idempotency, same-origin/trusted-IP checks, rate limits, restaurant-timezone validation, and an atomic `create_public_booking` RPC with row locking and replay; no anon base-table access to table tokens, reservations, or guest phone numbers
- [x] Live availability reads use a separate scoped 30/minute bucket instead of the strict 5/minute write bucket, so 20-second polling and quick day/party changes no longer look like outages; rate-limited reads show a specific message
- [x] The 14-day picker wraps into a responsive grid inside the booking card instead of a single horizontal scroll strip
- [x] New tests: `tests/app-url.test.ts`, `tests/portal.test.ts`, `tests/public-request.test.ts`, `tests/quick-start.test.ts`, `tests/booking-dates.test.ts`, `tests/booking-schemas.test.ts`, expanded order/payment/reservation/role/module tests
- [x] Manual Supabase updates now include 0004/0005/0007/0008/0009/0010 objects, confirmed by read-only probes or a service-key RPC check

### Phase 3 delivered checklist

- [x] Staff order intake with server-calculated prices/taxes from the tenant menu
- [x] Order status flow with role-aware transitions (kitchen → preparing/ready, server → served, cashier → paid, manager → cancelled)
- [x] Cash payment recording at the counter; no card data stored
- [x] Order list with line items, table labels, and bilingual status badges; kitchen can access orders
- [x] `tests/orders.test.ts` — 9 pricing, transition, and QR validation tests
- [x] Anonymous QR order submission via a service-role Route Handler with idempotent client UUIDs
- [x] Table manager with label/seats/status, QR token regeneration, and printable QR sheets
- [x] Dexie offline outbox for queued order writes with idempotent replay and menu snapshots
- [x] Table QR code generation and printable sheets

## Phase 1 checklist

### Project and tooling

- [x] Scaffold Next.js 16.4.6 (App Router, TypeScript, Tailwind v4, ESLint, `src/`, `@/*` alias)
- [x] Install runtime dependencies: `@supabase/supabase-js`, `@supabase/ssr`, `next-intl`, `dexie`, `@tanstack/react-query`, `lucide-react`, `zod`, `clsx`, `tailwind-merge`
- [x] Install dev dependency: `vitest` (v3, compatible with Node 20)
- [x] Configure `next.config.ts` with the next-intl plugin and security headers
- [x] Document the decision to disable `cacheComponents` / `partialPrefetching` for simpler dynamic auth reads
- [x] Add theme tokens and base styles in `src/app/globals.css`
- [x] Add `.env.example`
- [x] Add `npm run typecheck` script
- [x] Add `npm test` script and `vitest.config.ts`
- [x] Add GitHub Actions CI (lint, typecheck, test, build)

### Internationalization

- [x] `src/i18n/routing.ts` — EN/FR, default EN, cookie-based locale
- [x] `src/i18n/request.ts` — reads `NEXT_LOCALE`, loads messages
- [x] `src/i18n/actions.ts` — `setLocale` server action
- [x] `src/messages/en.json`
- [x] `src/messages/fr.json`
- [x] Locale switcher on `/profile` for signed-in users and on public/auth pages; the authenticated app shell links to `/profile`
- [x] Verify server + client components both translate (landing, auth, app shell, QR menu, offline)

### App shell and PWA

- [x] Root layout with `NextIntlClientProvider`, TanStack Query provider, offline banner, service worker registration
- [x] Offline banner (online/offline detection)
- [x] Service worker registration component (production only)
- [x] Hand-written `public/sw.js` with app-shell caching and `/offline` fallback
- [x] `/offline` route
- [x] `src/app/manifest.ts` with icons
- [x] PWA icons (192, 512, maskable) and favicon
- [x] App shell layout: sidebar on desktop, bottom nav on mobile
- [x] Profile link and user menu in the shell; locale switcher on `/profile` and public pages
- [x] Static module registry with role-based nav and server-side page gating

### Supabase and data

- [x] Browser client (`src/lib/supabase/client.ts`)
- [x] Server client (`src/lib/supabase/server.ts`)
- [x] Service-role admin client (`src/lib/supabase/admin.ts`, server-only)
- [x] Proxy (`src/proxy.ts`) for Supabase session refresh
- [x] `src/types/database.ts` — typed schema
- [x] `supabase/migrations/0001_init.sql` — tables, enums, indexes, RLS helpers and policies
- [x] `supabase/seed.sql` — demo restaurant, menu, tables
- [~] Two-tenant RLS isolation script added at `supabase/tests/two_tenant_rls.sql`; run it manually in the Supabase SQL editor

### Auth and onboarding

- [x] `src/lib/auth/dal.ts` — `getCurrentUser`, `requireUser`, `getMemberships`, `requireSession`
- [x] `src/lib/auth/roles.ts` — role constants and permission helpers
- [x] `src/lib/auth/actions.ts` — sign in, sign up, sign out, create restaurant, switch restaurant
- [x] `src/lib/auth/tenant.ts` — validated active-tenant selection (pure, unit tested)
- [x] HttpOnly `active_restaurant` cookie, cleared on sign-in/sign-out, set on restaurant creation
- [x] Restaurant switcher in the app header, membership-checked server action
- [x] `/login` page and form
- [x] `/signup` page and form (restaurant + owner membership are created on first confirmed sign-in after the hardening pass)
- [x] `/onboarding` page for signed-in users without a membership, or to add another restaurant
- [x] `/auth/callback` route handler
- [x] `(app)` layout guard redirecting unauthenticated users
- [x] Landing page with setup checklist when Supabase is not configured
- [x] Mermaid ecosystem map in `docs/ecosystem.md`

### Pages

- [x] `/dashboard` with real counts (orders today, revenue today, open orders, low stock)
- [x] Placeholder pages: `/orders`, `/menu`, `/inventory`, `/tables`, `/reservations`, `/customers`, `/staff`, `/reports`, `/settings`
- [x] Public QR menu `/r/[slug]/[table]` (read-only in Phase 1)
- [x] Setup/health page or banner when env is missing

### Verification

- [x] `npm run lint`
- [x] `npm run typecheck`
- [x] `npm test` — 72 unit tests across money, slug, roles, modules, tenants, menu, inventory, settings, orders, tables, rate limiting, and the offline outbox
- [x] `npm run build` — all routes compile and prerender
- [ ] Manual smoke test: signup → dashboard → locale switch → sign out → sign in — blocked on Supabase credentials
- [ ] Manual offline test: production build, DevTools offline, shell still loads

## Phase 2 — Menu, inventory, settings

- [x] Menu category and item CRUD with bilingual fields
- [x] Server-side menu authorization: module access plus owner/manager edit rights
- [x] Tenant-scoped menu repository; category ownership rechecked before item writes
- [x] EN/FR menu admin copy and CAD price input
- [x] `tests/menu.test.ts` — 5 schema validation tests
- [ ] Modifiers
- [x] Inventory counts and low-stock alerts
- [x] Public QR menu polished with language toggle and token-required table links
- [x] Restaurant settings (name, slug, timezone, currency, published state)
- [x] Table QR code generation and printable sheets

## Future backlog

- **All-in-one feature vision** (scoped in `docs/product-strategy.md`)
  - "Keep your POS" wedge: common `PosAdapter` interface, then Square and Loyverse connectors; Lightspeed and a Connect API when pilots demand them.
  - Phases 3–4: kitchen display with station routing/timers, reservations with deposits/reminders, loyalty points, online ordering via Stripe.
  - Add-ons / partners: SMS marketing with CASL consent, delivery via Uber Direct/DoorDash, AI phone agent, debit and Z reports via Stripe Terminal, simple branded menu page.
  - Explicitly deferred: in-house driver app, 30+ website templates, gift-card liability, AI phone in the MVP.
  - Server-side entitlements so restaurants can pick only the modules they pay for.
- **Configurable floor plan & table service** (post-MVP, see `docs/tech-design.md` §15)
  - Drag-and-drop layout editor: tables with seat counts (no individual chairs), one plan per restaurant, optional sections, snap-to-grid, QR print per table.
  - Live floor view: free / seated / reserved / seated-too-long, derived from open table sessions.
  - Table sessions: party size, orders grouped per visit, running bill, payments, transfer/merge.
  - Checkout-chosen splits: even, by item, or by guest; persisted so receipts and audits reproduce; editable until the first payment.
  - Admin-only layout editing and all-bill visibility (owner/manager); servers see status and their own tables; cashiers see the bill for payment.
  - Realtime updates, Dexie-cached layout, queued session/order writes, no offline payment settlement in v1.

## Known issues and TODOs

- Node is **20.10.0**; some installed packages declare Node >= 22 (`@supabase/supabase-js`, `eslint-visitor-keys`). They currently install and run, but upgrading Node to 22 LTS is recommended before CI.
- `pnpm` and the Supabase CLI are **not installed** in this environment. Migrations are plain SQL to run in the Supabase SQL editor until the CLI is available.
- `npm audit` reports 3 vulnerabilities (1 moderate, 2 critical) from transitive dev dependencies. Review before production; do not run `npm audit fix --force` blindly.
- The generated `AGENTS.md` and `node_modules/next/AGENTS.md` note that Next.js 16 differs from older training data. Consult `node_modules/next/dist/docs/` before using unfamiliar APIs.
- The service worker is not registered in development by design. Test offline behavior with `npm run build && npm run start`.
- Authenticated pages are intentionally not cached by the service worker; shared tablets must not leak a previous user's data. Staff order writes, floor snapshots, and menu snapshots live in per-browser Dexie storage and are purged on sign-out. Session open/close can queue offline; payments cannot.
- Anonymous QR ordering deliberately bypasses RLS through `POST /api/public/orders`, which now requires a same-origin write, a proxy-trusted IP (fail-closed in production), a published slug, a live table token, and complete replay rows before using the service role. Rate limiting supports Upstash Redis REST when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set; otherwise it falls back to a per-instance in-memory bucket. Set the shared store before multi-instance production traffic.
- Migrations `0003` and `0006` still need confirmation, `0011` and `0012` need manual application, and `supabase/tests/two_tenant_rls.sql` still needs to be run by the user in the Supabase SQL editor. `0008`, `0009`, and `0010` are present in the live project; `0010` RPCs were confirmed by a read-only service-key probe. The RPC-backed invite, loyalty, order-status, cash-payment, guest-booking, and floor-session flows depend on those migrations being applied in order.
- `NEXT_PUBLIC_APP_URL` is required in production for invite, signup, auth-callback, and QR URLs; the app-origin helper rejects request-derived origins there.
- Automated checks pass on this working tree (`lint`, `typecheck`, 29 test files / 195 tests, `build`); no Supabase migration was applied, and no browser, guest-booking, or production PWA check was completed in this pass.

## Environment notes

- Working directory: `C:\Users\Kenneth\Code\restaurant_management`
- Windows 10 Pro (build 19045), PowerShell
- Package manager: npm 10.2.3
- Git repository initialized by `create-next-app`
- Existing sibling project `stock_trader` is unrelated and untouched

## Session log

### 2026-11-26 — Phase 1 kickoff

- Scaffolded the Next.js app and installed dependencies.
- Set up cookie-based EN/FR i18n and dictionaries.
- Added the theme, root layout, TanStack Query provider, offline banner, and service worker registration.
- Wrote `README.md`, `docs/tech-design.md`, `docs/setup.md`, and this progress file.
- Next: Supabase clients, typed schema, SQL migration with RLS, auth flows, app shell.

### 2026-11-26 — Phase 1 foundation complete

- Added Supabase browser/server/admin clients, session-refresh proxy, and typed schema.
- Wrote the auth DAL, role helpers, Zod schemas, restaurant creation helper, and server actions.
- Built UI primitives (button, input, label, textarea, card, badge, alert) plus brand, locale switcher, and sign-out button.
- Built landing page, login, signup, onboarding, auth callback, and the `(app)` shell with sidebar + mobile bottom nav.
- Built the dashboard with real per-restaurant counts and recent orders, plus placeholder module pages.
- Built the read-only public QR menu at `/r/[slug]/[table]`, the `/offline` page, manifest, icons, and service worker.
- Wrote `supabase/migrations/0001_init.sql` (enums, tables, indexes, updated_at trigger, RLS helpers, policies, grants, realtime) and `supabase/seed.sql` (demo bistro).
- Added Vitest config, 17 unit tests, and GitHub Actions CI.
- Verified `lint`, `typecheck`, `test`, and `build` all pass. Manual auth and offline tests remain blocked on Supabase credentials.
- Next: connect a Supabase project, run the migration + seed, then smoke-test signup → dashboard → QR menu, and start Phase 2 (menu and inventory CRUD).

### 2026-11-27 — Multi-tenant and database ADR

- Recorded the database alternatives review in `docs/tech-design.md`: Neon, Nhost, Appwrite, PocketBase, Turso, PlanetScale, Firebase, Aurora/Cloud SQL, and self-hosted Supabase, compared on Postgres/RLS, auth, realtime, offline sync, residency, and ops cost.
- Documented the commercial multi-tenant model: pooled schema + RLS, tenant resolver → tenant context → repository boundary, plans/entitlements/subscriptions, tenant lifecycle, and the silo escape hatch for chains or compliance-sensitive customers.
- Decision: retain Supabase for the MVP; Neon/Aurora is the migration path if pricing, residency, or lock-in changes. Only the Supabase clients, proxy, and auth actions are provider-specific.
- Added decision-log entries 9–10 and risks for tenant growth and multi-restaurant switching.
- Next engineering work for multi-restaurant sales: switcher + active-restaurant cookie, invitations, two-tenant RLS test, per-tenant order numbers, composite FKs.

### 2026-11-27 — Floor plan requirement captured

- Documented the configurable floor plan and table-service feature as a post-MVP consideration in `docs/tech-design.md` §15.
- Data model: `floor_plans`, optional `floor_sections`, layout fields on `dining_tables`, `table_sessions` (one open session per table), `orders.table_session_id`, and `reservations.table_session_id`.
- Derived table status (available/occupied/reserved/inactive), running bill from session orders and payments, split/merge/transfer later.
- Permissions: owner/manager edit the layout and see all bills; servers see table status and their own tables; cashiers see the bill to take payment.
- Added roadmap phase 6, decision-log entry 11 (Proposed), and a Future backlog section in `docs/progress.md`.
- Decisions locked: seat counts only (no individual chairs), one floor plan per restaurant, and split mode chosen by the server at checkout (even, by item, or by guest). Splits are persisted and editable until the first payment.
- Open questions recorded: whether servers see status, whether splits lock after a partial payment, and whether v1 needs visual sections.

### 2026-11-27 — Tenant switching and ecosystem map

- Implemented the tenant resolver: `src/lib/auth/tenant.ts` (UUID validation + membership selection) and `src/lib/auth/tenant-cookies.ts` (HttpOnly, SameSite=Lax cookie helpers).
- `getActiveSession()` now honours the active-restaurant cookie and falls back to the first valid membership; unknown, stale, or forged cookie values cannot select a tenant.
- Added `switchRestaurantAction` (re-checks membership from the session before setting the cookie) and a header restaurant switcher with an "add restaurant" shortcut.
- `createRestaurantAction` no longer blocks users who already belong to a restaurant; `/onboarding` doubles as the add-another-restaurant flow and sets the new restaurant active.
- Active-restaurant cookie is cleared on sign-in and sign-out; sign-up sets it for the newly created restaurant.
- Added `tests/tenant.test.ts` (5 tests covering UUID validation, selection, stale/forged cookies, inactive/missing restaurants, and no memberships).
- Created `docs/ecosystem.md` with Mermaid diagrams for the system, tenant resolution sequence, core data model, and roadmap; linked from `tech-design.md` and this file.
- Verified after the change: `npm run lint`, `npm run typecheck`, `npm test` (22 tests pass), `npm run build`, and a production smoke test (`/`, `/login`, `/signup`, `/onboarding`, `/offline` = 200; `/dashboard` = 307 to login).
- Next: staff invitations, two-tenant RLS isolation test, per-tenant order numbers, and composite FKs.

### 2026-11-27 — Product positioning against all-in-one suites

- Captured the Platepoint-style feature benchmark supplied by the user in a new `docs/product-strategy.md`: online ordering, AI phone, POS, KDS, delivery, bookings, loyalty, guest experience, back office, marketing, POS integration, and branded website.
- Positioning: affordable restaurant stack (~$29–79/month hypothesis), "keep your POS" wedge, cheap hardware, offline-tolerant, EN/FR and CAD. Competitor pricing could not be verified publicly, so pricing is explicitly a hypothesis to validate.
- Classified every benchmark feature as build now, build later, buy/partner, or defer. Deferred: AI phone agent, driver app, 30+ website templates, gift-card liability, in-house delivery tracking. Bought/partnered: Stripe, Twilio, Uber Direct/DoorDash, POS adapters.
- Added architecture implications: server-side entitlements for pick-only-what-you-need billing, `PosAdapter` interface, domain event outbox for integrations, and a clear buy boundary.
- Added a product surface Mermaid diagram to `docs/ecosystem.md` §5 and linked `product-strategy.md` from `tech-design.md`, `ecosystem.md`, and this file.
- Added decision-log entries 12–15 and three scope/margin risks to `tech-design.md`; extended the Future backlog here.
- No code changes. Next engineering work is still staff invitations, two-tenant RLS isolation test, per-tenant order numbers, and composite FKs.

### 2026-11-27 — Simple modular foundation

- Added `src/lib/modules/registry.ts` (single list of modules with route, nav group, allowed roles, phase) and `src/lib/modules/access.ts` (`canAccessModule`, `modulesForRole`, optional `enabledIds` override).
- Nav sidebar and mobile bar are now generated from the registry; `ModulePlaceholder` checks access server-side and shows a locked card instead of the module when the role lacks permission.
- Core modules (dashboard) cannot be disabled; all current modules are enabled by default. A future `restaurant_modules` table can feed the existing `enabledIds` parameter without changing callers.
- Added `tests/modules.test.ts` (5 tests) and EN/FR copy for the locked state.
- Updated `tech-design.md` §3 with the module-registry decision (log entry 16, authorization risk), `ecosystem.md` diagrams, and this checklist.
- Verified after the change: `npm run lint`, `npm run typecheck`, `npm test` (27 tests pass), and `npm run build` all pass.
- Next: keep each real feature behind `canAccessModule` in its Server Actions, then staff invitations and the two-tenant RLS isolation test.

### 2026-11-27 — Supabase credentials added by user

- `.env.local` now exists with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_APP_URL`, and `NEXT_DB_PASSWORD`. Keys were not printed or committed.
- Added support for Supabase's newer key names: `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (public) and `SUPABASE_SECRET_KEY` (server-only), with legacy `...ANON_KEY` / `...SERVICE_ROLE_KEY` aliases still accepted. Updated `.env.example` and `docs/setup.md`.
- REST check with the publishable key returned `PGRST205: Could not find the table 'public.restaurants' in the schema cache` for every core table, so `supabase/migrations/0001_init.sql` has **not** been applied yet. Next action for the user: paste that migration into the Supabase SQL editor (then optionally `seed.sql`).
- `NEXT_DB_PASSWORD` is a database password, not an API key. Signup also needs the Supabase secret key (or legacy service role key) in `.env.local`; without it, `createAdminClient()` will throw.
- Verified after the env changes: `npm run lint`, `npm run typecheck`, `npm test` (27 tests pass).
- Tried applying the migration from this machine with a temporary `pg` client using `NEXT_DB_PASSWORD`: both direct Postgres (5432) and the transaction pooler (6543) timed out, so only HTTPS is reachable here. The user must paste `0001_init.sql` into the Supabase SQL editor. The temporary package was removed and dependencies restored with `npm install`; lint/typecheck/tests still pass.
- `NEXT_DB_PASSWORD` is not a substitute for the Supabase secret key. `SUPABASE_SECRET_KEY` is now set.
- User then replaced the env names with CLI-style `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY`. Added `NEXT_PUBLIC_*` aliases to `.env.local` (required for the browser bundle) and server-side fallback aliases in `src/lib/env.ts`; updated `.env.example` and `docs/setup.md`.
- Schema is confirmed applied: anon can read `restaurants`, `menu_categories`, `menu_items`, `dining_tables` (seed present), while private tables correctly return 401. Dev server restarted; `/` and `/r/demo-bistro/t1` return 200.
- RLS smoke test found a real bug: `service_role` has no explicit table privileges in this project, so `INSERT` into `memberships` returned 42501 even with the secret key. Added `supabase/migrations/0002_service_role_grants.sql` (grants + default privileges) and linked it from `docs/setup.md`. User must run it in the SQL editor before signup will work. Test user was created and deleted cleanly during the check.
- Next: run migration 0002, then re-run the RLS smoke test and the app signup/dashboard flow.

### 2026-11-27 — Platoric rename

- Renamed the product from **Community Table** to **Platoric** across UI copy (EN/FR), root metadata, PWA manifest, service worker cache version, auth footer, README, all design/progress docs, and migration comments.
- Package name in `package.json` and `package-lock.json` is now `platoric`. The directory name is unchanged; only the product identity was renamed.
- User confirmed `0002_service_role_grants.sql` was executed. Verified with `curl` using only the `apikey` header: `service_role` can now `SELECT` from `memberships` (HTTP 200). PowerShell's `Invoke-WebRequest` gave 401 with the same key; the API itself is fine.
- Added `src/lib/supabase/transport.ts` — a server-only no-op WebSocket transport passed to both `createAdminClient()` and the server client. Supabase JS constructs Realtime eagerly and Node 20 has no global WebSocket, so signup would otherwise throw before reaching Supabase. Verified with a standalone Node 20 script: admin `memberships.select` and `auth.admin.listUsers` both succeed.
- Verified after the rename: `npm run lint`, `npm run typecheck`, `npm test` (27 tests pass), and `npm run build` all pass.
- Attempted an automated signup POST, but Next 16's encrypted Server Action payload could not be replayed reliably with `curl`. No test users or restaurants were left behind. A browser signup → dashboard test is still pending.

### 2026-11-27 — Phase 2: menu CRUD

- Replaced the `/menu` placeholder with a real bilingual menu builder: categories and items can be created, edited, archived/restored, and marked available/unavailable.
- Added `src/lib/menu/schemas.ts` (Zod + CAD string-to-cents parsing), `src/lib/menu/repository.ts` (explicit `tenantId`, active session client, RLS backstop), and `src/lib/menu/actions.ts` (Server Actions rechecking module access and edit role).
- Item writes recheck that the selected category belongs to the active tenant, even though the category id comes from a public form value. IDs are UUID-validated; `restaurant_id` is never accepted from the client.
- Added `src/components/module-locked.tsx` so locked state is shared by placeholders and real modules; `ModulePlaceholder` now delegates to it.
- Added EN/FR `menuAdmin` messages and `tests/menu.test.ts` (5 tests for trimmed bilingual names, decimal/comma prices, defaults, and invalid category/price values).
- Verified: `npm run lint`, `npm run typecheck`, `npm test` (32 tests pass), and `npm run build` all pass. Against the user's local server: `/`, `/login`, `/signup`, `/offline`, and `/r/demo-bistro/t1` return 200; `/menu` redirects unauthenticated users to `/login`.
- Next: browser signup → dashboard → menu edit, then inventory CRUD and low-stock alerts.

### 2026-11-27 — Phase 2: inventory CRUD

- Replaced the `/inventory` placeholder with an inventory manager: create/edit items, set quantity and unit, set low-stock threshold, and delete items for owners/managers.
- Added `src/lib/inventory/schemas.ts` (decimal quantity parsing), `src/lib/inventory/stock.ts` (shared inclusive low-stock rule), `src/lib/inventory/repository.ts` (explicit `tenantId`), and `src/lib/inventory/actions.ts` (module + role recheck in every mutation).
- Kitchen staff can update counts; only owners/managers can delete items. Deletion asks for confirmation in the client and is still authorized server-side.
- Dashboard low-stock count now uses the same `isLowStock` helper as the inventory list so the two views cannot drift.
- Added EN/FR `inventoryAdmin` messages and `tests/inventory.test.ts` (5 tests for decimal/comma quantities, invalid values, trimmed names, unit defaults, and threshold boundaries).
- Verified: `npm run lint`, `npm run typecheck`, `npm test` (37 tests pass), and `npm run build` all pass. Against the user's local server, `/inventory` redirects unauthenticated users to `/login`.
- Next: browser signup → dashboard → menu/inventory edits, then public QR menu polish and restaurant settings.

### 2026-11-27 — Phase 2 complete: settings and QR polish

- Replaced the `/settings` placeholder with a manager/owner-only form for name, slug, address, phone, Canadian timezone, default language, CAD currency, and QR publish state.
- Added `src/lib/settings/schemas.ts` (slug normalization, timezone/locale allowlists, CAD-only rule), `src/lib/settings/repository.ts` (restaurant id from active session), and `src/lib/settings/actions.ts` (module + manager recheck, unique-slug error mapping).
- Added EN/FR `settingsAdmin` messages and `tests/settings.test.ts` (3 tests for slug normalization, locale defaults, and invalid timezone/currency rejection).
- Public QR menu now requires a valid `qr_token` for the restaurant, so a published slug alone cannot expose the menu at an arbitrary path. Uncategorized items are rendered under "Other items" / "Autres articles"; empty-state logic now counts those items.
- Verified: `npm run lint`, `npm run typecheck`, `npm test` (40 tests pass), and `npm run build` all pass. Against the user's local server: `/r/demo-bistro/t1` = 200, invalid token and unknown slug = 404, `/settings` redirects unauthenticated users to `/login`.
- Phase 2 is now code-complete. Next: browser signup → dashboard → menu/inventory/settings edits, then Phase 3 order intake and tables.

### 2026-11-27 — Phase 3: staff order intake

- Replaced the `/orders` placeholder with a live order manager: create dine-in/takeout orders from available menu items, see recent orders with line items, advance kitchen/status flow, and record cash payments at the counter.
- Prices and tax rates are read from the tenant menu inside the Server Action; form data supplies only item ids, quantities, table id, and notes. Table ownership is rechecked with the service client scoped to the active restaurant.
- Added `src/lib/orders/pricing.ts`, `permissions.ts`, `schemas.ts`, `repository.ts`, `types.ts`, and `actions.ts`; added `src/components/orders/order-manager.tsx` and EN/FR `orderAdmin` messages.
- Status rules: kitchen can move `placed → preparing → ready`; servers can move `ready → served`; cashiers/owners/managers can mark `served → paid`; only managers can cancel. Kitchen staff now have access to the orders module.
- Cash payments insert a `payments` row and mark the order `paid` only when the recorded amount covers the total. No card data is handled.
- Added `tests/orders.test.ts` (6 tests for tax math and role/status transitions) and fixed a lint rule against constructing JSX inside try/catch by moving data loading into variables before the return.
- Verified: `npm run lint`, `npm run typecheck`, `npm test` (46 tests pass), and `npm run build` all pass. Against the user's local server: `/orders` redirects unauthenticated users to `/login`; `/r/demo-bistro/t1` still returns 200.
- Next: anonymous QR ordering through a dedicated Route Handler with a service-role write boundary, then table assignment and the offline outbox.

### 2026-11-27 — Phase 3: anonymous QR ordering

- Replaced the read-only QR menu with an interactive `PublicMenu` client component: add/increment/decrement items, kitchen notes, order summary, and a single "Send order" action. Sold-out items stay visible but cannot be added. Guests still pay at the counter.
- Added `POST /api/public/orders`: validates the published slug and table QR token, merges and re-prices items from the tenant menu with the admin client, inserts `order_type = 'qr'` / `status = 'placed'`, and returns the display order number. Client-supplied UUIDs make retries idempotent (existing orders replay instead of duplicating).
- Added same-origin checks and a per-instance IP/table rate limit; documented that a shared limiter is needed before multi-instance production. No anonymous INSERT policy was added to `orders`.
- QR page now passes minimal DTOs (`PublicMenuItem`, `PublicMenuCategory`) instead of full database rows. Added `qrOrderSchema` plus three tests for valid input, duplicates/bad tokens, and empty/zero quantities.
- EN/FR QR copy covers cart, notes, confirmation, and error states.
- Verified end to end against a temporary production server: valid order returned `201` with an order number, the same idempotency key replay returned `200` with `replayed: true`, invalid menu items returned `400`, and the test order was deleted afterward.
- Verified: `npm run lint`, `npm run typecheck`, `npm test` (49 tests pass), and `npm run build` all pass. Note: building while `next dev` is running can serve stale chunks; restart the dev server after builds when verifying in a browser.
- Next: table map/assignment UI, then the Dexie offline outbox for queued order writes.

### 2026-11-27 — Phase 3: table manager and QR sheets

- Replaced the `/tables` placeholder with a tenant-scoped table manager: create/edit tables, set label/seats/status, regenerate QR tokens, and archive inactive tables instead of deleting rows referenced by orders.
- Added `src/lib/tables/*` with explicit tenant ids from the active session, and `src/lib/tables/actions.ts` rechecks module access plus owner/manager permission on every mutation.
- QR codes are generated locally with `qrcode` on the server, encoded as `{APP_URL}/r/{slug}/{qr_token}`, and rendered in a printable sheet. `NEXT_PUBLIC_APP_URL` is preferred; the request host is the fallback.
- Added `tests/tables.test.ts` (8 tests) and EN/FR `tablesAdmin` copy.
- Verified in an isolated worktree: lint, typecheck, 57 tests, and build all pass. Merged into the main tree and installed the new dependency there.
- Next: offline outbox, then final docs and production verification.

### 2026-11-27 — Hardening: tenant-safe data and shared rate limiting

- Added `supabase/migrations/0003_composite_fks.sql`: parent uniqueness on `(id, restaurant_id)`, a backfilled `order_items.restaurant_id` with a sync trigger, and composite FKs added `NOT VALID` for legacy data with verification queries and `VALIDATE CONSTRAINT` instructions.
- Added `supabase/migrations/0004_per_tenant_order_numbers.sql`: per-restaurant counters with a row-locked `BEFORE INSERT` trigger, `UNIQUE (restaurant_id, order_number)`, preserved historical values, and a documented rollback. Both migrations still need to be applied manually in Supabase.
- Added `supabase/tests/two_tenant_rls.sql` for manual two-tenant isolation checks in the SQL editor.
- Replaced the QR route's in-memory-only limiter with `src/lib/rate-limit.ts`: Upstash Redis REST via `fetch` when configured, falling back to the per-instance bucket. Added `tests/rate-limit.test.ts` (7 tests) and documented env keys in `.env.example`.
- Verified in an isolated worktree: lint, typecheck, 56 tests, and build all pass. After merging both agent branches, the main tree passes lint/typecheck and 64 tests.
- Next: offline outbox merge, then apply the two migrations and run the RLS script.

### 2026-11-27 — Phase 3 complete: offline outbox

- Added `src/lib/offline/*`: Dexie database with `outbox` and `menuSnapshots` tables, pure queue-ordering/dedupe/backoff logic, sequential sync worker, client UUID generation, and a server-authoritative menu snapshot action.
- Staff order creation now uses a client-generated `orderId`; queued writes replay safely, duplicate primary keys are treated as success, and a mismatched `restaurantId` is rejected. The active tenant still comes from the session, not from form data.
- Added a global `QueueStatus` indicator in the app provider plus a retry control; sign-out purges outbox entries and menu snapshots so shared tablets stay clean.
- Service worker now caches only static assets and public `/r/` menu pages. Authenticated pages and API responses remain uncached.
- Added `tests/outbox.test.ts` (8 tests) and EN/FR `offlineQueue` copy.
- Verified in an isolated worktree: lint, typecheck, 57 tests, and build all pass. After merging all three agent branches, the main tree passes lint, typecheck, 72 tests, and `npm run build`.
- Phase 3 is now code-complete. Next: apply migrations 0003/0004, run the RLS script, complete the browser smoke test, then start Phase 4 (staff invitations, KDS, reservations, reports, payments).

### 2026-11-27 — Review hardening pass

- Public QR writes now require a confirmed same-origin `Origin` and a proxy-trusted IP (production fails closed when neither `X-Real-IP` nor a trusted `X-Forwarded-For` hop is available); reads reject only explicitly foreign origins. Replay is answered after an active-table/live-token check, and item/modifier row counts must match before an existing order is returned. Public QR menu reads use the service role.
- Cash payments carry a client UUID, accumulate completed tender, reject overpayment, and promote `served → paid` only through the audited RPC; generic status buttons can no longer mark an order paid. Stripe maps more statuses and hashes caller idempotency keys; POS demo mode returns an empty export even when handed real orders.
- Signup uses the normal auth flow without auto-confirming email; pending restaurant details are used on first confirmed sign-in, with `/onboarding` as the fallback. Invite acceptance and loyalty adjustments run in Postgres RPCs; reservation writes reject inactive tables and half-open overlaps; reports start at the restaurant's local midnight; KDS realtime filters by `restaurant_id` without resubscribing on every order change.
- Module and role gates call `notFound()`, with `src/app/(app)/not-found.tsx` keeping the locked-module UI; the POS API returns 404 for disabled modules. Added server-only boundaries to payment/POS modules, localized the quantity aria-label, passed a sticky tenant id from the server page, and added `restaurant_id` to the generated `OrderItemRow`.
- Added `src/lib/app-url.ts`, `src/lib/orders/public-request.ts`, `src/lib/orders/integrity.ts`, `src/app/(app)/not-found.tsx`, `supabase/migrations/0008_db_invariants_and_rpcs.sql`, `tests/app-url.test.ts`, `tests/public-request.test.ts`, and `tests/stubs/server-only.ts` (Vitest shim).
- Migration 0008 adds `accept_staff_invitation`, `adjust_customer_loyalty`, and `update_order_status` RPCs, loyalty/payment write guards, audit logging, a reservation overlap exclusion constraint (skipped with `NOTICE` if legacy overlaps exist), replica identity FULL, guarded 0003 FK validation, a membership unique-index guard, and orphan sequence cleanup. It must be applied manually in the Supabase SQL editor; it is not applied here.
- `NEXT_PUBLIC_APP_URL` is now required in production for invite/signup/auth-callback/QR URLs; request-derived origins are only a local-development fallback.
- Verified on this working tree: `npm run lint`, `npm run typecheck`, `npm test -- --run` (22 files, 155 tests), and `npm run build` all pass. No Supabase migration was applied, and no browser or production PWA check was completed in this pass.
- Next: apply migrations 0003–0008 and run `supabase/tests/two_tenant_rls.sql`, then repeat the browser and production checks in `docs/verification-checklist.md`.

### 2026-11-27 — Guest contact, role boundaries, payment controls

- Migration `0009_order_contact_and_payment_settings.sql` adds `orders.customer_name/customer_email/customer_phone` and per-restaurant `restaurants.payment_methods_enabled` / `pos_mode` with idempotent checks. No existing data is rewritten.
- The public QR cart is now a form: name, email, and phone are required, validated by `qrOrderSchema` with Canadian-friendly phone formats, stored on the order, and shown on staff order cards and kitchen tickets. No outbound email is sent in the MVP.
- `0008` was updated after an adversarial SQL review: `record_cash_payment` replaces the read-check-insert race, reservation overlap DDL uses an immutable UTC `tsrange` and fails loudly on legacy conflicts, invitation acceptance can replay per user via `accepted_by`, zero-total orders can be promoted, and append-only grants cover payment INSERT/DELETE and loyalty audit INSERT.
- Role boundaries: `reports` and `inventory` are owner/manager only, the dashboard hides revenue/stock/recent orders/links by permission, kitchen staff get only the `kitchen` module and are redirected there after sign-in, and `landingPathForRole` centralizes the default route.
- Settings now has an owner-only payment/POS control card. Cash and Interac can be toggled per restaurant; card can only be enabled when `STRIPE_SECRET_KEY` exists, and export mode only when `POS_ADAPTER=export` and `POS_EXPORT_URL` are set. The existing status panel remains read-only and never shows secret values.
- Automated checks pass on this tree: `npm run lint`, `npm run typecheck`, `npm test -- --run` (22 files, 160 tests), `npm run build`. An HTTP smoke check of the dev server returned 200 for public routes and 307 sign-in redirects for protected routes. Migrations are still unapplied; browser and production checks are outstanding.

### 2026-11-27 — Invite sign-in/sign-up return flow

- Invitation cards now link to sign-in with `next=/invite/{token}` and the invited email prefilled. Login and signup carry that sanitized return path, so an already-signed-in user or a fresh signup goes back to the invitation instead of owner onboarding.
- The invite card offers **Create account** as the primary action for people without a Supabase account and **I already have an account** for staff who do. Completing password creation returns to the invitation with the accept button enabled.
- `/signup` in invite mode hides restaurant fields; `signUpAction` validates the token, status, and email, creates an account only, and `signInAction` never creates an owner restaurant for an invite return, even when stale pending metadata exists.
- Accepting an invitation sets the active restaurant cookie to the invited tenant, so users with multiple memberships land in the restaurant they just joined.
- Added `safeAuthRedirectPath` and `inviteTokenFromPath` tests. Automated checks pass: `npm run lint`, `npm run typecheck`, `npm test -- --run` (22 files, 164 tests), `npm run build`. Browser verification of the new invite path is still outstanding.

### 2026-11-27 — Invite signup email rate limit

- A real invite signup returned Supabase `over_email_send_rate_limit` (429), which the form displayed as the generic error. Invited accounts are now created with the server-side admin client: the invite token is the authorization proof and the email is checked against the invitation, so no confirmation email is needed.
- The new account is immediately signed in and returned to the invitation. Owner signup still uses the public confirmation flow, and both paths show a specific rate-limit message instead of a generic failure.
- Added `mapAuthError` and tests for rate-limit, duplicate-account, bad-credential, and fallback mapping.

### 2026-11-27 — Membership scoping and role navigation

- `getMemberships()` now filters by the signed-in user id in addition to RLS. Without that filter, a stale active-restaurant cookie could fall back to another user's owner membership and expose Settings/Reports/Staff/Inventory to a server.
- The restaurant switcher deduplicates options by restaurant id. This removes the React duplicate-key warning caused by multiple membership rows for the same tenant.
- `/staff` now checks the module registry as well as `canManageStaff`, and `/reports` checks `canViewReports` as well as `canAccessModule`. Added tests for server module exclusions and option deduplication.

### 2026-11-27 — Profile language preference

- Removed the `Offline-ready · EN / FR · CAD` sidebar footer and the global language switcher from the authenticated header. The header now links to `/profile` from both mobile and desktop.
- Added `/profile` with account details and an English/French switcher. `setLocale` still sets `NEXT_LOCALE` for the device and now also syncs `profiles.locale` for signed-in users; public QR pages keep a switcher for anonymous visitors.
- Added an English/French message-key parity test so future profile or navigation copy stays translated.

### 2026-11-27 — Documentation and CI cleanup

- CI now runs lint, typecheck, tests, and build on pushes to both `main` and `master`, matching the current branch.
- Corrected current-state test counts to 25 files / 170 tests and removed stale "0003–0009 unapplied" wording from the live design, setup, and verification docs. Historical progress entries keep their original counts.
- Replaced the stale `requireMembership()` reference with the actual `requireSession()` guard used by `(app)/layout.tsx`.
- Updated README, roadmap, MVP goals, shared-tablet/audit/offline/payment wording so deferred PIN, receipts, training guides, end-to-end Stripe checkout, broader outbox operations, Sentry, Playwright, and the commercial layer are not presented as shipped.
- Removed PIN sign-in claims from EN/FR landing and staff module copy; locale switcher history now points to `/profile` and public pages.

### 2026-11-27 — Public site / staff portal separation

- Removed sign-in, sign-up, and "get started" entry points from the promotion page. The public header now contains only the brand; primary actions are the live demo menu and an in-page workflow link.
- Added `NEXT_PUBLIC_PORTAL_URL` (with `PORTAL_URL` and `NEXT_PUBLIC_PORTAL_HOST` / `PORTAL_HOST` fallbacks). The `NEXT_PUBLIC_` prefix is preferred because Next.js inlines it at build time for the Proxy host gate; the value is a URL, not a secret. When configured, `src/proxy.ts` redirects `/login`, `/signup`, onboarding, and all back-office routes away from the public domain, sends `/` to `/login` on the portal domain, and continues to serve `/`, `/r/[slug]/[table]`, `/offline`, and public API routes.
- Split URL generation: `NEXT_PUBLIC_APP_URL` remains the public QR origin; `NEXT_PUBLIC_PORTAL_URL` is preferred for staff invitations, signup email confirmation, and `/auth/callback`. Single-domain deployments keep using the previous fallback behavior.
- Added `src/app/robots.ts` so staff screens are not advertised to search engines, plus `tests/portal.test.ts` for host normalization, host gating, and public-path classification.
- Updated `.env.example`, setup/deployment docs, verification checklist, tech design, and ecosystem map with the two-domain configuration.
- Automated checks pass: `npm run lint`, `npm run typecheck`, `npm test -- --run` (26 files, 178 tests), and `npm run build`. An HTTP probe with a fake portal host confirmed public-domain `/login`, `/signup`, and `/dashboard` return 307 to `/`, the portal domain sends `/` to `/login`, and public `/` plus the demo QR menu return 200.

### 2026-11-27 — Product positioning alignment

- Reframed `docs/product-strategy.md` around competing with POS systems everywhere, not an English/French Canadian niche. EN/FR, CAD, and Interac remain implemented market details, but the wedge is a flat-fee, POS-agnostic order and operations layer.

### 2026-11-27 — Quick start from signup to first order

- Added `/quick-start` for owners/managers with five data-derived steps: restaurant, menu item, table, QR menu, and test order. There is no separate onboarding flag; progress comes from existing `menu_items`, `dining_tables`, and `orders` rows plus restaurant publish state.
- The first item can be uncategorized, so a new owner does not have to configure a category before testing the guest flow. The first table generates a real QR token and the page renders the actual public QR URL and code.
- Signup, restaurant creation, and email-confirmation callback now land owners on `/quick-start`; the dashboard has a prominent shortcut and no longer marks the QR step done from publish state alone.
- Menu/table actions revalidate `/quick-start`, and the public order Route Handler revalidates quick-start, dashboard, and orders after a guest order so the final step updates on the next visit.
- The auth callback now consumes pending restaurant metadata after email confirmation and clears it, closing the gap that previously dropped owner signup details.
- Added `tests/quick-start.test.ts` and EN/FR copy. Verified on this tree: `npm run lint`, `npm run typecheck`, `npm test -- --run` (27 files, 182 tests), and `npm run build`. Browser verification of the guest test-order loop is still outstanding.

### 2026-11-27 — Guest Order/Book experience with live availability

- Reviewed the Platepoint demo guest shell and rebuilt the interaction pattern in Platoric: Order/Book tabs on the table QR menu, `/r/[slug]` landing, and `/r/[slug]/book` with the table token preserved for a clean return to ordering.
- Added party stepper, 14-day and 30-minute time chips, guest contact form, confirmation card with reference, live refresh timestamp, and conflict recovery that clears an unavailable selection and asks for another time.
- Added migration `0010_public_table_bookings.sql` with service-role-only `get_public_booking_availability` and `create_public_booking` RPCs. Availability follows restaurant-local time, past times, `dining_tables.status`, and active overlapping reservations; a waiter marking a table occupied or reserved removes it from the guest picker within the 20-second poll.
- Booking is atomic: the RPC locks a sufficiently large available table, respects the existing overlap exclusion, writes a `confirmed` reservation with `created_by = null`, and replays by request id through `booking_requests`. Guests never receive base-table access to QR tokens, reservations, or other contact details.
- Added same-origin/trusted-IP/rate-limit checks, restaurant-timezone validation, narrow RPC response parsing, staff revalidation, EN/FR copy, `tests/booking-dates.test.ts`, `tests/booking-schemas.test.ts`, and runtime-key coverage in `tests/messages.test.ts`.
- A production HTTP smoke test caught missing `today`/`tomorrow` messages; they were added and the build plus public-route smoke test were re-run. Full checks pass: `npm run lint`, `npm run typecheck`, `npm test -- --run` (29 files, 195 tests), `npm run build`. Migration 0010 and browser end-to-end booking still need manual verification.

### 2026-11-27 — Guest booking availability and day picker fixes

- Reproduced the intermittent "Availability is unavailable right now" message: the GET availability route shared the strict 5/minute write bucket, while the guest polls every 20 seconds and reloads after every party/day change. Confirmed the RPC itself returned slots successfully with the server key.
- Added scoped rate-limit stores with configurable limits. Live availability now uses a separate `public-read` bucket with 30 requests/minute in both Upstash and the in-memory fallback; writes keep the original 5/minute bucket and Redis key prefix.
- Guest reads now surface the specific rate-limit message instead of the generic outage text, while other availability failures keep the existing error.
- Changed the day picker from a 14-chip horizontal scroll strip to a responsive 4/7-column grid so all dates stay inside the card on phones.
- Added rate-limit tests for custom limits, scoped bucket separation, and scoped Upstash keys. Full checks pass: `npm run lint`, `npm run typecheck`, `npm test -- --run` (29 files, 195 tests), `npm run build`.

### 2026-11-27 — Wider guest order layout with side basket

- Widened the public QR page from `max-w-2xl` to `max-w-6xl` for the header, tabs, menu, and footer.
- Moved the basket total and customer/contact form into a sticky right-hand panel on desktop. The menu column now uses the remaining width instead of being squeezed by a bottom checkout bar.
- Kept the existing sticky bottom checkout on phones by using a `display: contents` wrapper below the desktop breakpoint, with one form and no duplicate input ids.
- The side panel is height-capped and scrollable so long contact forms remain usable on shorter screens.
- Production render smoke check confirmed the wide layout, two-column grid, sticky panel, and contact form all render on `/r/demo-bistro/t1`.

### 2026-11-27 — Phase 6: floor plan and table service

- Added migrations `0011_floor_plan_and_sessions.sql` and `0012_floor_realtime.sql`: one plan per restaurant, sections, layout columns, table sessions, session-linked orders/reservations/payments, bill splits/items, composite tenant FKs, triggers, indexes, RLS, grants, publication, and audit logging.
- Trusted RPCs open/close/transfer/merge sessions and recalculate splits with row locks, client-UUID replay, tenant/role checks, and paid-split preservation. Counter payments can attach to a session/split without changing the original `record_cash_payment` RPC and reject overpayment per order and per split.
- Status reconciliation keeps `dining_tables.status` authoritative so the existing 0010 guest availability query removes tables with an open session or active reservation.
- Added `/floor-plan` and `/floor`: seat-count chairs, editable seat counts on existing tables, snap/clamp layout editing, live tenant-filtered updates, polling fallback, session actions, transfer/merge, and a checkout bill panel with even/by-item/by-guest splits and cash/Interac payment.
- Added role helpers and module/nav entries for owner/manager layout editing and owner/manager/server/cashier live-floor access; kitchen stays kitchen-only. Added complete EN/FR copy for the four new UI namespaces.
- Extended Dexie to v2 with `floorSnapshots` and queued open/close session writes; replay reuses the same server actions with idempotent client UUIDs. Offline payments are never settled.
- Added pure tests for bill math, floor geometry/clamping/chairs, session schemas, roles, modules, message parity, and operation-aware outbox dedupe/sorting.

### 2026-11-27 — Documentation refresh and feature review

- Updated `README.md`, `progress.md`, `tech-design.md`, `verification-checklist.md`, `ecosystem.md`, and `product-strategy.md` to reflect that Phases 1–6 are committed and that `3e244d1` is the verified local `HEAD`.
- Corrected stale status lines: Phase 6 was still described as uncommitted, the README still said Phase 5, and the test count in `tech-design.md` still said 29 files / 195 tests. Historical log entries keep their original numbers.
- Replaced the smoke-check note with the actual production `next start -p 3100` evidence, including `/r/demo-bistro/book?table=t1` and 307 redirects for `/floor` and `/floor-plan`.
- Added the research-backed next bets to `product-strategy.md` and a matching product-surface/roadmap view to `ecosystem.md`: waiter call/bill request, KDS station routing/timers, receipts/closeout, waitlist/reminders, guest profiles, menu operations, POS adapters, and entitlements.
- Research sources reviewed: Toast full-service POS and 2026 POS guide, GustoQR flat-fee QR ordering, and Resos no-show/reminder data. All are vendor sources and are treated as signals to validate with pilots, not neutral benchmarks.
- No code changed in this pass; `git` commit records the documentation update separately from the Phase 6 implementation.

### 2026-11-27 — Optional French menu copy and menu-item report metrics

- Made French category names, item names/descriptions, and modifier names optional in the menu builder. Blank French values now fall back to the English value at save time, so public QR menus, staff order entry, KDS, bills, and order snapshots never show an empty localized label.
- Added `localizedText()` as a shared display fallback and applied it to the public menu DTO, QR menu, order manager, kitchen board, bill panel, and reports. Legacy rows with empty French values render English without another migration.
- Added full menu-item metrics to Reports: units sold, paid-order count, and revenue for every sold item, with links to sort by best/lowest revenue, most/least ordered, or name. The range selector preserves the active sort.
- Added tests for French fallback in menu/modifier schemas, the shared localized helper, report sort parsing, and item-metric sorting/order counts. Current tree: 33 files / 254 tests.
- Full local checks pass: `npm run lint`, `npm run typecheck`, `npm test -- --run`, `npm run build`. Manual Supabase SQL, browser/PWA, and production config items remain unchanged.

### 2026-11-27 — Configurable hours, closed days, and guest map link

- Added migration `0013_opening_hours_and_closures.sql`: per-restaurant weekly service windows, date-specific closures, staff RLS/grants, and service-role-only RPCs that constrain both availability and confirmed bookings to published hours and open dates. Existing restaurants get the legacy 10:00–22:00 window until an owner saves new hours.
- Owner/manager settings now include a weekly hours grid and a closed-day list. A closure blocks the date even when its reason is left blank; the reason is only guest-facing copy. Saving revalidates the public restaurant pages.
- The guest booking picker marks closed days and explains closures; `/r/[slug]`, `/r/[slug]/book`, and `/r/[slug]/[table]` show only today's hours plus the restaurant address as a Google Maps link.
- Extended EN/FR catalogs with hours/closure/map copy and kept key parity. Added tests for weekday mapping, day schedules, blank-reason closures, 90-minute booking fit, Maps links, form parsing, and backward-compatible availability responses.
- Confirmed the optional French category input no longer has a `required` attribute in `menu-manager.tsx` (removed in `7bfae62`); all French menu fields are optional client-side and fall back to English at save time.
- A production `next start` smoke check returned 200 for `/r/demo-bistro`, `/r/demo-bistro/book`, and `/r/demo-bistro/t1`; the table page HTML contained both today's-hours copy and a Google Maps link. Manual verification still owed: apply `0013` after `0011`/`0012`, then re-run the booking and two-tenant RLS checks. Full local checks pass: `npm run lint`, `npm run typecheck`, `npm test -- --run` (34 files, 263 tests), `npm run build`.

### 2026-11-27 — Restaurant default tax and default-on modifiers

- Added migrations `0014_default_tax_rate_with_item_override.sql` and `0015_default_modifiers.sql`. The restaurant default is stored in basis points but entered as a percentage (5% by default); `menu_items.tax_rate_bps` is now an optional override, and explicit `0%` overrides survive the backfill.
- Staff and QR order creation re-read the tenant's menu and resolve tax server-side as `item.tax_rate_bps ?? restaurant.default_tax_rate_bps`. No client-supplied rate is accepted. Per-line rounding and the historical `orders.tax_cents` snapshot are unchanged, so reports and POS exports do not recompute old orders.
- Menu modifiers now support `is_default` and `remove_delta_cents`. Default-on ingredients such as bacon, cheese, or tomatoes start selected and apply a non-positive delta only when the guest opts out; regular add-ons keep the existing positive `price_delta_cents` behavior. The applied delta is resolved from tenant rows before pricing and snapshotted into each order line.
- Replay completeness checks now treat the submitted modifier count as a minimum because default-on removals add server-resolved rows that were not in the client's ID list.
- Updated settings and menu forms, public/staff DTOs, seed data, EN/FR copy, schema/repository/action wiring, and tests for percentage parsing, null tax inheritance, explicit `0%`, default-on resolution, and applied-delta snapshots. Current tree: 34 files / 275 tests.
- Full local checks pass: `npm run lint`, `npm run typecheck`, `npm test -- --run`, `npm run build`. Supabase migration application and the manual tax/modifier browser checks in `docs/verification-checklist.md` are still owed.

### 2026-11-28 — Inclusive closure date ranges

- Added `supabase/migrations/0021_closure_date_ranges.sql`: existing dated closures are backfilled into canonical inclusive `starts_on`/`ends_on` rows, and both 0013 service-role booking RPCs now check every date in a range. A tenant-scoped GiST exclusion constraint rejects overlapping ranges; the migration is guarded for re-runs and documents the data-destructive rollback.
- Owner/manager settings now take start and end dates, show single days or ranges in the list, and map both unique and exclusion violations to the duplicate-range error. Guest schedule reads fetch rows overlapping the booking window.
- Updated EN/FR settings copy and tests for an inclusive multi-day closure (start, middle, end blocked; next day open), valid ranges, inverted ranges, and the 30-day maximum. Manual Supabase and browser checks remain owed.
