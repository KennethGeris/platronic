# Platoric — Ecosystem Map

Last updated: 2026-11-27

Living visual index of the product. Diagrams are plain Mermaid so they render on GitHub and can be edited as text as the app evolves. For decisions and rationale see `tech-design.md`, for product scope and pricing see `product-strategy.md`, and for current status see `progress.md`.

## 1. System ecosystem

```mermaid
flowchart TB
  subgraph Clients["Clients"]
    Staff["Staff tablet / phone<br/>PWA + Dexie outbox"]
    Guest["Guest phone<br/>public Order + Book tabs"]
  end

  subgraph Edge["Vercel - Next.js 16"]
    Proxy["proxy.ts<br/>session refresh"]
    Public["Guest shell<br/>Order + Book tabs<br/>wide menu + side cart<br/>service-role read + live token"]
    QRRoute["POST /api/public/orders<br/>same-origin + trusted IP + guest contact"]
    BookingRoute["GET/POST /api/public/bookings<br/>live slots + idempotent confirmation"]
    Dashboard["Authenticated app<br/>permission-based UI + actions"]
    FloorPlan["Floor plan editor<br/>drag + snap + seat-count chairs"]
    FloorView["Live floor<br/>sessions + bills + splits"]
    QuickStart["Quick start<br/>first item + table + QR + test order"]
    Resolver["Tenant resolver<br/>active restaurant cookie + memberships"]
    Registry["Module registry<br/>role + enabled check<br/>kitchen-only station"]
    Modules["Modules<br/>menu + inventory + settings + orders + QR + tables + KDS + reservations + reports + payment controls + offline<br/>billing next"]
    Repos["Tenant-scoped repositories<br/>tenantId required"]
    AppUrl["app-url.ts<br/>invite / callback / QR URLs"]
  end

  subgraph Data["Supabase - ca-central-1"]
    Auth["Auth and cookie sessions"]
    RPCs["Trusted RPCs<br/>0008: invite + loyalty + status + cash tender<br/>0010: guest availability + booking<br/>0011: sessions + splits + reconciled status"]
    DB["Postgres<br/>restaurant_id + RLS + guards"]
    Realtime["Realtime<br/>tenant-filtered kitchen + floor updates"]
  end

  Stripe["Stripe<br/>CAD + GST/QST"]
  POS["POS adapters<br/>Square / Lightspeed / Loyverse"]
  Partners["Partners<br/>SMS / delivery / AI phone"]

  Staff --> Proxy --> Dashboard
  Guest --> Public --> QRRoute --> DB
  Guest --> Public --> BookingRoute --> RPCs --> DB
  Public -->|service-role read| DB
  Dashboard --> Resolver --> Registry --> Modules --> Repos --> DB
  Dashboard --> FloorPlan --> Repos
  Dashboard --> FloorView --> Repos
  FloorView --> RPCs --> DB
  FloorView -.->|tenant-filtered realtime + polling| DB
  Dashboard --> QuickStart --> Repos
  Repos --> RPCs --> DB
  Modules --> AppUrl
  Proxy --> Auth
  Repos --> Realtime
  Modules --> Stripe
  Modules --> POS
  Modules --> Partners
  Staff -.->|offline cache and outbox| Repos
```

## 2. Tenant resolution on every request

```mermaid
sequenceDiagram
  actor User
  participant Browser
  participant Action as Server action
  participant Auth as Supabase Auth
  participant DB as Postgres + RLS

  User->>Browser: Pick a restaurant in the switcher
  Browser->>Action: POST restaurantId only
  Action->>Auth: getUser()
  Auth-->>Action: session user
  Action->>DB: memberships for this user
  DB-->>Action: allowed restaurants
  alt membership exists
    Action->>Browser: Set HttpOnly active_restaurant cookie
    Action->>DB: Read or write scoped to selected restaurantId
  else not a member or invalid id
    Action-->>Browser: Ignore request, keep current tenant
  end
```

The client never supplies `restaurant_id` for data operations. The cookie is only a *requested* tenant; it is validated against live memberships, and RLS remains the backstop.

## 3. Core data model

