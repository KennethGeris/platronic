# Platoric

Restaurant management for local communities — a multi-restaurant, cloud-hosted web app for staff ordering, guest QR ordering and booking, live floor plans, table sessions, split bills, menus, inventory, reservations, staff, loyalty, and reporting. Designed for the tablets and phones a restaurant already owns, with bilingual English/French UI and offline-tolerant order taking.

> **Status:** Phases 1–6 are committed on `master`; Phase 6 landed in `e72ec66` and `3e244d1` (live floor, sessions, bills, and editable floor-plan seat counts); the current tree adds optional French menu copy, menu-item performance metrics, configurable opening hours, closed days, guest map links, a restaurant default tax rate with optional item overrides, and default-on removable modifiers. Automated lint, typecheck, 293 tests, and build pass. Manual Supabase SQL verification, browser/PWA checks, and production config remain. See [`docs/progress.md`](docs/progress.md) for the live checklist, [`docs/tech-design.md`](docs/tech-design.md) for architecture, and [`docs/product-strategy.md`](docs/product-strategy.md) for scope and pricing.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router) + React 19 + TypeScript |
| Styling | Tailwind CSS v4 + small in-repo UI primitives |
| Database / Auth | Supabase (Postgres, Auth, Realtime, Storage) |
| Client data | TanStack Query |
| Offline | Hand-written service worker + Dexie (IndexedDB) outbox |
| i18n | next-intl (English + French, cookie-based locale) |
| Payments | Cash + Stripe (Interac supported in Canada); adapter for future gateways |
| Hosting | Vercel or Docker (Node 22 image) + Supabase Cloud |

## Quick start

```bash
npm install
cp .env.example .env.local   # then fill in your Supabase keys
npm run dev
```

Open <http://localhost:3000>. Without Supabase credentials the landing page shows a setup checklist instead of crashing.

For an isolated Node 22 container (no host Node install), use the launcher script. PowerShell users can run `./app`; Git Bash/WSL users run `./app.sh`:

```powershell
./app start        # Dockerized development at http://localhost:3001
./app local        # Native host development at http://localhost:3000
./app prod         # Production container at http://localhost:3000
./app help         # All commands
```

```bash
./app.sh start     # Same commands from Git Bash or WSL
```

The script creates `.env.local` from `.env.example` if needed and wraps the Compose commands in [`docs/docker.md`](docs/docker.md). Next.js logs `localhost:3000` inside the dev container; Compose publishes that port as `localhost:3001` on the host, so use port 3001 when `./app start` is running.

For production, set `NEXT_PUBLIC_PORTAL_URL` to a staff subdomain to keep sign-in and back-office routes off the public promotion domain. See [`docs/setup.md`](docs/setup.md) for the two-domain configuration.

Full instructions: [`docs/setup.md`](docs/setup.md).

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Vitest unit tests |

## Repository layout

```
src/
  app/                 Next.js App Router routes
  components/          Shared UI, app shell, offline banner
  i18n/                Locale config, request config, locale action
  lib/                 Supabase clients, auth, domain helpers
  messages/            en.json / fr.json dictionaries
  types/               Database and domain types
supabase/
  migrations/          SQL schema + RLS policies
  seed.sql             Optional demo restaurant and menu
docs/                  Tech design, setup, progress
public/                Service worker, PWA icons
```

## Documentation

- [Tech design](docs/tech-design.md) — architecture, data model, offline strategy, security, roadmap
- [Ecosystem map](docs/ecosystem.md) — Mermaid visual index of system, tenant flow, data model, roadmap, and product surface
- [Product strategy](docs/product-strategy.md) — positioning, benchmark stance, pricing hypothesis, and next bets
- [Setup](docs/setup.md) — Supabase, environment variables, migrations, PWA testing, deployment
- [Docker](docs/docker.md) — isolated Node 22 development and production containers
- [Progress](docs/progress.md) — phase checklist and session log
- [Verification checklist](docs/verification-checklist.md) — manual SQL, browser, offline/PWA, and deployment checks
