# Platoric — Technical Design

Last updated: 2026-11-27

Visual index: [`docs/ecosystem.md`](./ecosystem.md) — Mermaid diagrams for the system, tenant resolution flow, data model, roadmap, and product surface. Product scope and pricing: [`docs/product-strategy.md`](./product-strategy.md).

## 1. Product context

Platoric is a multi-tenant SaaS for restaurants. Each restaurant is an isolated tenant. The first release targets **Canada**, with **English and French** UI and **CAD** currency. Staff use the app on low-cost tablets and phones; customers can scan a table QR code to browse a localized menu and place an order, then **pay at the counter**.

### MVP goals

- One web app that works on desktop, tablet, and phone browsers.
- Staff can take dine-in and takeout orders and move them through a kitchen workflow.
- Customers can scan a table QR code, browse the menu, and place an order (no online payment in the MVP).
- Menus, basic inventory, tables, and reservations are manageable without spreadsheets.
- Owners can invite staff with simple roles; PIN quick sign-in on shared tablets is deferred.
- Basic loyalty points, counter cash/Interac recording, and daily reporting; the Stripe adapter exists but card checkout is deferred.
- Offline-tolerant: cache reads and queue order creation when the connection drops; other queued mutations are deferred.
- Simple enough for non-technical staff; a short training guide is still to be written.

### Non-goals for the MVP

- Full offline POS that runs indefinitely without a connection.
- Recipe-level ingredient costing and automated purchasing.
- Advanced loyalty tiers, campaigns, or marketing automation.
- Payroll, accounting integrations, or multi-currency.
- Native iOS/Android apps.
- Online card payment inside the customer QR flow (deferred; pay at counter).

## 2. Architecture

```
┌─────────────────────────────────────────────────────────────┐
│ Browser (desktop / tablet / phone)                          │
│  Next.js App Router UI  ·  TanStack Query  ·  Dexie outbox  │
│  Service worker: app shell + offline fallback               │
└───────────────▲───────────────────────────┬─────────────────┘
                │ HTTPS / RSC / Server Actions│
┌───────────────┴───────────────────────────▼─────────────────┐
│ Next.js on Vercel                                           │
│  Server Components · Server Actions · Route Handlers        │
│  Supabase SSR client (cookie session) · Stripe adapter      │
└───────────────▲───────────────────────────┬─────────────────┘
                │ PostgREST / Realtime        │
┌───────────────┴───────────────────────────▼─────────────────┐
│ Supabase                                                    │
│  Postgres + RLS · Auth · Realtime · Storage                 │
└─────────────────────────────────────────────────────────────┘
```

### Stack decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Framework | Next.js 16 App Router | One codebase for server-rendered pages, server actions, and a PWA-friendly client; fast to ship. |
| Language | TypeScript strict | Safer refactors across a multi-tenant schema. |
| Database | Supabase Postgres | Managed Postgres with row-level security, auth, and realtime built in; low starting cost. |
| Multi-tenancy | Shared schema + `restaurant_id` + RLS | Simple to operate and migrate; strong isolation enforced in the database. |
| Auth | Supabase Auth (email + password) | No custom password handling; sessions via secure cookies with `@supabase/ssr`. |
| Client data | TanStack Query | Caching, optimistic updates, and retry behavior that pairs with an offline outbox. |
| Offline | Service worker + Dexie outbox | Meets the "keep taking orders" need without building a full sync engine. |
| i18n | next-intl, cookie-based locale | Bilingual UI without locale-prefixed URLs; public QR menu can still choose a language. |
| Payments | Cash + Stripe, behind an adapter | Stripe covers cards and Interac in Canada; adapter keeps a local gateway possible later. |
| UI | Tailwind v4 + in-repo primitives | Touch-friendly, consistent, no heavy component library lock-in. |
| Hosting | Vercel + Supabase Cloud | Managed deployments and backups; minimal ops for a lean team. |

### Why cookie-based locale instead of `/[locale]`

The app is an operational dashboard, not an SEO surface. Cookie-based locale keeps every route path stable (important for QR links and bookmarks), avoids locale-prefixed redirects in the proxy, and still lets next-intl translate server and client components. The public QR page reads the same cookie and defaults to English.

### Database alternatives considered

Supabase was compared against other managed databases and BaaS options before committing. The criteria: Postgres (for RLS and reporting), built-in auth, realtime, offline-sync compatibility, Canadian data residency, and low ops cost for a small team.

| Option | Engine | Auth | RLS / tenancy | Realtime | Offline sync | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| **Supabase** | Postgres | Built in | Native RLS | Built in | Via PowerSync/Electric | **Chosen** — best all-in-one for the MVP |
| Neon | Postgres | No | Native RLS | No | Via PowerSync/Electric | Strongest "own the stack" fallback; pair with Better Auth/Clerk + Drizzle |
| Nhost | Postgres | Built in | Hasura permissions + RLS | GraphQL subscriptions | No | Closest Supabase alternative; smaller ecosystem |
| Appwrite | MariaDB | Built in | Collection permissions | Built in | No | Not Postgres; loses RLS and SQL reporting |
| PocketBase | SQLite | Built in | Access rules (app-level) | Built in | No | Great for one restaurant; weak for pooled SaaS |
| Turso | libSQL/SQLite | No | Database-per-tenant silo | No | Embedded replicas | Fits a silo model; loses cross-tenant reporting |
| PlanetScale | MySQL | No | App-level only | No | No | No RLS; tenant filtering becomes application code |
| Firebase | Firestore (NoSQL) | Built in | Security rules | Built in | Built-in SDK | Wrong model for relational orders and reporting |
| AWS Aurora / Cloud SQL | Postgres/MySQL | Separate (Cognito/IAM) | RLS if Postgres | No | No | Graduation path for scale/enterprise; high ops burden |
| Self-hosted Supabase | Postgres | Built in | Native RLS | Built in | Via PowerSync/Electric | Same stack without vendor; you run Docker and upgrades |

