#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if command -v docker >/dev/null 2>&1; then
  # Use a clean Node container to generate deterministic lockfile.
  docker run --rm \
    -v "$ROOT_DIR":/app \
    -w /app \
    node:20-alpine \
    sh -lc "npm install --package-lock-only --ignore-scripts"
elif command -v npm >/dev/null 2>&1; then
  echo "Docker not found. Falling back to host npm for lockfile generation."
  (cd "$ROOT_DIR" && npm install --package-lock-only --ignore-scripts)
else
  echo "Neither docker nor npm is available to generate package-lock.json."
  exit 1
fi

echo "Generated package-lock.json. Review and commit it."
