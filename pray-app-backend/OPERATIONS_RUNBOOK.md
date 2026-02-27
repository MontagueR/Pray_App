# Pray! Backend Operations Runbook

## Notification Delivery Observability

Track worker batch output from `processNotificationsBatch` and alert on:

- `failed > 0` for 3 consecutive runs.
- `retried / scanned > 0.2` sustained over 15 minutes.
- `providerErrors.APNS_*` spikes after deploy.
- `providerErrors.TWILIO_*` spikes or sustained `TWILIO_RATE_LIMIT`.

Recommended dashboard panels:

1. Batch volume: `scanned`, `sent`, `failed`, `retried`, `skipped`.
2. Provider error codes: top `providerErrors.*` by count.
3. Retry exhaustion count: notifications ending in `FAILED` with `retry_count > 0`.
4. Delivery latency: `sent_at - created_at` percentile by channel.

## Cloud Canary Workflow

- Workflow file: `pray-app-backend/.github/workflows/cloud-integration.yml`
- Canary script: `pray-app-backend/scripts/cloud_canary.sh`
- Fixture reset script: `pray-app-backend/scripts/reset_cloud_canary_fixtures.sh`
- Trigger:
  - manual (`workflow_dispatch`)
  - weekly schedule (Monday 09:00 UTC)

Required GitHub secrets:

- `CLOUD_INTEGRATION_DATABASE_URL`
- `CLOUD_JWT_ACCESS_SECRET`
- `CLOUD_JWT_REFRESH_SECRET`
- `CLOUD_CANARY_SMS_PHONE` (optional if using SMS canary)
- `CLOUD_CANARY_PUSH_DEVICE_TOKEN` (optional if using PUSH canary)
- `CLOUD_TWILIO_ACCOUNT_SID`
- `CLOUD_TWILIO_AUTH_TOKEN`
- `CLOUD_TWILIO_MESSAGING_SERVICE_SID` or `CLOUD_TWILIO_FROM_NUMBER`
- `CLOUD_APNS_TEAM_ID`
- `CLOUD_APNS_KEY_ID`
- `CLOUD_APNS_BUNDLE_ID`
- `CLOUD_APNS_PRIVATE_KEY`
- `CLOUD_S3_REGION`
- `CLOUD_S3_BUCKET`
- `CLOUD_AWS_ACCESS_KEY_ID`
- `CLOUD_AWS_SECRET_ACCESS_KEY`
- `CLOUD_CANARY_NOTIFY_WEBHOOK` (optional: ops channel summary notifications)

Canary workflow behavior:

1. runs migrations,
2. executes provider canary checks,
3. posts summary to webhook when configured,
4. always resets canary fixtures.

## Provider Failure Injection

In test mode, use payload `__testOutcome` to force worker behavior:

- `SENT`
- `RETRY`
- `FAILED`
- `SKIPPED`

Scenarios to run before production changes:

1. 20% forced `RETRY` over a batch and verify exponential backoff.
2. forced `FAILED` with max retries reached and verify terminal state.
3. mixed `PUSH` + `SMS` batch and verify per-provider error counters.

## APNs Credential Rotation

1. Create new APNs key in Apple Developer account.
2. Update environment:
   - `APNS_TEAM_ID`
   - `APNS_KEY_ID`
   - `APNS_BUNDLE_ID`
   - `APNS_PRIVATE_KEY`
3. Deploy to non-prod with `APNS_USE_SANDBOX=true` and send canary pushes.
4. Verify no spike in `providerErrors.APNS_*`.
5. Promote to production environment and monitor for 30 minutes.
6. Revoke old APNs key only after production canary success.

## Twilio Operational Guardrails

1. Ensure one sender strategy is configured:
   - `TWILIO_MESSAGING_SERVICE_SID` preferred, or
   - `TWILIO_FROM_NUMBER`
2. Watch rate-limit error counters (`TWILIO_RATE_LIMIT`).
3. If rate limited:
   - increase digest usage where acceptable,
   - spread retries with higher `NOTIFICATION_BASE_RETRY_SECONDS`,
   - request throughput adjustment from Twilio.
