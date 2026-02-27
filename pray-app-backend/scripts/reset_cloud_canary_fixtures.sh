#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"

echo "Resetting cloud canary fixtures..."

psql "$DATABASE_URL" <<'SQL'
DELETE FROM notifications
WHERE user_id IN (
  SELECT id FROM users WHERE full_name IN ('Cloud SMS Canary', 'Cloud PUSH Canary')
);

DELETE FROM user_notification_preferences
WHERE user_id IN (
  SELECT id FROM users WHERE full_name IN ('Cloud SMS Canary', 'Cloud PUSH Canary')
);

DELETE FROM users
WHERE full_name IN ('Cloud SMS Canary', 'Cloud PUSH Canary');
SQL

echo "Cloud canary fixtures reset complete."