**Decision:** keep Supabase for the MVP. One project pools all restaurants, so cost tracks data volume rather than tenant count; the free tier covers the pilot and Pro is roughly the price of one small subscription per month.

**Escape hatch:** the schema and RLS policies are plain Postgres and survive any provider change. If Supabase pricing, residency, or lock-in becomes a problem, the migration is Neon (or Aurora) plus a replacement for auth and session handling. Only `src/lib/supabase/*`, `src/proxy.ts`, and the auth actions are provider-specific. Moving to MySQL or NoSQL would mean re-implementing tenancy in the application layer and losing RLS — treated as a regression, not an option.

**Offline is a separate layer.** PowerSync (Postgres ↔ device SQLite with per-tenant sync rules) or ElectricSQL can sit in front of Supabase, Neon, or Aurora. Dexie remains the local cache and outbox; a sync engine is only needed if offline ordering becomes a core differentiator.

### Commercial multi-tenant model

The product is meant to be sold to many restaurants, so tenancy is first-class rather than a single-restaurant deployment.

**Chosen pattern: pooled multi-tenancy with RLS, silo-ready.** All tenants share one database and schema, with `restaurant_id` on every tenant table and RLS as the enforcement boundary (AWS SaaS Lens calls this the *pool* model). It is the cheapest to operate and migrate and comfortably handles thousands of restaurants. *Bridge* (schema per tenant) and *silo* (database per tenant) remain options for chains or compliance-sensitive customers; they are not built now.

**Request flow.** Every request resolves a tenant context, then passes it explicitly through the data layer:

```
Request → tenant resolver → tenant context (restaurantId, userId, role)
        → module service → repository(tenantId) → Postgres RLS
```

- The tenant always comes from the session or the public slug, never from a client-supplied `restaurant_id`. The orders client now receives a sticky `restaurantId` from the server page (`session.restaurant.id`) instead of inferring it from cached rows or a client action.
- Repository functions require a tenant argument, so forgetting it is a type error.
- RLS is the backstop for direct PostgREST calls, future mobile clients, and application mistakes.

**Selling layer (planned, not built in the current tree).** Plans and entitlements are modelled per restaurant, not hardcoded: `restaurant_subscriptions` (plan, status, trial dates, Stripe IDs), an entitlements module (`can(restaurantId, "multi_location")`, seat/usage quotas), and a lifecycle of trial → active → past_due → suspended (read-only) → cancelled (export window, then cascade delete). Stripe would handle CAD billing and GST/QST via Stripe Tax; webhooks would update the subscription row. The static module registry is role gating only, not billing enforcement.

**Routing.** The MVP uses one app domain with the active restaurant stored in an `HttpOnly` cookie validated against `memberships`; public menus use `/r/[slug]/[table]`. Custom domains (`menu.chezmarie.ca`) come later via a `domains` table and the host's domain API.

**Tenant switching implemented 2026-11-27.** The resolver validates an `HttpOnly` cookie against live memberships in `src/lib/auth/tenant.ts`; the header switcher sets it through a membership-checked server action, and `/onboarding` adds another restaurant. RLS remains the enforcement backstop.

**Remaining before onboarding multiple paying restaurants:**

- Confirm the 0003 composite FKs and run the two-tenant RLS isolation test.
- Build the subscription/entitlement selling layer above; the static module registry is not billing enforcement.
- Build per-tenant export/deletion for PIPEDA requests.

Staff invitations and per-restaurant order numbers are already implemented; composite FKs are prepared in 0003 and need final confirmation.

## 3. Multi-tenancy and security

### Tenant isolation

Every tenant-owned table carries `restaurant_id`. RLS policies call two `SECURITY DEFINER` helpers:

- `is_member(restaurant_id)` — the current `auth.uid()` has an active membership.
- `has_role(restaurant_id, roles[])` — the current user has one of the allowed roles.

Policies are deny-by-default: no policy means no access. The service role bypasses RLS and is used only in server-side onboarding and controlled public flows.

### Roles

| Role | Typical access |
| --- | --- |
| Owner | Everything, including restaurant settings, staff, reports, inventory, and payment integrations. |
| Manager | Operations, menu, inventory, reports, and read-only payment status. |
| Server | Orders, tables, reservations, customer lookup; no financial reports or inventory. |
| Cashier | Orders, payments, receipts, customer lookup; no financial reports or inventory. |
| Kitchen | Kitchen display only; no dashboard, orders list, reports, or inventory. |

Role checks exist in the UI for clarity and are re-checked in every Server Action and Route Handler. The UI is never the security boundary. `canViewReports` and `canManageInventory` allow owner/manager only; `modulesForRole("kitchen")` returns just `kitchen`, page gates return 404 elsewhere, and `landingPathForRole` sends kitchen staff straight to `/kitchen` after sign-in. The dashboard conditionally renders revenue, low-stock, recent orders, and quick-action links from those same helpers.

### Module registry

`src/lib/modules/registry.ts` is the single list of product modules (id, route, nav label, group, allowed roles, phase). `src/lib/modules/access.ts` answers `canAccessModule(role, moduleId, enabledIds?)` and `modulesForRole(role, enabledIds?)`. The app shell builds the sidebar and mobile nav from that list, and `ModulePlaceholder` gates each placeholder page server-side.

