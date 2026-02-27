# Open Issues Log

Track unresolved items discovered during implementation. Keep this file updated as work proceeds.

## Active

- None currently tracked.

## Recently Resolved

1. Twilio Verify provider reference persistence
- Resolution date: 2026-02-26
- What changed: OTP send now persists Twilio verification SID in `otp_events.provider_ref` using `TWILIO_VERIFY:<sid>` format, and verification reuses that SID when available.
- Confidence: Unit tests now cover provider-ref mapping and verification payload behavior.

2. Admin bootstrap + invite onboarding flow
- Resolution date: 2026-02-26
- What changed: Added one-time bootstrap token creation/claim endpoints and admin invite create/accept endpoints with token hashing, expiry checks, phone-match enforcement, and admin audit logging.
- Confidence: Integration tests now cover first-admin bootstrap claim and invite acceptance behavior.

3. API test depth for Twilio provider error mapping
- Resolution date: 2026-02-26
- What changed: Added Twilio error-classification mapping (rate-limit vs rejected vs unavailable) and mocked unit tests asserting provider error-code/status mapping behavior.
- Confidence: Auth provider error-path mapping is now deterministic and covered by unit tests.

4. Group membership role/contention coverage
- Resolution date: 2026-02-26
- What changed: Added integration tests for coordinator-vs-group-admin membership protection and concurrent approve/deny handling on the same pending request.
- Confidence: Group governance behavior is now covered for key role-protection and contention scenarios.

5. Group proposal burst-contention coverage
- Resolution date: 2026-02-26
- What changed: Added high-contention multi-admin approval integration test asserting exactly one approval succeeds, one group is created, and one approval audit entry is written under burst concurrency.
- Confidence: Proposal approval path is now covered for multi-request contention behavior beyond two concurrent approvals.

6. Reporting depth for high-volume aggregation/pagination
- Resolution date: 2026-02-26
- What changed: Added high-volume usage aggregation integration coverage (large prayer/event fixture with status and duration assertions), complementing existing high-volume activity-log pagination coverage.
- Confidence: Reporting now has stronger large-dataset correctness coverage for both aggregation and pagination paths.

7. Moderation dismissal + reviewer notes workflow
- Resolution date: 2026-02-26
- What changed: Added moderation dismissal endpoint, reviewer-note persistence for both dismissal and archive resolution, and integration coverage for admin/coordinator permission boundaries with audit detail expansion.
- Confidence: Moderation lifecycle now covers both `OPEN -> RESOLVED` and `OPEN -> DISMISSED` with reviewer context.

8. Notification scheduling DST precision
- Resolution date: 2026-02-26
- What changed: Added deterministic DST spring-forward and fall-back fixtures for digest scheduling, including assertions for missing/repeated local times.
- Confidence: Digest schedule behavior is now explicitly covered across DST transition edge cases.

9. Notification delivery provider depth
- Resolution date: 2026-02-26
- What changed: Replaced PUSH placeholder with APNs HTTP/2 delivery path (token-based), added Twilio/APNs retryability classification, and added worker provider-error counters for observability.
- Confidence: Delivery pipeline now has concrete provider behavior and attributed error metrics for retry/failure analysis.

10. Attachment storage error mapping depth
- Resolution date: 2026-02-26
- What changed: Added explicit S3 failure-mode mapping for presign/verify operations (permission denied, timeout, missing object, and generic fallbacks) with unit test coverage.
- Confidence: Attachment storage failures now produce deterministic, actionable API errors instead of generic upstream exceptions.

11. Delivery worker failure-injection depth
- Resolution date: 2026-02-26
- What changed: Added test-only custom provider error injection (`__testError`) and integration coverage that validates provider-specific error counters (`APNS_*`, `TWILIO_*`) in worker batch summaries.
- Confidence: Worker observability paths are now testable under deterministic provider-failure scenarios without external provider dependencies.

12. Cloud integration canary stage scaffold
- Resolution date: 2026-02-26
- What changed: Added `cloud-integration` workflow and guarded `scripts/cloud_canary.sh` to run non-prod provider-backed canary checks (DB migrations + worker notification delivery path) when cloud secrets are configured.
- Confidence: A repeatable non-prod cloud verification lane now exists and can be enabled without affecting normal CI.

13. Lockfile/install reliability unblock
- Resolution date: 2026-02-27
- What changed: Generated `package-lock.json`, added Docker-less fallback paths in lockfile/verification scripts, and verified host-path `npm ci` + `npm run typecheck` + `npm test` execution.
- Confidence: Deterministic install and baseline verification path are now operational.

14. Provider secret rotation automation + secure provisioning docs
- Resolution date: 2026-02-27
- What changed: Added `scripts/rotate_provider_secrets.sh` (GitHub environment secret rotation via `gh`) and `CLOUD_SECRET_PROVISIONING.md` with scope, required secrets, and secure onboarding/rotation procedure.
- Confidence: Provider credential lifecycle now has an automated and documented operational path.

15. Cloud canary summary notifications + fixture reset automation
- Resolution date: 2026-02-27
- What changed: Added canary summary output/step summary reporting, optional webhook notifications via `CLOUD_CANARY_NOTIFY_WEBHOOK`, and automated fixture cleanup via `scripts/reset_cloud_canary_fixtures.sh`.
- Confidence: Cloud canary runs now provide actionable summaries and avoid fixture accumulation/drift over repeated executions.

16. Integration hardening + auth refresh token rotation correctness
- Resolution date: 2026-02-27
- What changed: Fixed async admin middleware wiring, stabilized integration boundary/worker tests, and corrected refresh-token hash handling by pre-hashing JWT tokens before bcrypt compare to avoid 72-byte truncation edge cases.
- Confidence: Full integration suite now passes consistently (`38/38`) against the Lightsail-backed test database.
