# Docker

Docker provides an isolated Node.js 22 runtime without installing Node 22 on the host. The production image uses Next.js standalone output and runs as a non-root user.

## Prerequisites

- Docker Desktop or Docker Engine with the Compose plugin
- A filled `.env.local` (`Copy-Item .env.example .env.local` on Windows)

## Production build and run

```bash
docker compose --env-file .env.local up --build -d app
```

The app is available at <http://localhost:3000>. `--env-file` is required for Compose to pass `NEXT_PUBLIC_*` values as build arguments; those values are inlined into the browser bundle at build time. Rebuild after changing any `NEXT_PUBLIC_*` value. Server-only secrets are read from `.env.local` at runtime and are not copied into the image.

Useful commands:

```bash
docker compose --env-file .env.local logs -f app
docker compose --env-file .env.local restart app
docker compose --env-file .env.local down
docker compose run --rm app node -v   # prints v22.x
```

## Development container

```bash
docker compose --env-file .env.local --profile dev up dev
```

Open <http://localhost:3001>. The source directory is bind-mounted for hot reload. Next.js docs warn that bind mounts can be slow on Docker Desktop hosts, so native `npm run dev` is still preferred on Windows and macOS.

## Production trust settings

Put the app behind a reverse proxy that terminates TLS and **overwrites** `X-Real-IP`, `X-Forwarded-For`, and `X-Forwarded-Proto`. Then set:

```dotenv
TRUST_PROXY_HEADERS=1
TRUSTED_HOSTS=platoric.ca,www.platoric.ca,app.platoric.ca
UPSTASH_REDIS_REST_URL=...
UPSTASH_REDIS_REST_TOKEN=...
```

`TRUSTED_HOSTS` is optional but recommended to prevent Host-header confusion. Public order/booking writes reject requests with an untrusted or unknown IP in production, and rate limiting for writes requires shared Upstash Redis; without it, writes fail closed.

## Migrations and Supabase

The container runs the web app only. Apply Supabase migrations separately as described in [`setup.md`](setup.md); the Supabase auto-push workflow is intentionally not used.
