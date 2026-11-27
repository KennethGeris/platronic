# Product strategy — the affordable restaurant stack

Last updated: 2026-11-27

## Positioning

**Platoric: the order and operations layer that works with the POS a restaurant already owns.** The benchmark is any POS suite competing for independent restaurants — Square, Lightspeed, Loyverse, Toast, and regional equivalents — but we do not compete on feature parity. The target customer is a one- or two-location family restaurant that cannot justify enterprise pricing or a rip-and-replace migration.

Three promises:

1. **Affordable:** target roughly **$29–79/month per location**, not hundreds. A monthly fee should cost less than one staff shift.
2. **Keep your POS:** we can be the ordering/operations layer and send orders into the POS they already own. No forced hardware swap.
3. **Works with what they have:** cheap tablets and phones, offline-tolerant, simple enough to train a new server in minutes, and able to export paid orders to the POS already in use.

Platepoint's current pricing could not be verified from public sources during this review, so the numbers above are hypotheses to validate with real restaurants, not a claim about a competitor. English/French, CAD, and Interac are implementation details for specific markets, not the headline positioning; the wedge is global and POS-agnostic.

## Why we can be cheaper

- **Pooled multi-tenant SaaS:** one deployment and one database; infrastructure cost tracks data volume, not customer count.
- **Modular monolith:** no per-restaurant databases, microservices, or bespoke code paths.
- **Commodity hardware:** a web PWA on tablets the owner already owns, not proprietary terminals.
- **Buy or partner for commodity capabilities:** payments (Stripe), SMS (Twilio), delivery (Uber Direct/DoorDash), telephony AI (partner). We build the restaurant workflow layer, not the telecom or logistics layer.
- **Entitlements:** customers switch modules on and off themselves instead of paying for a bundle they do not use.

## Feature benchmark and our stance

| Pillar | Benchmark feature | Our stance | Phase | Build / buy / partner |
| --- | --- | --- | --- | --- |
| Online ordering | Branded ordering site, pickup/delivery, online card payments | QR menu + pay at counter shipped; hosted ordering page next; online card payment after Stripe is wired | 3 done, 5+ next | Build UX, buy Stripe |
| AI phone agent | Answers calls, takes orders and bookings | **Defer.** High cost, accuracy risk, and low trust for restaurants; partner later only if pilots demand it | Partner | Partner |
| POS | Floor plan, tabs, split bills, debit, cash, Z report | Floor plan, table sessions, running bills, checkout-chosen splits, cash and Interac shipped; debit/Z report via Stripe Terminal later | 6 done, later | Build + buy terminal |
| Kitchen display | Tickets by station, timers, recall, live updates | Realtime KDS shipped; station routing, timers, recall, and course firing next | 3 done, next | Build |
| Delivery and drivers | Driver app, dispatch, live tracking, Uber Direct/DoorDash fallback | **No own driver app.** Integrate aggregators when a customer asks | 5+ | Partner |
| Bookings and waitlist | Table bookings, deposits, reminders, walk-in waitlist | Guest booking shipped; capacity-pool assignment and conflict recovery live; waitlist, reminders, and deposits next | 3/5 done, next | Build + buy SMS |
| Loyalty and gift cards | Points, rewards, gift cards, referrals | Points and audited adjustments shipped; **gift cards deferred** (liability, expiry, and Canadian gift-card rules) | 4 done | Build points, defer cards |
| Guest experience | Guest accounts, reorder, QR table ordering, reviews | QR ordering and Book tab shipped; accounts/reorder/reviews later | 3/5 done, later | Build |
| Back office | Inventory, purchasing, timesheets, tips, Xero export | Inventory shipped; purchasing/timesheets/tips/Xero are later back-office expansions | 2 done, later | Build, Xero via API later |
| Marketing | Opt-in text campaigns, win-back, regulars, rewards | Later, and only with explicit CASL-compliant consent | 5+ | Buy Twilio |
| POS integration | Send orders to Square/Lightspeed/Loyverse, menu sync, Connect API | **Strategic wedge.** `PosAdapter`, demo mode, and export seam exist; add one or two connectors after 2 pilots use them | next | Build adapters |
| Branded website | Own website, 30+ templates, menu and ordering built in | **Do not build 30 templates.** Simple hosted menu/ordering page plus embeddable widget | 5 | Build minimal |

## Currently shipped

As of Phase 6 (`3e244d1`), the product already covers the narrow wedge plus the full table-service loop:

- multi-tenant auth, memberships, role gates, invitations, and optional portal-host separation;
- menu/inventory/settings, printable QR sheets, and offline-tolerant staff order entry;
- guest QR ordering with contact capture and a Book tab with live capacity-pool availability;
- a live floor with seat-count layout, tenant-filtered Realtime, polling fallback, and table sessions;
- running bills with even/by-item/by-guest splits and cash/Interac counter payment;
- loyalty adjustments, reports, KDS, EN/FR UI, Dexie v2 outbox, and a marketing-only public site.

Everything in this list is code-complete and locally verified; the manual Supabase, browser/PWA, and production checks in `verification-checklist.md` are still outstanding.

## Next bets — research-backed