```mermaid
erDiagram
  AUTH_USERS ||--o{ MEMBERSHIPS : joins
  RESTAURANTS ||--o{ MEMBERSHIPS : has_team
  RESTAURANTS ||--o{ DINING_TABLES : has
  RESTAURANTS ||--o{ ORDERS : receives
  DINING_TABLES ||--o{ ORDERS : hosts
  RESTAURANTS ||--o{ ORDER_ITEMS : scopes
  ORDERS ||--o{ ORDER_ITEMS : contains
  RESTAURANTS ||--o{ RESERVATIONS : has
  RESTAURANTS ||--o{ BOOKING_REQUESTS : logs
  RESERVATIONS ||--o{ BOOKING_REQUESTS : replayed_by
  RESTAURANTS ||--o{ FLOOR_PLANS : has
  FLOOR_PLANS ||--o{ FLOOR_SECTIONS : zones
  FLOOR_PLANS ||--o{ DINING_TABLES : positions
  FLOOR_SECTIONS ||--o{ DINING_TABLES : groups
  DINING_TABLES ||--o{ TABLE_SESSIONS : hosts
  TABLE_SESSIONS ||--o{ ORDERS : groups
  TABLE_SESSIONS ||--o{ BILL_SPLITS : splits
  BILL_SPLITS ||--o{ BILL_SPLIT_ITEMS : assigns
  BILL_SPLITS ||--o{ PAYMENTS : tender

  RESTAURANTS {
    uuid id PK
    text slug UK
    text name
    boolean is_published
    text[] payment_methods_enabled
    text pos_mode
  }
  MEMBERSHIPS {
    uuid id PK
    uuid restaurant_id FK
    uuid user_id FK
    text role
    boolean is_active
  }
  BOOKING_REQUESTS {
    uuid id PK
    uuid restaurant_id FK
    uuid reservation_id FK
    timestamptz created_at
  }
  DINING_TABLES {
    uuid id PK
    uuid restaurant_id FK
    uuid floor_plan_id FK
    uuid section_id FK
    text label
    int seats
    text qr_token
    numeric x
    numeric y
    text shape
    boolean is_active
  }
  ORDERS {
    uuid id PK
    uuid restaurant_id FK
    uuid table_id FK
    uuid table_session_id FK
    int order_number
    int total_cents
    text customer_name
    text customer_email
    text customer_phone
  }
  ORDER_ITEMS {
    uuid id PK
    uuid restaurant_id FK
    uuid order_id FK
    int quantity
    int line_total_cents
  }
  TABLE_SESSIONS {
    uuid id PK
    uuid restaurant_id FK
    uuid table_id FK
    int party_size
    text status
    timestamp opened_at
    timestamp closed_at
  }
  BILL_SPLITS {
    uuid id PK
    uuid restaurant_id FK
    uuid table_session_id FK
    int amount_cents
    text status
  }
  BILL_SPLIT_ITEMS {
    uuid id PK
    uuid restaurant_id FK
    uuid bill_split_id FK
    uuid order_item_id FK
    int quantity
    int amount_cents
  }
  PAYMENTS {
    uuid id PK
    uuid restaurant_id FK
    uuid order_id FK
    uuid table_session_id FK
    uuid bill_split_id FK
    int amount_cents
  }
```

`BOOKING_REQUESTS` is live in migration 0010: guest bookings replay by request id and never expose anon base-table access to reservations. Phase 6 adds `FLOOR_PLANS`, `FLOOR_SECTIONS`, `TABLE_SESSIONS`, `BILL_SPLITS`, `BILL_SPLIT_ITEMS`, and session links on orders/reservations/payments. Every tenant table carries `restaurant_id`, including `order_items`; composite foreign keys and tenant-scoped realtime filters keep cross-tenant references and feeds out of the wrong restaurant. Session/reservation triggers reconcile `dining_tables.status`, so guest availability cannot double-book a seated table.

## 4. Delivery roadmap

```mermaid
flowchart LR
  P1["Phase 1 - Foundation - done"] --> P2["Phase 2 - Menu, inventory, settings - done"]
  P2 --> P3["Phase 3 - Orders, QR, tables, offline - done"]
  P3 --> P4["Phase 4 - Payments, loyalty, staff - code + hardening"]
  P4 --> P5["Phase 5 - Hardening, guest QR, booking - code done"]
  P5 --> P6["Phase 6 - Floor plan and table service - committed"]
```

## 5. Product surface map — build, defer, partner

Benchmarked against an all-in-one suite feature list, adapted for restaurant operations. Full rationale in `product-strategy.md`.

