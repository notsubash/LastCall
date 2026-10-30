#!/usr/bin/env bash
# Ship the committed code (HEAD) to the server and (re)start it. Secrets stay on the server in /opt/lastcall/.env.
# Usage: bash scripts/deploy.sh root@<server-ip>
set -euo pipefail
host="${1:?usage: bash scripts/deploy.sh root@<server-ip>}"

git archive --format=tar HEAD | ssh "$host" 'mkdir -p /opt/lastcall && tar -x -C /opt/lastcall'
ssh "$host" 'cd /opt/lastcall && test -f .env || { echo "missing /opt/lastcall/.env (see README → Deploy)"; exit 1; }
  docker compose up -d --build && docker compose ps'