This is intentionally the simplest version: all current modules are enabled by default and there is no `restaurant_modules` table yet. The optional `enabledIds` argument is the seam for future per-tenant switches and plan entitlements — pass rows from a database table into the same helpers without changing callers. Core modules such as the dashboard cannot be disabled. Authenticated features call `canAccessModule` inside their Server Actions as well as on the page; hiding the nav link is not authorization. Public Route Handlers use a different boundary: published slug + table token validation and a service-role write, never a module cookie. The menu, inventory, and settings modules are the first examples: their actions recheck module access and their own permission helpers (`canEditMenu`, `canManageInventory`, `canManageRestaurant` for inventory deletes and settings), and their repositories take an explicit tenant id from the active session.

**Module gating is defense-in-depth, not the authorization boundary.** Pages call `notFound()` when a module is disabled or the role lacks access, and Route Handlers return a JSON 404; `src/app/(app)/not-found.tsx` reuses `ModuleLocked` so the page's 404 body still reads as a locked module. The authoritative checks remain the Server Action/Route Handler role checks, explicit tenant ids in repositories, RLS, and the trusted RPCs in migration 0008. Never substitute a module flag for a write permission check.

### Shared tablets

Staff sign in with email/password on shared devices. A short PIN quick-unlock is designed for Phase 4 but is not built: there is no PIN UI, hashing action, RPC, or PIN-specific rate limit. The nullable `memberships.pin_hash` column remains reserved for that future convenience unlock; it would be a session shortcut, never a replacement for authentication.

### Public QR access

Anonymous visitors may read a published restaurant (`restaurants.is_published = true`) and its active menu categories and items. The QR page uses the **service role** for those reads so the browser never needs anon `SELECT` on base tables (which would expose every QR token and contact detail); published status, slug, and a live table token (`status != 'inactive'`) are still checked.

Anonymous ordering does **not** insert directly into `orders`. `POST /api/public/orders` now requires a present `Origin` matching the request host; browser GETs may omit `Origin`, so reads reject only an explicitly foreign origin. The rate-limit key comes from `src/lib/orders/public-request.ts`: the proxy-written `X-Real-IP` or the nearest trusted `X-Forwarded-For` hop, never a body field. Production fails closed when no IP is attributable, so the edge must overwrite these headers rather than append to client-supplied values. The route re-reads and re-prices menu items from the tenant catalog, checks the active table/live token **before** any replay lookup, and only returns an existing order when `src/lib/orders/integrity.ts` confirms the expected item and modifier row counts; cross-tenant or partially written replays are refused. Writes use the service role with `order_type = 'qr'` / `status = 'placed'`. Rate limiting prefers Upstash Redis REST when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set, falling back to a per-instance IP bucket. Configure the shared store before multi-instance production. No anonymous INSERT policy was added.

### Payment data

No card numbers or CVCs are stored. Stripe handles card data; we store only a provider reference, amount, method, and status. Counter tender is recorded through `record_cash_payment` with a client-generated payment UUID: the RPC locks the order row, replays only an identical id/method/amount, accumulates completed tender, rejects overpayment, and promotes `served → paid` in one transaction. Generic staff status forms cannot set `paid` directly. Stripe responses map additional statuses (`processing`, `requires_action`, `refunded`, etc.) and caller-supplied idempotency keys are hashed with an operation scope before being sent upstream. Migration 0008 makes payments append-only until a dedicated refund RPC exists. Migration 0020 backfills `payments.table_session_id` from the paid order and adds a trigger so legacy order-level counter payments are still visible on the floor bill; the server repository also accepts order-linked tenders as a fallback.

Owners control per-restaurant integrations in `/settings`: accepted counter methods (`cash`, `interac`, optional `card`) and POS mode (`demo`/`export`). At least one staff-recordable method (`cash` or `interac`) is required because card is not in the counter tender form in this MVP. The Server Action rejects card when `STRIPE_SECRET_KEY` is absent and export mode unless `POS_ADAPTER=export` with `POS_EXPORT_URL`; only configured/unconfigured status reaches the browser. Managers and other roles see read-only status.

### Audit trail

`audit_logs` records order-status transitions from migration 0008 with actor, entity, and metadata; loyalty changes are recorded in `loyalty_transactions`. Tender-specific, staff/role, and settings audit events are still to be wired. Direct writes to audit rows and to protected balance/status columns are revoked.

## 4. Data model

All IDs are UUIDs except where noted. All tenant tables include `restaurant_id` and `created_at`; mutable tables include `updated_at`. `restaurants` also stores owner-managed `payment_methods_enabled` and `pos_mode`; secret values remain only in server environment variables.

### Core

- **profiles** — `id` (= `auth.users.id`), `full_name`, `locale`, timestamps.
- **restaurants** — `id`, `name`, `slug` (unique), `currency` (default `CAD`), `timezone` (default `America/Toronto`), `default_locale`, `address`, `phone`, `default_tax_rate_bps` (basis points, entered as a percentage, default 5%), `is_published`, timestamps.
- **memberships** — `id`, `restaurant_id`, `user_id`, `role`, `pin_hash`, `is_active`, timestamps; unique `(restaurant_id, user_id)`.

### Catalog and stock

