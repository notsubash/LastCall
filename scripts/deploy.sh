#!/usr/bin/env bash
# Ship the committed code (HEAD) to the server and (re)start it. Secrets stay on the server in /opt/lastcall/.env.
# Usage: bash scripts/deploy.sh root@<server-ip>
set -euo pipefail
host="${1:?usage: bash scripts/deploy.sh root@<server-ip>}"

git archive --format=tar HEAD | ssh "$host" 'mkdir -p /opt/lastcall && tar -x -C /opt/lastcall'
ssh "$host" 'set -e; cd /opt/lastcall && test -f .env || { echo "missing /opt/lastcall/.env (see README → Deploy)"; exit 1; }
  docker compose up -d --build
  # tar replaces Caddyfile with a new file, and Caddy keeps reading the one it mounted: recreate it when the file changed.
  if ! sha256sum -c --status .caddyfile.sha 2>/dev/null; then
    docker compose up -d --force-recreate --no-deps caddy && sha256sum Caddyfile > .caddyfile.sha
  fi
  docker compose ps'
