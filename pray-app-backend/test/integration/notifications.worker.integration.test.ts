import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createIntegrationPool, integrationEnabled, resetIntegrationData, seedUser } from './helpers.js';

const enabled = integrationEnabled();
const maybeTest = enabled ? test : test.skip;

function ensureWorkerEnv() {
  process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
  process.env.DATABASE_URL = process.env.DATABASE_URL ?? process.env.INTEGRATION_DATABASE_URL;
  process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET ?? 'integration-access-secret';
  process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET ?? 'integration-refresh-secret';
  process.env.NOTIFICATION_PROVIDER_MODE = process.env.NOTIFICATION_PROVIDER_MODE ?? 'mock';
}

maybeTest('notifications processor handles sent, retry, and failed outcomes', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const user = await seedUser(pool);

  const now = new Date().toISOString();
  await pool.query(
    `INSERT INTO notifications (id, user_id, kind, channel, delivery_mode, payload_json, status, scheduled_at)
     VALUES
       ($1, $4, 'PRAYER_ACTIVITY', 'PUSH', 'IMMEDIATE', $7::jsonb, 'PENDING', $8),
       ($2, $4, 'PRAYER_ACTIVITY', 'SMS', 'IMMEDIATE', $5::jsonb, 'PENDING', $8),
       ($3, $4, 'PRAYER_ACTIVITY', 'SMS', 'IMMEDIATE', $6::jsonb, 'PENDING', $8)`,
    [
      randomUUID(),
      randomUUID(),
      randomUUID(),
      user.userId,
      JSON.stringify({ __testOutcome: 'RETRY' }),
      JSON.stringify({ __testOutcome: 'FAILED' }),
      JSON.stringify({ __testOutcome: 'SENT' }),
      now
    ]
  );

  ensureWorkerEnv();
  process.env.NOTIFICATION_MAX_RETRIES = '1';
  process.env.NOTIFICATION_BASE_RETRY_SECONDS = '1';
  const { processNotificationsBatch } = await import('../../src/workers/notifications.processor.js');

  const firstRun = await processNotificationsBatch(10);
  assert.equal(firstRun.scanned, 3);
  assert.equal(firstRun.sent, 1);
  assert.equal(firstRun.retried, 1);
  assert.equal(firstRun.failed, 1);
  assert.equal(firstRun.providerErrors.TEST_FORCED_OUTCOME, 2);

  const retryPending = await pool.query(
    `SELECT status, retry_count
     FROM notifications
     WHERE payload_json::text LIKE '%RETRY%'`
  );
  assert.equal(retryPending.rows[0].status, 'PENDING');
  assert.equal(retryPending.rows[0].retry_count, 1);

  await pool.query(
    `UPDATE notifications
     SET scheduled_at = now() - interval '1 second'
     WHERE payload_json::text LIKE '%RETRY%'`
  );

  const secondRun = await processNotificationsBatch(10);
  assert.equal(secondRun.scanned, 1);
  assert.equal(secondRun.failed, 1);

  const retryFinal = await pool.query(
    `SELECT status, retry_count
     FROM notifications
     WHERE payload_json::text LIKE '%RETRY%'`
  );
  assert.equal(retryFinal.rows[0].status, 'FAILED');
  assert.equal(retryFinal.rows[0].retry_count, 2);

  await pool.end();
});

maybeTest('notifications processor surfaces provider-specific failure injection codes', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const user = await seedUser(pool);

  const now = new Date().toISOString();
  await pool.query(
    `INSERT INTO notifications (id, user_id, kind, channel, delivery_mode, payload_json, status, scheduled_at)
     VALUES
       ($1, $3, 'PRAYER_ACTIVITY', 'PUSH', 'IMMEDIATE', $4::jsonb, 'PENDING', $5),
       ($2, $3, 'PRAYER_ACTIVITY', 'SMS', 'IMMEDIATE', $6::jsonb, 'PENDING', $5)`,
    [
      randomUUID(),
      randomUUID(),
      user.userId,
      JSON.stringify({ __testOutcome: 'RETRY', __testError: 'APNS_TooManyRequests' }),
      now,
      JSON.stringify({ __testOutcome: 'FAILED', __testError: 'TWILIO_REJECTED:Bad request' })
    ]
  );

  ensureWorkerEnv();
  process.env.NOTIFICATION_MAX_RETRIES = '0';
  process.env.NOTIFICATION_BASE_RETRY_SECONDS = '1';
  const { processNotificationsBatch } = await import('../../src/workers/notifications.processor.js');

  const run = await processNotificationsBatch(10);
  assert.equal(run.scanned, 2);
  assert.equal(run.failed + run.retried, 2);
  assert.equal(run.providerErrors.APNS_TooManyRequests, 1);
  assert.equal(run.providerErrors.TWILIO_REJECTED, 1);

  await pool.end();
});