- **menu_categories** — `id`, `restaurant_id`, `name_en`, `name_fr`, `sort_order`, `is_active`.
- **menu_items** — `id`, `restaurant_id`, `category_id`, bilingual name/description, `price_cents`, nullable `tax_rate_bps` override, `is_active`, `is_available`, `image_url`, `sort_order`.
- **menu_modifiers** — `id`, `restaurant_id`, `menu_item_id`, bilingual name, `price_delta_cents` for add-ons, `is_default`, `remove_delta_cents` for removable ingredients, `is_active`.
- **inventory_items** — `id`, `restaurant_id`, `name`, `unit`, `quantity`, `low_stock_threshold`, timestamps.

Order creation resolves tax as `menu_items.tax_rate_bps ?? restaurants.default_tax_rate_bps` from server-read rows, so client-supplied rates are never trusted and an explicit `0` override stays tax-free. Modifier selection is also server-resolved: regular add-ons add `price_delta_cents` when selected; default-on ingredients add nothing when kept and apply a non-positive `remove_delta_cents` when omitted. The applied delta is snapshotted into `order_item_modifiers`, while order totals remain snapshots in `orders` for historical reports.

### Service

- **dining_tables** — `id`, `restaurant_id`, `label`, `seats`, `status`, `qr_token` (unique), timestamps.
- **customers** — `id`, `restaurant_id`, `name`, `email`, `phone`, `notes`, `loyalty_points`, timestamps.
- **reservations** — `id`, `restaurant_id`, `table_id`, customer name/phone, `party_size`, `reserved_at`, `duration_minutes`, `status`, `notes`. Guest bookings insert `confirmed` rows with `created_by = null`; `booking_requests` stores the request id for idempotent replay. Public availability is derived from live `dining_tables.status` plus active, overlapping reservations in a service-role RPC.
- **restaurant_closures** — `id`, `restaurant_id`, inclusive `starts_on`/`ends_on`, optional `reason`, timestamps. One canonical row covers a whole closure stretch; a tenant-scoped GiST exclusion constraint rejects overlapping ranges, and both guest booking RPCs check every date in a range.

### Sales

- **orders** — `id` (client-generated UUID for offline dedupe), `restaurant_id`, `order_number` (per-restaurant display sequence), `table_id`, `customer_id`, `order_type` (`dine_in` / `takeout` / `qr`), `status`, money totals in cents, `notes`, `customer_name` / `customer_email` / `customer_phone` (required on public QR orders, shown to staff and KDS; no outbound email in MVP), `created_by`, `client_created_at`, timestamps.
- **order_items** — `id`, `restaurant_id` (backfilled by 0003 and now present in the generated `OrderItemRow`), `order_id`, `menu_item_id`, name snapshot (EN/FR), `unit_price_cents`, `quantity`, `notes`, `line_total_cents`. KDS, reports, POS export, and realtime filter on the tenant column directly.
- **payments** — `id`, `restaurant_id`, `order_id`, `method` (`cash` / `card` / `interac` / `other`), `amount_cents`, `status`, `provider_ref`, `created_by`, timestamps.
- **loyalty_transactions** — `id`, `restaurant_id`, `customer_id`, `order_id`, `points_delta`, `reason`, timestamps.

### Platform

- **audit_logs** — `id`, `restaurant_id`, `actor_id`, `action`, `entity`, `entity_id`, `metadata` (jsonb), `created_at`.

### Order status flow

```
draft → placed → preparing → ready → served → paid
                 └──────────────→ cancelled
```

QR orders enter at `placed`. Kitchen sees `placed` and `preparing`; servers hand off at `ready → served`, and cashiers take payment on `served` orders.

The state machine and its role matrix are implemented twice: `src/lib/orders/permissions.ts` drives UI/action checks (composed with `src/lib/kitchen/schemas.ts` for KDS buttons) and `update_order_status` in migration 0008 performs the authoritative row-locked write. **These must stay aligned whenever a transition or role changes** — the TypeScript helpers only hide buttons; the RPC is the boundary. The RPC re-checks the active membership and current status, requires completed tender for `served → paid`, and writes an audit row. Cancellation is owner/manager only and terminal states cannot be changed.

## 5. Authentication and onboarding

1. `/signup` collects restaurant name, slug, owner name, email, password. `signUpAction` calls `supabase.auth.signUp` with the pending restaurant details in `user_metadata`; it does **not** auto-confirm the address.
2. If the project requires confirmation, the form shows a "check your email" state and the restaurant is created on the first confirmed sign-in. If confirmation is disabled, Supabase returns a session and onboarding continues inline.
3. `/login` uses email/password; `signInAction` creates the restaurant, profile, and owner membership from the pending metadata with the service-role client, clears those pending values, and sets the active-restaurant cookie. `/onboarding` is the fallback if creation fails.
4. `(app)/layout.tsx` calls `requireSession()`; users without an active membership are sent to `/onboarding`.
5. `/onboarding` lets a signed-in user create a restaurant (owner).
6. `/auth/callback` supports email confirmation and future OAuth providers. It uses the staff portal origin from `src/lib/app-url.ts`; `NEXT_PUBLIC_PORTAL_URL` wins when set, otherwise `NEXT_PUBLIC_APP_URL` is used. In production a configured origin is required and the request origin is never trusted.
7. Staff invitation acceptance also requires a confirmed email and runs through the `accept_staff_invitation` RPC.

Server Actions re-read the session before every mutation. The proxy refreshes Supabase cookies so sessions stay valid across server renders.

## 6. Offline strategy

**Chosen level:** cached reads + queued writes. Not a full offline POS.

### Read cache

- The service worker caches the app shell, static assets, and an `/offline` fallback page.
- TanStack Query keeps menu/table data in memory; Dexie can persist menu snapshots per restaurant for cold starts (Phase 3).
- Navigation while offline falls back to the cached shell and shows an offline banner.

