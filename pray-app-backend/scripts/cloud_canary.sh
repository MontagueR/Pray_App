#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"

if [[ -z "${CLOUD_CANARY_SMS_PHONE:-}" && -z "${CLOUD_CANARY_PUSH_DEVICE_TOKEN:-}" ]]; then
  echo "No canary channels configured. Set CLOUD_CANARY_SMS_PHONE and/or CLOUD_CANARY_PUSH_DEVICE_TOKEN."
  exit 0
fi

PASSWORD_HASH='$2b$12$KIXj7N6w4Q4f8hGCm6jH7eW6hYTRh2f9MAB0H9fE0N8mNhlZldJjG'
TIMESTAMP="$(date +%s)"
SMS_NOTIFICATION_ID=""
PUSH_NOTIFICATION_ID=""
SUMMARY_FILE="${CLOUD_CANARY_SUMMARY_FILE:-cloud_canary_summary.txt}"
STATUS="passed"
SUMMARY_LINES=()

echo "Preparing cloud canary fixtures..."

if [[ -n "${CLOUD_CANARY_SMS_PHONE:-}" ]]; then
  SMS_NOTIFICATION_ID="$(
    psql "$DATABASE_URL" -At <<SQL
WITH selected_user AS (
  INSERT INTO users (id, full_name, phone_e164, password_hash, is_phone_verified, account_status)
  VALUES (gen_random_uuid(), 'Cloud SMS Canary', '${CLOUD_CANARY_SMS_PHONE}', '${PASSWORD_HASH}', true, 'ACTIVE')
  ON CONFLICT (phone_e164) DO UPDATE SET updated_at = now()
  RETURNING id
),
effective_user AS (
  SELECT id FROM selected_user
  UNION ALL
  SELECT id FROM users WHERE phone_e164 = '${CLOUD_CANARY_SMS_PHONE}'
  LIMIT 1
)
INSERT INTO notifications (id, user_id, kind, channel, delivery_mode, payload_json, status, scheduled_at)
SELECT gen_random_uuid(), id, 'PRAYER_ACTIVITY', 'SMS', 'IMMEDIATE', '{"type":"PRAYER_ACTIVITY","outwardIdentity":"NAMED"}'::jsonb, 'PENDING', now()
FROM effective_user
RETURNING id;
SQL
  )"
fi

if [[ -n "${CLOUD_CANARY_PUSH_DEVICE_TOKEN:-}" ]]; then
  PUSH_PHONE="+1555${TIMESTAMP: -7}"
  PUSH_NOTIFICATION_ID="$(
    psql "$DATABASE_URL" -At <<SQL
WITH selected_user AS (
  INSERT INTO users (id, full_name, phone_e164, password_hash, is_phone_verified, account_status)
  VALUES (gen_random_uuid(), 'Cloud PUSH Canary', '${PUSH_PHONE}', '${PASSWORD_HASH}', true, 'ACTIVE')
  RETURNING id
)
INSERT INTO notifications (id, user_id, kind, channel, delivery_mode, payload_json, status, scheduled_at)
SELECT gen_random_uuid(), id, 'PRAYER_ACTIVITY', 'PUSH', 'IMMEDIATE',
       jsonb_build_object('type', 'PRAYER_ACTIVITY', 'outwardIdentity', 'NAMED', 'deviceToken', '${CLOUD_CANARY_PUSH_DEVICE_TOKEN}'),
       'PENDING', now()
FROM selected_user
RETURNING id;
SQL
  )"
fi

echo "Running notification worker canary batch..."
npm run worker:notifications

FAILED=0

check_notification_status() {
  local notification_id="$1"
  local channel="$2"

  local row
  row="$(psql "$DATABASE_URL" -At -c "SELECT status, COALESCE(last_error, ''), retry_count FROM notifications WHERE id = '${notification_id}'")"
  local status
  local last_error
  local retry_count

  status="$(echo "$row" | cut -d '|' -f1)"
  last_error="$(echo "$row" | cut -d '|' -f2)"
  retry_count="$(echo "$row" | cut -d '|' -f3)"

  echo "[${channel}] notification=${notification_id} status=${status} retry_count=${retry_count} error=${last_error}"

  if [[ "$status" == "FAILED" || "$status" == "SKIPPED" ]]; then
    FAILED=1
  fi

  SUMMARY_LINES+=("${channel}|${notification_id}|${status}|${retry_count}|${last_error}")
}

if [[ -n "$SMS_NOTIFICATION_ID" ]]; then
  check_notification_status "$SMS_NOTIFICATION_ID" "SMS"
fi

if [[ -n "$PUSH_NOTIFICATION_ID" ]]; then
  check_notification_status "$PUSH_NOTIFICATION_ID" "PUSH"
fi

if [[ $FAILED -ne 0 ]]; then
  STATUS="failed"
  echo "Cloud provider canary failed."
fi

{
  echo "status=${STATUS}"
  for line in "${SUMMARY_LINES[@]:-}"; do
    echo "$line"
  done
} > "$SUMMARY_FILE"

if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  {
    echo "### Cloud Canary Result"
    echo ""
    echo "- Status: **${STATUS}**"
    for line in "${SUMMARY_LINES[@]:-}"; do
      channel="$(echo "$line" | cut -d '|' -f1)"
      notification_id="$(echo "$line" | cut -d '|' -f2)"
      status="$(echo "$line" | cut -d '|' -f3)"
      retry_count="$(echo "$line" | cut -d '|' -f4)"
      error="$(echo "$line" | cut -d '|' -f5)"
      echo "- ${channel}: id=${notification_id} status=${status} retries=${retry_count} error=${error}"
    done
  } >> "$GITHUB_STEP_SUMMARY"
fi

if [[ "$STATUS" == "failed" ]]; then
  exit 1
fi

echo "Cloud provider canary passed."
