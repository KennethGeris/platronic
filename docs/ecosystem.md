# Platoric — Ecosystem Map

Last updated: 2026-11-27

Living visual index of the product. Diagrams are plain Mermaid so they render on GitHub and can be edited as text as the app evolves. For decisions and rationale see `tech-design.md`, for product scope and pricing see `product-strategy.md`, and for current status see `progress.md`.

## 1. System ecosystem

```mermaid
flowchart TB
  subgraph Clients["Clients"]
    Staff["Staff tablet / phone<br/>PWA + Dexie outbox"]
    Guest["Guest phone<br/>public QR menu"]
  end

  subgraph Edge["Vercel - Next.js 16"]
    Proxy["proxy.ts<br/>session refresh"]
    Public["Public QR menu + cart<br/>slug + table token"]
    QRRoute["POST /api/public/orders<br/>published check + service role"]
    Dashboard["Authenticated app<br/>server components + actions"]
    Resolver["Tenant resolver<br/>active restaurant cookie + memberships"]
    Registry["Module registry<br/>role + enabled check"]
    Modules["Modules<br/>menu + inventory + settings + staff orders + QR + tables live<br/>offline / billing next"]
    Repos["Tenant-scoped repositories<br/>tenantId required"]
  end

  subgraph Data["Supabase - ca-central-1"]
    Auth["Auth and cookie sessions"]
    DB["Postgres<br/>restaurant_id + RLS"]
    Realtime["Realtime<br/>kitchen and floor updates"]
  end

  Stripe["Stripe<br/>CAD + GST/QST"]
  POS["POS adapters<br/>Square / Lightspeed / Loyverse"]
  Partners["Partners<br/>SMS / delivery / AI phone"]

  Staff --> Proxy --> Dashboard
  Guest --> Public --> QRRoute --> DB
  Dashboard --> Resolver --> Registry --> Modules --> Repos --> DB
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
  RESTAURANTS ||--o{ RESERVATIONS : has
  RESTAURANTS ||--o{ FLOOR_PLANS : has
  FLOOR_PLANS ||--o{ DINING_TABLES : positions
  DINING_TABLES ||--o{ TABLE_SESSIONS : hosts
  TABLE_SESSIONS ||--o{ ORDERS : groups

  RESTAURANTS {
    uuid id PK
    text slug UK
    text name
    boolean is_published
  }
  MEMBERSHIPS {
    uuid id PK
    uuid restaurant_id FK
    uuid user_id FK
    text role
    boolean is_active
  }
  DINING_TABLES {
    uuid id PK
    uuid restaurant_id FK
    uuid floor_plan_id FK
    text label
    int seats
    text qr_token
  }
  ORDERS {
    uuid id PK
    uuid restaurant_id FK
    uuid table_id FK
    uuid table_session_id FK
    int order_number
    int total_cents
  }
  TABLE_SESSIONS {
    uuid id PK
    uuid restaurant_id FK
    uuid table_id FK
    timestamp opened_at
    timestamp closed_at
  }
```

`FLOOR_PLANS`, `TABLE_SESSIONS`, and `orders.table_session_id` are post-MVP (phase 6). Every tenant table carries `restaurant_id`; composite foreign keys keep cross-tenant references impossible.

## 4. Delivery roadmap

```mermaid
flowchart LR
  P1["Phase 1 - Foundation - done"] --> P2["Phase 2 - Menu, inventory, settings - done"]
  P2 --> P3["Phase 3 - Staff + QR orders + tables done<br/>offline next"]
  P3 --> P4["Phase 4 - Payments, loyalty, staff"]
  P4 --> P5["Phase 5 - Pilot and hardening"]
  P5 --> P6["Phase 6 - Floor plan and table service"]
```

## 5. Product surface map — build, defer, partner

Benchmarked against an all-in-one suite feature list, adapted for small restaurants. Full rationale in `product-strategy.md`.

```mermaid
flowchart LR
  subgraph Core["Core - shipping now"]
    A["Auth and tenants"]
    B["Staff + QR orders live"]
    C["Menu, inventory, settings live"]
    D["Tables + QR sheets live"]
    E["Offline, EN/FR, CAD"]
  end

  subgraph Next["Next - phases 3 to 4"]
    F["Kitchen display"]
    G["Floor plan, sessions, splits"]
    H["Payments and reports"]
    I["Staff invitations"]
    J["Loyalty points"]
  end

  subgraph Addons["Add-ons - phase 5 plus"]
    K["Online ordering with Stripe"]
    L["SMS marketing with consent"]
    M["Branded menu page"]
    N["Back office extras"]
  end

  subgraph Partner["Buy or partner"]
    O["POS adapters<br/>Square / Lightspeed / Loyverse"]
    P["Delivery<br/>Uber Direct / DoorDash"]
    Q["AI phone agent"]
    R["Debit terminal and Z report"]
  end

  Core --> Next --> Addons
  Next --> Partner
```

The implementation is deliberately static: `src/lib/modules/registry.ts` + `src/lib/modules/access.ts` gate nav, pages, and Server Actions by role, with all modules enabled by default. Live modules add their own permission checks: menu uses `canEditMenu`, inventory uses `canManageInventory` and `canManageRestaurant` for deletes, settings uses `canManageRestaurant`. Per-tenant switches plug into the same `enabledIds` parameter later.

The wedge is **keep your POS**: we build the restaurant workflow layer and connect to the POS the customer already owns. We do not build a driver app, 30 website templates, gift-card liability, or an AI phone agent in the MVP.

## Updating this map

- Change a diagram when a module, table, or tenant boundary changes in code.
- Add a short note in `progress.md` with the date and what changed.
- Keep labels short; link to `tech-design.md` and `product-strategy.md` for the full reasoning.
