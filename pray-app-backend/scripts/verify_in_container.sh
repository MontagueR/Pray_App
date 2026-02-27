#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ ! -f "$ROOT_DIR/package-lock.json" ]]; then
  echo "Missing package-lock.json. Generate lockfile in a network-enabled environment first."
  exit 1
fi

if command -v docker >/dev/null 2>&1; then
  docker run --rm \
    -e NODE_ENV=test \
    -e JWT_ACCESS_SECRET=local-access-secret \
    -e JWT_REFRESH_SECRET=local-refresh-secret \
    -v "$ROOT_DIR":/app \
    -w /app \
    node:20-alpine \
    sh -lc "npm ci && npm run typecheck && npm test"
else
  echo "Docker not found. Falling back to host verification."
  (
    cd "$ROOT_DIR"
    export NODE_ENV=test
    export JWT_ACCESS_SECRET=local-access-secret
    export JWT_REFRESH_SECRET=local-refresh-secret
    npm ci
    npm run typecheck
    npm test
  )
fi