### Write queue (outbox)

- Currently queued in Dexie: create order (staff and QR). Add item, update status, and offline create reservation are future outbox operations; each needs an idempotent server replay path first. The online guest booking path already has idempotent replay through `booking_requests`, but it is not queued offline. Queued operations carry:
  - client-generated UUID,
  - operation type,
  - payload,
  - `restaurant_id`,
  - `created_at`,
  - `attempts`,
  - `last_error`.
- A sync worker drains the outbox when online:
  - sends operations sequentially,
  - relies on idempotent server handlers keyed by client UUID,
  - removes successful entries,
  - retries with backoff,
  - surfaces failures in the UI instead of silently dropping them.
- Server-side dedupe: `orders.id` is the client UUID; `INSERT ... ON CONFLICT DO NOTHING` makes retries safe. Both staff and QR replays now verify complete item/modifier rows before returning success, so a partially written order is refused instead of replayed as an empty ticket. Cash payments use the same UUID idempotency pattern with accumulated tender.

### Conflict policy

- Orders are append-mostly; the server is authoritative for status transitions.
- If a future queued status update conflicts with a newer server status, the server wins and the client shows a notice.
- Inventory decrements are applied server-side in a transaction, not from stale client values.

## 7. Internationalization

- Locales: `en`, `fr`; default `en`.
- Locale stored in the `NEXT_LOCALE` cookie; switched via a Server Action that sets the cookie, syncs `profiles.locale` for signed-in users, and revalidates the layout. Authenticated users change it on `/profile`; the public QR menu keeps its own toggle.
- UI strings live in `src/messages/{en,fr}.json`.
- Menu content is bilingual in the database (`name_en`, `name_fr`, `description_en`, `description_fr`).
- Currency and dates use `Intl` with `en-CA` / `fr-CA` and `CAD`.
- The public QR menu respects the cookie, with a language toggle.

## 8. Payments

- **Cash:** staff records amount and method with a client-generated payment UUID; completed tender accumulates and the order is marked paid only when it covers the total.
- **Stripe:** PaymentIntents or Terminal depending on hardware; Interac debit is supported in Canada.
- **Adapter interface:** `createPayment`, `refund`, `getStatus`, so a local gateway can be added without rewriting order code.
- No card data touches our database or logs.
- Receipts: QR-sheet printing is implemented; browser print CSS for order/payment receipts is planned, with an ESC/POS bridge later if needed.

## 9. Performance and low-cost hardware

- Server-rendered pages with small client bundles; icons via `lucide-react`.
- Touch targets at least 44px; high-contrast palette; large primary actions.
- Avoid heavy chart libraries in the MVP; use simple tables and summary cards.
- Reference-device testing on a mid-range Android tablet and a 5-year-old laptop is part of the manual checklist; it is not completed.
- PWA install prompt and standalone display for tablets.

## 10. Testing and observability

- **Unit:** Vitest for money formatting, bill-split math, floor geometry/clamping/chairs, session schemas, role/permission helpers, module and message parity, slug generation, outbox reducers, app-origin resolution, public-request origin/IP rules, async server-client RPC calls, reservation overlaps, opening hours/inclusive closure ranges and Maps links, guest contact validation, payment settings, Stripe state/key safety, and POS export idempotency. The current tree has 42 test files / 324 tests; `tests/stubs/server-only.ts` is aliased in `vitest.config.ts` so server-only modules remain testable.
- **E2E (Phase 3+):** Playwright for signup → menu → order → payment and QR ordering is planned; no config or tests exist yet.
- **CI:** GitHub Actions running lint, typecheck, unit tests, and build. All four pass on this working tree (`npm test -- --run`).
- **Errors:** Sentry is planned for pilot hardening; no SDK is integrated.
- **Database:** RLS tests with two tenants to prove isolation via `supabase/tests/two_tenant_rls.sql`; still a manual step, not run in this pass.

## 11. Deployment and environments

| Environment | Purpose |
| --- | --- |
| Local | Next.js dev + a Supabase project (or local Supabase CLI later) |
| Preview | Vercel preview per PR, pointed at a staging Supabase project |
| Production | Vercel production or the Node 22 Docker image + Supabase production |

- Secrets live in Vercel/Supabase environment settings or runtime container env files, never in git. The Docker image uses Next.js standalone output and passes only `NEXT_PUBLIC_*` values as build arguments. The root `app.sh` launcher (with a PowerShell `./app` alias) wraps local, Dockerized dev, and production workflows; see [`docker.md`](docker.md).
- `NEXT_PUBLIC_APP_URL` is required in production for public QR URLs; `NEXT_PUBLIC_PORTAL_URL` is required there for a separate staff portal and is preferred for invite, signup, and auth-callback URLs. `src/lib/app-url.ts` rejects request-derived origins. With `NEXT_PUBLIC_PORTAL_URL` set, `src/proxy.ts` redirects staff routes away from the public domain. The edge must overwrite client-supplied IP headers before QR writes will be accepted.
- Migrations are versioned SQL files in `supabase/migrations/`; most 0003–0009 objects are present in the current project, but confirm the 0003 composite FKs and 0006 realtime publication, then run the two-tenant RLS script before pilot.
- Backups: Supabase daily backups on paid plans; document a restore drill.

## 12. Decision log

