#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"

while IFS= read -r file; do
  echo "Applying migration: $file"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$file"
done < <(find db/migrations -type f -name "*.sql" | sort)

echo "All migrations applied."
