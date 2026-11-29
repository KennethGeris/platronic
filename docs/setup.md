# Setup

## Prerequisites

- Node.js 22 LTS and npm 10+, or Docker Desktop/Engine with the Compose plugin (see [`docker.md`](docker.md))
- A free [Supabase](https://supabase.com) account
- Optional: Vercel account for deployment

## 1. Install dependencies

On the host:

```bash
npm install
```

To run entirely in an isolated Node 22 container instead, skip the host install and follow [`docker.md`](docker.md).

## 2. Create a Supabase project

1. Go to <https://supabase.com/dashboard> and create a new project.
2. Choose a region close to your restaurants (for Canada, `ca-central-1` or `us-east-1`).
3. Save the database password somewhere safe.

## 3. Run the database migration

In the Supabase dashboard, open **SQL Editor** and run the contents of:

```
supabase/migrations/0001_init.sql
supabase/migrations/0002_service_role_grants.sql
```

The first file creates the enums, tables, indexes, RLS helper functions, and policies. The second grants the service role the PostgreSQL privileges it needs for signup and controlled public flows (RLS bypass alone is not enough). Run both files in order.

The first two are already applied in the current project. Read-only probes show the 0004, 0005, 0007, 0008, and 0009 objects are present. Confirm 0003 and 0006 below; when starting a fresh project, apply all files in this order:

```
supabase/migrations/0003_composite_fks.sql
supabase/migrations/0004_per_tenant_order_numbers.sql
supabase/migrations/0005_staff_invitations.sql
supabase/migrations/0006_realtime_publication.sql
supabase/migrations/0007_order_item_modifiers.sql
supabase/migrations/0008_db_invariants_and_rpcs.sql
supabase/migrations/0009_order_contact_and_payment_settings.sql
supabase/migrations/0010_public_table_bookings.sql
supabase/migrations/0011_floor_plan_and_sessions.sql
supabase/migrations/0012_floor_realtime.sql
supabase/migrations/0013_opening_hours_and_closures.sql
supabase/migrations/0014_default_tax_rate_with_item_override.sql
supabase/migrations/0015_default_modifiers.sql
supabase/migrations/0016_secure_internal_rpcs.sql
supabase/migrations/0017_tax_backfill_marker.sql
supabase/migrations/0018_order_idempotency_fingerprints.sql

supabase/migrations/0019_dine_in_requires_occupied_table.sql
supabase/migrations/0020_link_order_payments_to_sessions.sql
supabase/migrations/0021_closure_date_ranges.sql
supabase/migrations/0022_order_tips.sql
supabase/migrations/0023_exclude_cancelled_orders_from_bills.sql
```

0003 adds tenant-boundary foreign keys and backfills `order_items.restaurant_id`; 0004 switches to per-restaurant order numbers; 0005–0007 add invitations, realtime publication, and modifier selections. 0008 adds the invite/loyalty/order-status/cash-payment RPCs, write guards and audit logging, an immutable UTC reservation overlap constraint (the migration fails if legacy rows overlap), replica identity FULL, guarded FK validation, a membership index guard, and orphan sequence cleanup. Invite acceptance, loyalty adjustments, order-status changes, and counter payment recording depend on 0008. 0009 adds guest contact columns on orders and per-restaurant payment/POS settings. 0010 adds the service-role-only availability and booking RPCs, the booking idempotency ledger, and the rule that only tables currently marked `available` are offered to guests; apply it before using `/r/[slug]/book`. 0011–0013 add floor plans/sessions, their realtime publication, and hours-aware booking RPCs. 0014 adds the restaurant default tax rate and makes `menu_items.tax_rate_bps` an optional override. 0015 adds default-on, removable modifier fields. 0016 revokes public access to internal session RPCs. 0017 seeds the tax backfill marker on existing databases. 0018 adds server-side replay fingerprints. 0019 adds the database trigger that requires an occupied table for dine-in/QR orders and forbids a table on takeout orders. 0020 backfills order-level counter payments with their table session, keeps future payments linked, and publishes payment/reservation changes for the live floor. 0021 converts dated closures to canonical inclusive `starts_on`/`ends_on` ranges, backfills existing rows, redefines both guest booking RPCs to check every day in a range, and adds a tenant-scoped GiST exclusion constraint so ranges for the same restaurant cannot overlap. 0022 adds server-calculated `orders.tip_cents` with a 0–$100 check; guest checkout cannot save without it. 0023 excludes cancelled orders from session balances and refuses cancellation once a completed tender exists, so voided tickets cannot block session close. Then run `supabase/tests/two_tenant_rls.sql` to check two-tenant isolation. No pass in this repo applied migrations; the current project was updated manually.

If orders fail with “Order service is unavailable”, check that 0018 was applied to the exact project in `.env.local`. A read-only probe is:

```bash
curl -H "apikey: $SUPABASE_SECRET_KEY" \
  -H "Authorization: Bearer $SUPABASE_SECRET_KEY" \
  "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/orders?select=idempotency_fingerprint&limit=1"
```

A `400` response containing `column orders.idempotency_fingerprint does not exist` means migration 0018 still needs to be run before order writes will work.

Optionally, run `supabase/seed.sql` to add a demo restaurant with a bilingual menu and tables. The demo is published, so you can visit `/r/demo-bistro/t1` without signing in.

> The Supabase CLI is not installed in the current environment. Once available, `supabase db push` can apply the same files. Until then, paste the SQL into the SQL editor.

## 4. Configure environment variables

Copy the example file:

```bash
cp .env.example .env.local
```

Fill in the values from **Project Settings → API**:

| Variable | Where to find it | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL | Safe in the browser |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key (newer projects) | Safe in the browser; RLS protects data |
| `SUPABASE_SECRET_KEY` | Secret key (newer projects) | **Server-only. Never expose or commit.** |
| `NEXT_PUBLIC_APP_URL` | Your public promotion/QR URL | `http://localhost:3000` in development; **required in production** for public QR URLs — request-derived origins are rejected there |
| `NEXT_PUBLIC_PORTAL_URL` | Staff portal URL, e.g. `https://app.platoric.ca` | Optional. The `NEXT_PUBLIC_` prefix is preferred because Next.js inlines it at build time for the Proxy host gate; the URL is not a secret. When set, login and back-office routes only work on this host and staff links use it instead of the public URL. `PORTAL_URL` / `NEXT_PUBLIC_PORTAL_HOST` / `PORTAL_HOST` are fallbacks. |

Older Supabase projects use `NEXT_PUBLIC_SUPABASE_ANON_KEY` instead of the publishable key and `SUPABASE_SERVICE_ROLE_KEY` instead of the secret key. Both naming conventions are supported; if both are set, the legacy name wins. The server also accepts CLI-style `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY`, but **browser variables must have the `NEXT_PUBLIC_` prefix** — add public aliases to `.env.local` (the app cannot expose a non-prefixed variable to the browser).

On Windows PowerShell, use `Copy-Item .env.example .env.local` instead of `cp`. The secret/service-role key is still required for local signup — the user is created through `supabase.auth.signUp`, but the restaurant is created with the server-side admin client after sign-in. **A database password (`NEXT_DB_PASSWORD`) is not an API key** and cannot be used here; copy the secret key from Supabase **Project Settings → API** instead. Stripe and Sentry values can stay blank for now.

In production, a missing or invalid `NEXT_PUBLIC_APP_URL` prevents QR URL generation; the auth callback redirects to `/login?error=config`. If `NEXT_PUBLIC_PORTAL_URL` is set, staff invitations and signup confirmations use it instead. Local development may fall back to the request origin, but production never trusts `Host`/`Origin` headers for these URLs.

For a two-domain deployment, add both hostnames to the same Vercel project, set `NEXT_PUBLIC_APP_URL` to the public promotion domain and `NEXT_PUBLIC_PORTAL_URL` to the staff subdomain, then configure Supabase redirects to use the portal callback URL. The public domain serves `/`, `/r/[slug]`, `/r/[slug]/[table]`, `/r/[slug]/book`, `/offline`, and public API routes; requests for `/login`, `/signup`, and back-office paths are redirected away.

Optional integration environment variables: `STRIPE_SECRET_KEY` enables the card option in owner payment settings, and `POS_ADAPTER=export` plus `POS_EXPORT_URL` enable per-restaurant export mode. Only configured/unconfigured status is shown in the UI; keys and URLs are never sent to the browser.

Production public writes also need `TRUST_PROXY_HEADERS=1` (only when the edge overwrites IP/protocol headers), both Upstash Redis REST values, and preferably a comma-separated `TRUSTED_HOSTS` allowlist. Without a shared store, public order and booking writes fail closed.

Also configure Supabase **Authentication → URL Configuration**: set the Site URL to `http://localhost:3000` and add `http://localhost:3000/auth/callback` to Redirect URLs. For production with a portal, use the portal origin instead. Restart the dev server after changing env files.

## 5. Run the app

```bash
npm run dev
```

Open <http://localhost:3000>. To use the isolated Node 22 development container instead, run `./app.sh start` from Git Bash/WSL or `./app start` from PowerShell and open <http://localhost:3001>. The launcher also provides `local`, `prod`, `down`, and `help` commands.

If Supabase is not configured, the landing page shows a setup checklist instead of failing.

## 6. First-run flow

1. Click **Get started**.
2. Enter a restaurant name, menu slug, owner name, email, and password.
3. The app sends a confirmation email (it no longer auto-confirms) and stores the pending restaurant details on the user.
4. Confirm the link and sign in. The restaurant and owner membership are created on that first confirmed sign-in; if creation fails, `/onboarding` finishes the flow. If your Supabase project has confirmation disabled, signup signs you in inline.
5. You land on the dashboard.

Sign out and sign back in to verify the email/password flow. Staff invitations also require a confirmed email before acceptance.

## 7. Verify tenant isolation (recommended)

After creating two restaurants with two different users, run this in the SQL editor while impersonating each user (or use the app):

```sql
-- As user A, this should only return restaurant A's rows.
select id, name from restaurants;
select id, restaurant_id, name_en from menu_items;
```

RLS policies should prevent cross-tenant reads even if a client sends another restaurant's ID.

## 8. Test the PWA and offline shell

```bash
npm run build
npm run start
```

Then in Chrome DevTools:

1. Application → Service Workers: confirm `/sw.js` is active.
2. Network → **Offline**.
3. Reload a page. The cached shell or `/offline` fallback should appear, and the offline banner should show.

Development mode does not register the service worker on purpose.

## 9. Deploy

### Docker

```bash
docker compose --env-file .env.local up --build -d app
```

See [`docker.md`](docker.md) for build arguments, non-root runtime details, and reverse-proxy requirements.

### Vercel

1. Push the repository to GitHub.
2. Import the project in Vercel.
3. Add the same environment variables (Production and Preview); `NEXT_PUBLIC_APP_URL` must be the public production origin, and `NEXT_PUBLIC_PORTAL_URL` must be the staff portal origin when using a subdomain. Ensure the edge overwrites client-supplied IP headers before enabling public QR writes.
4. Deploy.
5. In Supabase **Authentication → URL Configuration**, add your Vercel domain and `https://your-domain/auth/callback` as a redirect URL.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Landing page shows the setup checklist | Env vars missing or dev server not restarted | Fill `.env.local`, restart `npm run dev` |
| `Invalid API key` | Wrong anon key or URL | Re-copy from Supabase Project Settings → API |
| Signup says email already exists | User was created in a previous attempt | Use another email or delete the user in Supabase Auth |
| Signup says to check your email | Email confirmation is enabled (expected) | Confirm the link; the restaurant is created at first sign-in |
| Signup says too many account requests | Supabase email rate limit was reached | Wait a few minutes; staff invite signup bypasses this limit |
| Invite acceptance says to confirm your email | Invitations require a confirmed address | Confirm the email, then accept the invite |
| Invite/loyalty/status/cash-payment action reports a missing function | Migration 0008 was not applied | Run `0008_db_invariants_and_rpcs.sql` in the SQL editor |
| QR order contact fields are missing or payment controls do not save | Migration 0009 was not applied | Run `0009_order_contact_and_payment_settings.sql` in the SQL editor |
| Card or export mode cannot be enabled | Required server env is absent | Set `STRIPE_SECRET_KEY`, or `POS_ADAPTER=export` with `POS_EXPORT_URL`, then restart |
| QR order returns 403 | Missing `Origin` or no trusted proxy IP in production | Order from the QR page; configure the edge to overwrite IP headers |
| Redirected to `/onboarding` after login | User has no active membership | Create a restaurant, or ask an owner to invite you |
| Invite sign-in lands on onboarding | Invitation return path was lost or a stale owner signup remains | Reopen the original invite link; it carries the return path and skips owner creation |
| Invite signup asks for a restaurant name | Signup page was opened without the invitation token | Open the invite link again; staff signup hides restaurant fields |
| Server sees owner-only screens or a duplicate React key | Active tenant fallback picked another membership row | Clear site cookies, sign in again, and reopen the invitation link; memberships are now filtered by signed-in user and deduplicated |
| Data looks empty for a signed-in user | RLS is working and the user is not a member | Check the `memberships` table |
| Service worker not active | Running in dev, or build not served | Use `npm run build && npm run start` |
| Node engine warnings | Host Node version is older than 22 | Use Node 22 LTS or the Docker environment |

## Useful commands

```bash
./app.sh start     # Dockerized development (Node 22)
./app.sh prod      # Docker production container
./app.sh local     # Host development
./app.sh down      # Stop and remove containers
npm run build      # production build
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit
npm test           # Vitest
```