| # | Decision | Status |
| --- | --- | --- |
| 1 | Next.js 16 + Supabase + Vercel | Accepted |
| 2 | Shared schema multi-tenancy with RLS | Accepted |
| 3 | Cookie-based locale (no `/[locale]` prefix) | Accepted |
| 4 | Staff + customer QR ordering; pay at counter in MVP | Accepted |
| 5 | Cached reads + queued writes, not full offline POS | Accepted |
| 6 | Cash + Stripe behind an adapter | Accepted |
| 7 | Disable Next.js `cacheComponents` for the dashboard | Accepted — simpler dynamic auth/data reads; offline handled by Dexie, not Next cache |
| 8 | Email/password auth; PIN unlock deferred | Accepted — no PIN UI, action, RPC, or rate limit is built |
| 9 | Pooled multi-tenancy with RLS, silo-ready tenant boundary | Accepted |
| 10 | Keep Supabase for the MVP; Neon/Aurora is the escape hatch | Accepted — revisit if pricing, residency, or lock-in changes |
| 11 | Single-plan floor layout + table sessions (seat counts, occupancy, running bills, checkout-chosen splits) | Implemented — Phase 6, committed in `e72ec66` |
| 12 | Affordable restaurant positioning; build/defer/partner split from the all-in-one benchmark | Accepted — see `product-strategy.md` |
| 13 | "Keep your POS" wedge with a common `PosAdapter` interface; no rip-and-replace | Accepted |
| 14 | Server-side entitlements so restaurants pick only the modules they pay for | Accepted — implement before selling add-ons |
| 15 | Buy/partner for payments, SMS, delivery, and AI phone; never own logistics or telecom | Accepted |
| 16 | Static module registry with role gating now; per-tenant module switches later | Accepted — keep the first version simple |
| 17 | Public QR writes go through a service-role Route Handler with published-slug/token checks and idempotent client UUIDs; no anonymous INSERT policy | Accepted — Upstash shared limiter required for production writes; reads may use an in-memory fallback |
| 18 | Composite FKs including `restaurant_id` and per-restaurant order counters | Accepted — objects present in the current project; confirm 0003 constraints before pilot |
| 19 | Canonical public/portal origin helpers; `NEXT_PUBLIC_APP_URL` required in production for QR URLs, `NEXT_PUBLIC_PORTAL_URL` preferred for staff URLs | Accepted — request-derived origins are a local-development fallback |
| 25 | Public promotion domain separated from staff portal by `NEXT_PUBLIC_PORTAL_URL` host gating | Accepted — unset `NEXT_PUBLIC_PORTAL_URL` preserves single-domain/local deployments |
| 20 | Disabled or forbidden modules return 404; module gating is defense-in-depth, not the authorization boundary | Accepted — Server Actions, RLS, and RPCs are authoritative |
| 21 | Trusted Postgres RPCs with trigger guards and audit rows for invite acceptance, loyalty, and order status; payments append-only | Accepted — 0008 objects present in the current project; verify flows during pilot checks |
| 22 | Reservation overlap exclusion constraint using an immutable UTC expression; fail the migration on legacy conflicts; stable tenant-scoped KDS realtime filter | Accepted — 0008 applied manually; verify the constraint and KDS feed during pilot checks |
| 23 | Public QR orders collect name, email, and phone and show them to staff/KDS; no outbound email in MVP | Accepted — restaurants need contact details to follow up |
| 24 | Reports and inventory owner/manager only; kitchen staff get a single-screen module set and sign-in redirect | Accepted — staff must not see financial reports or adjust inventory |
| 25 | Owner-only per-restaurant payment method/POS controls; Stripe keys and export URL stay in server env and are shown only as status | Accepted — integrations must be manageable without exposing secrets |

## 13. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Scope creep from QR ordering | Pay-at-counter, no online payment, simple session dedupe. |
| Offline conflicts | Client UUIDs, idempotent inserts, server-authoritative status. |
| RLS mistakes leaking tenant data | Helper functions, deny-by-default policies, two-tenant tests, tenant-scoped RPCs and realtime filters. |
| RPC/client state-machine drift | Keep `update_order_status` in migration 0008 aligned with `src/lib/orders/permissions.ts` and `src/lib/kitchen/schemas.ts`; the RPC is authoritative. |
| Forged Origin/Host headers on public or token-bearing URLs | Same-origin and same-scheme checks on writes, optional `TRUSTED_HOSTS` allowlist, canonical app origin in production, proxy headers trusted only when explicitly configured, and fail-closed write rate limiting. |
| Partial replay accepted as success | Server fingerprint written only after all item/modifier rows exist; replay fails closed unless the fingerprint matches. |
| 0008 not applied | Manual SQL editor step; invite acceptance, loyalty adjustments, order-status and cash-payment RPCs stay unavailable until then. |
| 0009 not applied | QR contact fields and owner payment controls cannot persist; apply it after 0008. |
| 0010 not verified | Guest booking availability/create RPCs and the idempotency ledger stay unavailable if absent; objects were seen in the live project but still need pilot verification. |
| 0011/0012 not applied | Floor layout, sessions, splits, status reconciliation, and Realtime updates stay unavailable; apply both before `/floor-plan` and `/floor` pilot checks. |
| 0013 not applied | Hours and closure ranges cannot be saved, and guest bookings keep the legacy hard-coded 10:00–21:30 slots; apply after 0010–0012 before hours pilot checks. |
| 0014–0018 not applied | Default tax, removable modifiers, internal-RPC hardening, tax backfill marker, and replay fingerprints stay unavailable; apply in order before pilot writes. |
| Secret leakage in integration UI | Only configured/unconfigured booleans cross the boundary; action validation re-checks env on the server. |
| Service-role key exposure | Server-only module, never imported into client code, env-scoped. |
| Staff struggle with technology | Role-based simplified UI, large touch targets, one-page guides. |
| Stripe unavailable for some owners | Cash-first flow; adapter leaves room for another gateway. |
| Free-tier limits during pilot | Monitor usage; upgrade Supabase/Vercel before onboarding multiple restaurants. |
| Pooled schema grows with many tenants | Tenant-leading indexes, plan quotas/rate limits, per-tenant export; promote large or compliance-sensitive customers to a silo. |
| Stale active-restaurant cookie after role or membership changes | Cookie is validated against live memberships on every request; changes take effect on next reload. |
| All-in-one feature list overwhelms the 12-week plan | Product-strategy tiers, explicit anti-goals, and gated modules; validate with pilots before expanding. |
| POS integrations multiply support burden | One `PosAdapter` interface; build a connector only when 2+ pilots use that POS. |
| Low monthly price cannot cover support | Validate pricing with 10 interviews and 2 pilots; raise the floor or price per location if margins fail. |
| Hidden nav link mistaken for authorization | Module gating is defense-in-depth: pages/API routes return 404, and Server Actions, RLS, and RPCs still enforce role and tenant checks. |