Vendor material from late 2026 is consistent about the next feature signals for small restaurants: [Toast full-service POS](https://pos.toasttab.com/restaurant-pos/full-service-restaurant) emphasizes course/KDS pacing, split checks, reservations + waitlist + table management, loyalty, guest history, and modifier reporting; [Toast's 2026 POS guide](https://pos.toasttab.com/blog/on-the-line/restaurant-pos-guide) calls out order/payment/KDS/inventory/staff/reporting, offline behavior, onboarding, security, and total cost; [GustoQR](https://gustoqr.com/restaurant-pos) competes directly with a flat-fee, no-hardware order layer with waiter call, bill request, bar/kitchen screens, 25+ languages, and AI menu import; [Resos' no-show research](https://www.resos.com/how-to-reduce-no-shows-in-the-restaurant-industry) reports a 16% lower recorded no-show rate associated with delivered SMS reminders, while warning that the association is not proof of causation.

These are feature signals, not neutral benchmarks. Validate them with pilots before committing.

| Rank | Bet | Why | Build / buy / partner |
| --- | --- | --- | --- |
| 1 | Guest waiter call + bill request from QR | High-frequency, no hardware, fits existing table sessions; directly matches the flat-fee QR benchmark | Build, rate-limited and realtime |
| 2 | KDS station routing, timers, recall, ready handoff | Closes the loop between the floor and the line; full-service suites treat this as core | Build |
| 3 | Receipts + end-of-day closeout | Cash/Interac counter work needs reconciliation and a Z-report-style summary | Build, print/email |
| 4 | Waitlist + booking reminders | Protects table utilization; reminders and easy cancel/confirm links are well supported by booking vendors | Build workflow, buy SMS |
| 5 | Guest profiles, preferences, visit history | Makes repeat service faster and supports loyalty at the point of service | Build with explicit consent |
| 6 | Menu operations: 86ing, allergens, scheduled availability | Fast menu changes and allergen clarity are table stakes for multilingual QR menus | Build; assisted import only with review |
| 7 | POS adapters and domain event outbox | The strategic wedge: keep the customer's existing POS without becoming a POS | Build adapters after pilot demand |
| 8 | Plans and entitlements | Needed before multiple paying tenants; the current module registry is role-only | Build billing, buy Stripe billing |

Deferred or partner-only: AI phone agent, gift cards, driver app/delivery, 30-template websites, and advanced back office (payroll/timesheets/tips/Xero).

## The wedge we actually ship first

The original 12-week MVP stays narrow; Phase 6 extended it with live floor service and split bills. A restaurant can:

- sign up and be usable the same day, without a database technician;
- manage a menu (with locale support where it matters) and basic stock;
- take dine-in/takeout orders on cheap tablets, including when the internet drops;
- show a public QR menu per table;
- move tickets to a kitchen screen;
- book a table from the guest QR shell and seat it from a live floor;
- settle a session with split bills at the counter;
- see today's orders, revenue, and low stock;
- keep its existing POS — we do not touch it yet.

Everything else is a gated module or a partner integration. **Success metric:** time from signup to first live order under one day, with fewer than five support touches in week one.

## Pricing hypothesis

| Tier | Price | Included |
| --- | --- | --- |
| Starter | $29/mo | Orders, QR menu, tables, inventory, dashboard, 2 staff seats |
| Growth | $59/mo | + Kitchen display, reservations, live floor/sessions/splits, loyalty, online ordering, unlimited seats |
| Add-ons | $10–20/mo each | SMS marketing, delivery integration, POS sync, AI phone (partner cost passed through) |
| Pilot | Free for 60 days | Full Growth features for two design-partner restaurants |

Validate before committing: interview 10 restaurants on current monthly spend and switching appetite, then run two 4-week pilots. If Supabase/Vercel costs plus support push margins too thin, raise the Starter floor to $39 or price per additional location.

## Architecture consequences

These extend the pooled, RLS-backed modular monolith in `tech-design.md`:

- **Module registry and entitlements.** Every feature checks `can(restaurantId, module)` server-side; the UI only hides what the API already blocks. This is what makes "pick only what you need" safe.
- **Integration adapters.** Define `PosAdapter` with `pushOrder`, `syncMenu`, and `healthCheck`; implement adapters behind the same interface. Start with Square and Loyverse; add Lightspeed when a customer needs it.
- **Event outbox.** Domain events (`order.placed`, `payment.completed`, `reservation.created`) drive adapters, SMS, and receipts. Persist them with client-supplied IDs so retries are idempotent — the same pattern already used for offline writes.
- **Clear buy boundary.** Stripe owns card data, Twilio owns SMS delivery, aggregators own drivers. We never store card numbers or track vehicles ourselves.
- **No per-customer code.** Tenant-scoped repositories and RLS stay the enforcement boundary even when a module is handed to an integration.

## Validation plan

1. Interview 10 restaurants: current tools, monthly spend, worst workflow pain, and which POS they refuse to replace.
2. Run two 4-week pilots; measure orders/day, offline incidents, training time, and support tickets. Ask specifically about waiter call/bill request, KDS timing, closeout, and booking reminders before building them.
3. Build a POS connector only when 2+ pilots use that POS. Build SMS marketing only after consent flows are reviewed for CASL.
4. Revisit pricing after pilots; do not pre-commit to a price that cannot cover support.

## Anti-goals

No rip-and-replace POS mandate, no 30-template website builder, no in-house driver app, no AI phone agent in the MVP, and no gift-card liability program. Saying no to these is what keeps the product cheap enough for the target customer.
