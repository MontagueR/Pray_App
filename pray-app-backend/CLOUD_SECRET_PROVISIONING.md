# Cloud Secret Provisioning Guide

This guide covers secure onboarding for `backend-cloud-integration`.

## Scope

Configure secrets at GitHub Environment scope (recommended), not repository-wide, for least privilege.

Workflow reference:
- `.github/workflows/cloud-integration.yml`

## Required Environment Secrets

Database/auth:
- `CLOUD_INTEGRATION_DATABASE_URL`
- `CLOUD_JWT_ACCESS_SECRET`
- `CLOUD_JWT_REFRESH_SECRET`

Twilio:
- `CLOUD_TWILIO_ACCOUNT_SID`
- `CLOUD_TWILIO_AUTH_TOKEN`
- `CLOUD_TWILIO_MESSAGING_SERVICE_SID` or `CLOUD_TWILIO_FROM_NUMBER`

APNs:
- `CLOUD_APNS_TEAM_ID`
- `CLOUD_APNS_KEY_ID`
- `CLOUD_APNS_BUNDLE_ID`
- `CLOUD_APNS_PRIVATE_KEY`

S3:
- `CLOUD_S3_REGION`
- `CLOUD_S3_BUCKET`
- `CLOUD_AWS_ACCESS_KEY_ID`
- `CLOUD_AWS_SECRET_ACCESS_KEY`

Canary targets:
- `CLOUD_CANARY_SMS_PHONE` (optional if SMS canary enabled)
- `CLOUD_CANARY_PUSH_DEVICE_TOKEN` (optional if PUSH canary enabled)
- `CLOUD_CANARY_NOTIFY_WEBHOOK` (optional ops channel webhook)

## Rotation Procedure

1. Generate new provider credentials in Twilio/APNs/AWS.
2. Export new values in a secure local shell.
3. Dry run script:
```bash
./scripts/rotate_provider_secrets.sh --repo <owner/repo> --env <environment> --dry-run
```
4. Apply secret rotation:
```bash
./scripts/rotate_provider_secrets.sh --repo <owner/repo> --env <environment>
```
5. Trigger `backend-cloud-integration` manually.
6. Validate workflow success and `providerErrors` stay within baseline.
7. Revoke old provider credentials only after canary success.

## Security Controls

- Never commit secret values to repo files.
- Keep APNs private key in a secure secret manager; load into shell only during rotation.
- Restrict environment access to release/admin maintainers.
- Require approvals for environment deployments where possible.
- Audit secret update events monthly.
