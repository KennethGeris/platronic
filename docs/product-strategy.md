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
| Online ordering | Branded ordering site, pickup/delivery, online card payments | QR menu + pay at counter first; hosted ordering page next; online card payment after Stripe is wired | 3–4 | Build UX, buy Stripe |
| AI phone agent | Answers calls, takes orders and bookings | **Defer.** High cost, accuracy risk, and low trust for restaurants; partner later only if pilots demand it | Partner | Partner |
| POS | Floor plan, tabs, split bills, debit, cash, Z report | Build floor plan, table sessions, running bills, checkout-chosen splits, cash; debit/Z report via Stripe Terminal later | 3–4 | Build + buy terminal |
| Kitchen display | Tickets by station, timers, recall, live updates | Build realtime KDS; station routing and timers next | 3–4 | Build |
| Delivery and drivers | Driver app, dispatch, live tracking, Uber Direct/DoorDash fallback | **No own driver app.** Integrate aggregators when a customer asks | 5+ | Partner |
| Bookings and waitlist | Table bookings, deposits, reminders, walk-in waitlist | Reservations in phase 3; deposits and SMS reminders in phase 4; waitlist after that | 3–5 | Build + buy SMS |
| Loyalty and gift cards | Points, rewards, gift cards, referrals | Points in phase 4; **gift cards deferred** (liability, expiry, and Canadian gift-card rules) | 4+ | Build points, defer cards |
| Guest experience | Guest accounts, reorder, QR table ordering, reviews | QR ordering is a wedge; accounts/reorder/reviews later | 3, then 5 | Build |
| Back office | Inventory, purchasing, timesheets, tips, Xero export | Inventory in phase 2; purchasing/timesheets/tips/Xero are later back-office expansions | 2, then 5 | Build, Xero via API later |
| Marketing | Opt-in text campaigns, win-back, regulars, rewards | Later, and only with explicit CASL-compliant consent | 5+ | Buy Twilio |
| POS integration | Send orders to Square/Lightspeed/Loyverse, menu sync, Connect API | **Strategic wedge.** Build a small `PosAdapter` interface and one or two connectors first | 4 | Build adapters |
| Branded website | Own website, 30+ templates, menu and ordering built in | **Do not build 30 templates.** Simple hosted menu/ordering page plus embeddable widget | 5 | Build minimal |

## The wedge we actually ship first

The 12-week MVP stays narrow. A restaurant can:

- sign up and be usable the same day, without a database technician;
- manage a menu (with locale support where it matters) and basic stock;
- take dine-in/takeout orders on cheap tablets, including when the internet drops;
- show a public QR menu per table;
- move tickets to a kitchen screen;
- see today's orders, revenue, and low stock;
- keep its existing POS — we do not touch it yet.

Everything else is a gated module or a partner integration. **Success metric:** time from signup to first live order under one day, with fewer than five support touches in week one.

## Pricing hypothesis

| Tier | Price | Included |
| --- | --- | --- |
| Starter | $29/mo | Orders, QR menu, tables, inventory, dashboard, 2 staff seats |
| Growth | $59/mo | + Kitchen display, reservations, loyalty, online ordering, unlimited seats |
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
2. Run two 4-week pilots; measure orders/day, offline incidents, training time, and support tickets.
3. Build a POS connector only when 2+ pilots use that POS. Build SMS marketing only after consent flows are reviewed for CASL.
4. Revisit pricing after pilots; do not pre-commit to a price that cannot cover support.

## Anti-goals

No rip-and-replace POS mandate, no 30-template website builder, no in-house driver app, no AI phone agent in the MVP, and no gift-card liability program. Saying no to these is what keeps the product cheap enough for the target customer.
