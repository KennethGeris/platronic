#!/usr/bin/env bash
# Small launcher for Platoric's Docker and local development environments.
# Run from Git Bash or WSL: ./app.sh start
# PowerShell users can use the app.ps1 wrapper: ./app start

set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

ENV_FILE="$ROOT_DIR/.env.local"

usage() {
  cat <<'USAGE'
Usage: ./app.sh <command>       (PowerShell: ./app <command>)

Commands:
  start       Start Dockerized dev at http://localhost:3001 (container port 3000)
  prod        Build and start the production container at http://localhost:3000
  local       Start the host dev server with npm run dev at http://localhost:3000
  stop        Stop running containers without removing them
  down        Stop and remove containers and the Compose network
  restart     Restart the production container
  logs [svc]  Follow logs; detects a running dev/prod service by default
  status      Show Compose service status
  node [args] Run Node in the production image (default: node -v)
  check       Run lint, typecheck, tests, and build
  help        Show this message

Examples:
  ./app.sh start     # Dockerized local development
  ./app.sh prod      # Production image
  ./app.sh local     # Native host development
  ./app.sh node -v   # Confirm the container runs Node 22
USAGE
}

ensure_env() {
  if [[ ! -f "$ENV_FILE" ]]; then
    cp "$ROOT_DIR/.env.example" "$ENV_FILE"
    printf 'Created .env.local from .env.example; fill in your values before using Supabase.\n' >&2
  fi
}

require_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    printf 'Docker is required for this command.\n' >&2
    exit 1
  fi
  if ! docker compose version >/dev/null 2>&1; then
    printf 'Docker Compose v2 is required for this command.\n' >&2
    exit 1
  fi
}

compose() {
  # Keep the profile-enabled dev service visible to stop/down/logs/status too.
  docker compose --env-file "$ENV_FILE" --profile dev "$@"
}

command_name="${1:-help}"
if (( $# > 0 )); then
  shift
fi

case "$command_name" in
  start)
    require_docker
    ensure_env
    printf 'Dockerized dev host URL: http://localhost:3001 (Next.js logs show container port 3000).\n'
    compose up --build dev
    ;;
  prod)
    require_docker
    ensure_env
    compose up --build -d app
    printf 'Production app: http://localhost:3000\n'
    ;;
  local)
    ensure_env
    npm run dev
    ;;
  stop)
    require_docker
    ensure_env
    compose stop
    ;;
  down)
    require_docker
    ensure_env
    compose down
    ;;
  restart)
    require_docker
    ensure_env
    compose restart app
    ;;
  logs)
    require_docker
    ensure_env
    service="${1:-}"
    if [[ -z "$service" ]]; then
      if compose ps --status running --services | grep -qx "dev"; then
        service="dev"
      else
        service="app"
      fi
    fi
    compose logs -f "$service"
    ;;
  status)
    require_docker
    ensure_env
    compose ps
    ;;
  node)
    require_docker
    ensure_env
    if (( $# == 0 )); then
      set -- -v
    fi
    compose run --rm app node "$@"
    ;;
  check)
    npm run lint
    npm run typecheck
    npm test -- --run
    npm run build
    ;;
  help|--help|-h)
    usage
    ;;
  *)
    printf 'Unknown command: %s\n\n' "$command_name" >&2
    usage >&2
    exit 1
    ;;
esac