## 14. Roadmap

| Phase | Weeks | Deliverables |
| --- | --- | --- |
| 1. Foundation | 1–2 | Repo, config, i18n, Supabase clients, schema + RLS, auth, onboarding, app shell, PWA shell, docs |
| 2. Menu, inventory, settings | 3–4 | Menu/category/modifier CRUD, bilingual content, stock counts, low-stock alerts, public QR menu, restaurant settings |
| 3. Orders, tables, reservations, offline | 5–7 | Staff and QR ordering, kitchen display (Realtime), table assignment, reservations, Dexie outbox + sync, offline testing |
| 4. Payments, loyalty, staff, reports | 8–10 | Cash/Interac counter payments, Stripe adapter, loyalty points, roles + invitations, daily sales/top items/low stock reports; PIN login deferred |
| 5. Hardening and pilot | 11–12 | Cheap-tablet testing, receipt printing, EN/FR review, training guides, deploy, single-restaurant pilot — browser/pilot checks still outstanding |
| 6. Floor plan & table service | — | One seat-count floor plan per restaurant, table sessions, live occupancy, running bills, checkout-chosen splits, merge/transfer, admin-only layout editor |

As of 2026-11-27, Phases 1–6 are implemented and committed: staff order intake, anonymous QR ordering and guest booking, table management with printable QR sheets, payments, loyalty, invitations, reservations, reports, KDS, the Dexie v2 outbox, and the live floor with bill splits and editable seat counts. Phase 6 landed in `e72ec66` and `3e244d1`; optional French menu copy and item reports landed in `7bfae62`, and the current tree adds configurable hours and inclusive closure ranges. Remaining pilot work is SQL verification, browser/PWA checks, and production config; PIN sign-in, order receipts, training guides, end-to-end Stripe checkout, Playwright/Sentry, and the commercial subscription layer are deferred. Migrations 0008–0010 are confirmed present; 0011/0012 add floor sessions and realtime, 0013 adds hours/closures with hours-aware booking RPCs, 0014/0015 add default tax and removable modifiers, 0016–0018 harden internal RPCs, the tax backfill, and replay verification, 0019 requires occupied tables for dine-in, 0020 links counter payments to table sessions, and 0021 stores inclusive closure ranges with an overlap guard. All of 0011–0021 still need manual application. Confirm 0003/0006 and run the two-tenant RLS script. Lint, typecheck, 42 test files / 324 tests, and build pass on the current local tree.

Phase scope follows the tiers in `product-strategy.md`: the 12-week plan is the narrow wedge (orders, QR, menu, tables, KDS, offline, EN/FR, CAD). Delivery, AI phone, gift cards, SMS marketing, and a website builder are add-ons or partners, not MVP deliverables.

Next design candidates, ranked by pilot value and fit with the current boundaries: guest waiter call and bill request from the QR shell; KDS station routing, timers, recall, and ready handoff back to `/floor`; receipts and end-of-day closeout for counter cash/Interac; waitlist and booking reminders with one-tap cancel/confirm; guest profiles/preferences; menu 86ing and allergen flags; POS adapters driven by an event outbox; and plans/entitlements above the role-only module registry. Keep payments online-only and tenant-scoped RPCs authoritative as these are added.

## 15. Implemented — floor plan and table service

Captured 2026-11-27 and implemented in Phase 6. This section is the design record; `docs/verification-checklist.md` lists the manual checks still required before pilot traffic.

**Decided 2026-11-27:** seat counts only (no individual chairs), one floor plan per restaurant, the server chooses the bill-split mode at checkout, and splits stay editable with an audit trail after a partial payment.

### Goals

- Draw one restaurant layout per restaurant (optional sections) with tables; chairs are drawn from each table's seat count.
- Show which tables are free, seated, reserved, or inactive, updating in real time.
- Track the open visit per table: party size, orders placed, running bill, and payments.
- Restrict layout editing and bill/overview visibility to owner/manager ("admin") roles.

### Data model

