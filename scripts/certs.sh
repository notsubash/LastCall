#!/usr/bin/env bash
# Self-signed localhost certificate for local HTTPS (Buffer requires an HTTPS redirect URI).
set -euo pipefail
mkdir -p certs
MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj /CN=localhost -addext subjectAltName=DNS:localhost -keyout certs/localhost.key -out certs/localhost.crt