```mermaid
flowchart LR
  subgraph Core["Core - shipped"]
    A["Auth and tenants"]
    B["Staff + QR orders live"]
    C["Menu, inventory, settings live"]
    D["Tables + QR sheets live"]
    D2["Guest booking tabs<br/>live availability"]
    D3["Live floor + sessions<br/>splits + counter payments"]
    E["Offline, EN/FR, CAD"]
  end

  subgraph Next["Next - service completion"]
    F["KDS station routing<br/>timers + recall"]
    G["Guest waiter call<br/>+ bill request"]
    H["Receipts<br/>+ closeout"]
    I["Waitlist<br/>+ booking reminders"]
    J["Guest profiles<br/>preferences + history"]
  end

  subgraph Addons["Add-ons - later"]
    K["Online ordering with Stripe"]
    L["SMS marketing with consent"]
    M["Branded menu page"]
    N["Back office extras"]
    S["Plans + entitlements"]
  end

  subgraph Partner["Buy or partner"]
    O["POS adapters<br/>Square / Lightspeed / Loyverse"]
    P["Delivery<br/>Uber Direct / DoorDash"]
    Q["AI phone agent"]
    R["Debit terminal and Z report"]
  end

  D2 --> D
  Core --> Next --> Addons
  Next --> Partner
```

The implementation is deliberately static: `src/lib/modules/registry.ts` + `src/lib/modules/access.ts` gate nav, pages, and Server Actions by role, with all modules enabled by default. Disabled or forbidden modules now call `notFound()` on pages and return 404 from API routes, while `src/app/(app)/not-found.tsx` keeps the familiar locked-module UI. Live modules add their own permission checks: menu uses `canEditMenu`, inventory uses `canManageInventory` and `canManageRestaurant` for deletes, settings uses `canManageRestaurant`. Authenticated language selection lives on `/profile` and syncs `profiles.locale`; the public QR menu keeps its own switcher for guests. Module gating is defense-in-depth, not the authorization boundary — role checks in Server Actions, tenant-scoped repositories, RLS, and the trusted RPCs are authoritative. Per-tenant switches plug into the same `enabledIds` parameter later.

The wedge is **keep your POS**: we build the restaurant workflow layer and connect to the POS the customer already owns. We do not build a driver app, 30 website templates, gift-card liability, or an AI phone agent in the MVP.

