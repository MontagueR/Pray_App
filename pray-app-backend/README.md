# Pray! App Backend (Phase 1 Scaffold)

This is the initial implementation scaffold aligned to:
- `/Users/robertmontague/Desktop/Pray App - Codex/PHASE0_DATA_MODEL.md`
- `/Users/robertmontague/Desktop/Pray App - Codex/PHASE0_API_CONTRACT.md`
- `/Users/robertmontague/Desktop/Pray App - Codex/PHASE0_LIGHTSAIL_DEPLOYMENT_BLUEPRINT.md`

## What is included now

- TypeScript + Express API skeleton
- Phase 1 auth route implementation under `/v1/auth` (DB-backed):
  - register + phone verify
  - login + MFA challenge
  - trusted device refresh-token rotation
  - forgot-password OTP flow
  - admin bootstrap token create/claim
  - admin invite acceptance
- Admin user management endpoints under `/v1/admin/users`:
  - list users
  - update immutable user profile fields (`fullName`, `phone`)
  - update `accountStatus`
- Admin onboarding endpoint under `/v1/admin/invites`:
  - create one-time admin invite token for a phone number
- Admin reporting endpoints under `/v1/admin/reports`:
  - `GET /usage` (period/scope aggregate metrics)
  - `GET /activity-log` (audit log filtering)
- Health endpoints:
  - `GET /v1/health/live`
  - `GET /v1/health/ready`
- SQL migration for Phase 1 core entities:
  - users
  - user_notification_preferences
  - trusted_devices
  - otp_events
  - auth_login_challenges
  - admin_audit_log
  - groups
  - prayers
  - prayer_group_targets
  - hidden_prayers
  - prayer_events
  - group_memberships
- Docker Compose for local Postgres + Redis + API container
- Authenticated `/v1/me` endpoints for profile and notification preference management
- Core prayer endpoints under `/v1/prayers`:
  - `GET /feed`
  - `POST /`
  - `POST /:id/pray`
  - `POST /:id/hide`
  - `POST /:id/status`
  - `POST /:id/attachments/presign`
  - `POST /:id/attachments/commit`
  - `DELETE /:id/attachments/:attachmentId`
- Group membership lifecycle endpoints under `/v1/groups`:
  - `GET /` (directory)
  - `POST /:id/join-requests`
  - `GET /:id/join-requests`
  - `POST /:id/join-requests/:userId/approve`
  - `POST /:id/join-requests/:userId/deny`
  - `POST /:id/members/:userId/promote-coordinator`
  - `POST /:id/members/:userId/demote-member`
  - `POST /:id/members/:userId/remove`
- Group proposal endpoints under `/v1/group-proposals`:
  - `POST /` (submit proposal)
  - `GET /` (admin list/filter proposals)
  - `POST /:id/approve` (admin approves and creates group)
  - `POST /:id/deny` (admin denies proposal)
- Moderation endpoints under `/v1/moderation`:
  - `POST /prayers/:id/report`
  - `POST /prayers/:id/archive`
  - `POST /prayers/:id/dismiss`
- Notification endpoints under `/v1/notifications`:
  - `GET /` (user notifications list)
- Notification worker script:
  - `npm run worker:notifications`
  - retry/backoff supported via `retry_count`, `last_error`, and `scheduled_at`
- Basic schema validation tests under `test/`
- Integration test scaffold under `test/integration` (requires `INTEGRATION_DATABASE_URL`)

## Run locally (Docker)

```bash
cd "/Users/robertmontague/Desktop/Pray App - Codex/pray-app-backend"
docker compose up -d --build
```

API should be available at:
- `http://localhost:3000/v1/health/live`

## Apply migration

If running from host with `psql` installed:

```bash
cd "/Users/robertmontague/Desktop/Pray App - Codex/pray-app-backend"
export DATABASE_URL='postgres://pray:pray_local_password@localhost:5432/pray_app'
./scripts/migrate.sh
```

If using a psql Docker container:

```bash
docker run --rm --network host -v "$PWD":/app -w /app postgres:15-alpine \
  sh -c 'DATABASE_URL="postgres://pray:pray_local_password@localhost:5432/pray_app" ./scripts/migrate.sh'
```

## Run API in dev mode (without Docker API service)

```bash
npm install
cp .env.example .env
npm run dev
```

## Tests

```bash
npm test
npm run test:integration
```

## Release Note (2026-02-27)

- Security/consistency fix: refresh-token hashing now pre-hashes JWT values before bcrypt compare.
- Operational impact: previously issued refresh sessions are invalidated by this change; users should re-authenticate.

## Verification Mitigation Order

Run these in order to mitigate local install instability:

1. Generate and commit lockfile in a stable networked environment:

```bash
./scripts/generate_lockfile.sh
```

If Docker is unavailable, the script falls back to host `npm`.

2. Use deterministic installs everywhere:

```bash
npm ci
```

3. Run local container verification (host-independent):

```bash
./scripts/verify_in_container.sh
```

If Docker is unavailable, the script falls back to host `npm ci`, `npm run typecheck`, and `npm test`.

4. Rely on CI for merge gating:
- Workflow file: `pray-app-backend/.github/workflows/ci.yml`
- CI runs migrations, typecheck, schema tests, and integration tests.

## Next implementation tasks

1. Run full DB-backed integration suite (`INTEGRATION_DATABASE_URL` configured) and CI workflow.
2. Add alert wiring in monitoring stack using `OPERATIONS_RUNBOOK.md`.
3. Add end-to-end canary pipeline for notification providers.
4. Add canary trend dashboard (success rate + provider error classes).
5. Add cloud DB fixture retention policy for historical canary audit records.

## Cloud Integration Canary

- Workflow: `pray-app-backend/.github/workflows/cloud-integration.yml`
- Script: `pray-app-backend/scripts/cloud_canary.sh`
- Fixture reset script: `pray-app-backend/scripts/reset_cloud_canary_fixtures.sh`
- Purpose: run provider-backed non-prod canary checks (DB + worker + real Twilio/APNs/S3 credentials).
- Secret rotation automation: `pray-app-backend/scripts/rotate_provider_secrets.sh`
- Secret onboarding guide: `pray-app-backend/CLOUD_SECRET_PROVISIONING.md`

## Admin bootstrap

Preferred flow (no manual SQL) when no admins exist:

```bash
# 1) Configure bootstrap secret in .env
export ADMIN_BOOTSTRAP_SECRET='replace-with-strong-secret'

# 2) Create one-time bootstrap token
curl -X POST http://localhost:3000/v1/auth/admin/bootstrap/create \
  -H 'content-type: application/json' \
  -d '{"secret":"replace-with-strong-secret"}'

# 3) Claim token while authenticated as the desired first admin user
curl -X POST http://localhost:3000/v1/auth/admin/bootstrap/claim \
  -H "authorization: Bearer <access-token>" \
  -H 'content-type: application/json' \
  -d '{"token":"<bootstrap-token>"}'
```

Legacy fallback (manual SQL):

```bash
export DATABASE_URL='postgres://pray:pray_local_password@localhost:5432/pray_app'
psql "$DATABASE_URL" -c "UPDATE users SET is_admin = true WHERE phone_e164 = '+1YOURPHONE';"
```