| Table | Key fields | Notes |
| --- | --- | --- |
| `floor_plans` | `restaurant_id`, `name`, `width`, `height`, `grid_size`, `is_active` | Exactly one per restaurant for now (`unique (restaurant_id)`); drop the constraint later for multi-floor. Coordinates are plan units. |
| `floor_sections` | `floor_plan_id`, `restaurant_id`, `name`, `color`, `sort_order` | Optional zones such as patio or bar. |
| `dining_tables` (extend) | `floor_plan_id`, `section_id`, `x`, `y`, `width`, `height`, `shape`, `rotation`, `is_active` | Existing `label`, `seats`, and `qr_token` remain. `seats` drives how many chairs are drawn. |
| `table_sessions` | `restaurant_id`, `table_id`, `party_size`, `status` (open/closed/merged), `opened_at`, `closed_at`, `opened_by`, `customer_id`, `merged_into` | The visit. One open session per table. |
| `orders` (extend) | `table_session_id` | Groups multiple orders (drinks, mains, dessert) into one visit. |
| `reservations` (extend) | `table_session_id` | Set when a reservation is seated. |

**A dine-in table must be occupied first.** Both the staff action and the public QR route re-read `dining_tables.status` before insert; migration 0019 adds a database trigger so a direct PostgREST write or a check/insert race cannot bypass it. Staff forms only offer occupied, active tables and takeout never writes `table_id`. Replays of already-completed orders are exempt because they are not new tickets.

**Orders can precede a table session.** Occupancy and `table_sessions` are separate state, so an occupied table can still receive an order before a session row exists. When that table is seated (from Floor or a reservation), a service-role step adopts active, sessionless orders created since the table's last closed session. The live floor also runs a one-time reconciliation on mount so visits opened before this logic shipped catch up automatically. Both paths re-read the tenant, table, and open session rather than trusting form data. Any remaining sessionless orders stay visible in the Floor snapshot and can be linked manually from the selected table's session panel.

**Seats, not individual chairs.** v1 stores only `dining_tables.seats` and draws that many chairs around the shape. No `table_seats` table yet; add it only if per-seat ordering or seat-assigned bills become a requirement.

**Status is reconciled into `dining_tables.status`.** Triggers recompute `occupied` from an open session, `reserved` from an in-window reservation, and `available` otherwise; `inactive` stays manual. Keeping the stored column authoritative preserves the 0010 public-availability query, which filters on `status = 'available'`.

**Constraints and indexes.**

- Unique partial index on `table_sessions (table_id) where closed_at is null` — prevents double-seating from two devices.
- Indexes on `(restaurant_id, status)` and `(restaurant_id, opened_at)`; `orders (table_session_id)`.
- Composite FKs `(restaurant_id, table_id)` as with the rest of the schema.

**Bill.** Session total = sum of its orders; paid = sum of completed payments; balance = total − paid. Merge tables, transfer a session, and comps/discounts come after the basics. Expose a `table_bills` view with `security_invoker` so RLS applies, or compute server-side.

**Bill splitting — the server chooses at checkout.** The mode is not fixed when the visit opens; the server picks it when the table is ready to pay:

| Mode | Behaviour |
| --- | --- |
| Even split | Divide the balance by N guests; the remainder goes to the last split. |
| By item | Assign each order item (or quantity) to a split. |
| By guest | Assign items to guest 1…N at checkout. Works with seat counts only — no pre-assigned seats needed. |

Persist splits so receipts and audits are reproducible:

- `bill_splits` — `restaurant_id`, `table_session_id`, `label`, `amount_cents`, `status` (open/paid/void), `created_by`.
- `bill_split_items` — `bill_split_id`, `order_item_id`, `quantity`, `amount_cents`.
- `payments` extended with `table_session_id` and `bill_split_id`, so partial payments attach to a split.

Splits can be recalculated freely until the first payment. After a partial payment, changing the split must keep paid amounts consistent — recompute the open balance and write an audit entry rather than silently rewriting history.

### Permissions

| Capability | Owner | Manager | Server | Cashier | Kitchen |
| --- | --- | --- | --- | --- | --- |
| Edit floor plan | ✅ | ✅ | — | — | — |
| See live floor | ✅ | ✅ | ✅ | ✅ | — |
| Open/close a session | ✅ | ✅ | ✅ | ✅ | — |
| See all bills | ✅ | ✅ | own tables | payment only | — |
| Revenue reports | ✅ | ✅ | — | — | — |

"Admin only" is interpreted as **owner/manager** for layout editing and all-bill visibility. Servers still need table status to serve, and cashiers need the bill to take payment — hiding those would break service. Confirm before building.

### UX

- **Settings → Floor plan:** drag-and-drop editor (SVG or Konva; dnd-kit for dragging) for a single plan: snap-to-grid, resize/rotate, add tables with seat counts, optional sections, zoom, and print QR codes per table.
- **Floor view:** colour-coded tiles (free / seated / reserved / seated too long), tap a table for session details, orders, bill, and actions (seat, add order, transfer, merge, close, print bill).
- **Realtime:** Supabase Realtime on sessions, orders, and payments, filtered by `restaurant_id` and RLS-aware; polling fallback.

### Offline

- Cache the layout and table list in Dexie (read-only).
- Queue session open/close and orders with client UUIDs; the server is authoritative on conflicts.
- Do not settle payments offline in the first iteration — queue and reconcile when online.

### Rollout

Phase 3 keeps the simple table list and QR tokens. Post-MVP: table sessions + live floor first, then the drag-and-drop editor, then checkout-chosen bill splits plus merge/transfer.

### Resolved decisions

- "Admin only" means owner/manager for layout editing and all bill totals; servers and cashiers see table status and the bills they need to serve or collect.
- Splits stay editable after a partial payment; paid splits are preserved and changes write an audit entry instead of rewriting history.
- Visual sections (patio/bar) are included in the single plan in v1, rendered as optional colour-coded bands.