Late-2026 feature signals point to service-completion work next: [Toast full-service POS](https://pos.toasttab.com/restaurant-pos/full-service-restaurant) highlights KDS pacing, split checks, reservations/waitlist/table management, loyalty, guest history, and modifier reporting; [Toast's 2026 POS guide](https://pos.toasttab.com/blog/on-the-line/restaurant-pos-guide) emphasizes integration, offline behavior, onboarding, security, and total cost; [GustoQR](https://gustoqr.com/restaurant-pos) competes with flat-fee QR ordering, waiter call, bill request, bar/kitchen screens, and broad language support; [Resos](https://www.resos.com/how-to-reduce-no-shows-in-the-restaurant-industry) reports an observed association between delivered SMS reminders and lower recorded no-shows. Treat these as pilot hypotheses: add waiter call/bill request, KDS timers/station routing, receipts/closeout, waitlist/reminders, and guest profiles before expanding into POS connectors or entitlements.

## 6. Hardening and feature file map

New files from the review and feature passes, grouped by the boundary they protect. Keep this index current when a trust boundary moves.

```mermaid
flowchart LR
  subgraph Boundaries["New server-only boundaries"]
    A["src/lib/app-url.ts<br/>canonical app origin"]
    B["src/lib/orders/public-request.ts<br/>same-origin + trusted IP"]
    C["src/lib/orders/integrity.ts<br/>replay completeness"]
    D["src/app/(app)/not-found.tsx<br/>404 keeps locked UI"]
    G2["src/components/bookings/*<br/>guest tabs + availability picker"]
    R2["src/app/api/public/bookings/route.ts<br/>public booking boundary"]
    L2["src/lib/bookings/*<br/>schemas + dates + RPC repository"]
    Gates["Module and role gates<br/>defense-in-depth"]
  end

  subgraph Database["New database invariants"]
    E["supabase/migrations/0008_db_invariants_and_rpcs.sql<br/>RPCs, guards, audit, overlap"]
    M["supabase/migrations/0009_order_contact_and_payment_settings.sql<br/>guest contact + integration controls"]
    N2["supabase/migrations/0010_public_table_bookings.sql<br/>availability + booking RPCs"]
    SQL["Supabase SQL editor<br/>manual application"]
    P["src/lib/payments/actions.ts + schemas.ts<br/>owner-only settings"]
    U["src/components/settings/payment-settings-form.tsx"]
  end

  subgraph Checks["New tests and shim"]
    F["tests/app-url.test.ts"]
    G["tests/public-request.test.ts"]
    H["tests/stubs/server-only.ts<br/>Vitest alias"]
    T2["tests/booking-dates.test.ts + booking-schemas.test.ts"]
  end

  A --> F
  B --> G
  C -.->|replay guard| B
  A -.-> H
  Gates -.-> D
  E -.->|manual apply| SQL
  M -.->|manual apply| SQL
  P --> U
  P -.->|env status only| U
  G2 --> R2 --> L2
  L2 -.->|service-role RPC| N2
  N2 -.->|manual apply| SQL
  T2 -.-> L2
```

- `src/lib/app-url.ts` — canonical public/portal origin helpers; `NEXT_PUBLIC_APP_URL` is required in production for QR URLs, while `NEXT_PUBLIC_PORTAL_URL` is preferred for invite, signup, and auth-callback URLs.
- `src/lib/portal.ts` and `src/proxy.ts` — optional `NEXT_PUBLIC_PORTAL_URL` host gate keeps `/login`, `/signup`, and back-office routes on the staff subdomain while the public domain serves the promotion page and QR menu.
- `src/lib/orders/public-request.ts` — same-origin and trusted-IP header helpers for the anonymous QR surface.
- `src/lib/orders/integrity.ts` — item/modifier row-count check before a replayed order id is accepted.
- `src/app/(app)/not-found.tsx` — keeps the locked-module UI when a page gate returns 404; API routes return a JSON 404.
- `supabase/migrations/0008_db_invariants_and_rpcs.sql` — invite/loyalty/status/cash-tender RPCs, write guards, audit logging, immutable UTC reservation overlap constraint, replica identity FULL, guarded FK validation, membership index guard, and orphan sequence cleanup. Present in the current project; verify during pilot checks.
- `supabase/migrations/0009_order_contact_and_payment_settings.sql` — guest contact columns and per-restaurant payment/POS settings; present in the current project.
- `supabase/migrations/0010_public_table_bookings.sql` — service-role-only availability/create RPCs, idempotency ledger, and table-status/reservation checks for guest bookings. Present in the current project.
- `supabase/migrations/0011_floor_plan_and_sessions.sql` — floor layout/session/split tables, tenant-bound FKs, status reconciliation, audit-logged RPCs, and role-gated RLS. Apply manually before using the floor tools.
- `supabase/migrations/0012_floor_realtime.sql` — tenant-filtered realtime publication for sessions and splits. Apply manually with 0011.
- `supabase/migrations/0013_opening_hours_and_closures.sql` — weekly hours, dated closures, RLS, and hours-aware replacements for both guest booking RPCs. Apply manually after 0010–0012.
- `supabase/migrations/0021_closure_date_ranges.sql` — canonical inclusive closure ranges with backfill, range-aware RPC checks, and a tenant-scoped GiST overlap guard. Apply manually after 0013.
- `src/lib/hours/*`, `src/lib/settings/opening-hours-actions.ts`, and `src/components/settings/opening-hours-form.tsx` — tenant-scoped schedule reads/writes and owner/manager hours and closure controls.
- `src/components/guest/guest-info.tsx` — today-only hours plus a Google Maps address link on public landing, booking, and order pages.
- `src/lib/floor-plans/*`, `src/lib/table-sessions/*`, `src/lib/bills/*` — server-authoritative repositories and RPC-backed actions; split math, geometry, and schemas stay pure and unit-tested.
- `src/components/floor-plans/*` and `src/components/bills/*` — drag/snap editor, live tenant-filtered floor, session actions, and split/cash checkout panel.
- `src/lib/offline/floor-cache.ts` and the Dexie v2 outbox — read-only floor cache and queued session open/close writes; payments are never settled offline.
- `src/app/api/public/bookings/route.ts` and `src/lib/bookings/*` — same-origin/trusted-IP public boundary, validated date/party/time schemas, restaurant-timezone date chips, and narrow RPC response parsing.
- `src/components/bookings/*` and `src/app/r/[slug]/book/page.tsx` — guest Order/Book tabs, party/day/time picker, contact form, confirmation card, conflict recovery, and live polling that follows staff table-status changes.
- `tests/booking-dates.test.ts` and `tests/booking-schemas.test.ts` — timezone/date window, guest input validation, and public RPC response parsing coverage.
- `src/lib/payments/actions.ts` and `src/lib/payments/schemas.ts` — owner-only Server Action and validation; `src/components/settings/payment-settings-form.tsx` — owner controls with read-only env status.
- `src/lib/auth/roles.ts` — `canViewReports`, `canManageInventory`, and `landingPathForRole` keep financial/inventory surfaces and the kitchen station boundary in one place.
- `tests/app-url.test.ts` and `tests/public-request.test.ts` — unit coverage for origin/IP rules; `tests/stubs/server-only.ts` — Vitest alias for server-only imports.

## Updating this map

- Change a diagram when a module, table, or tenant boundary changes in code, and add new files to §6.
- Add a short note in `progress.md` with the date and what changed.
- Keep labels short; link to `tech-design.md` and `product-strategy.md` for the full reasoning.
