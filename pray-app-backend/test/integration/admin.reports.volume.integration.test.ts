import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  closeServer,
  createIntegrationPool,
  createServerHarness,
  integrationEnabled,
  resetIntegrationData,
  seedUser,
  signAccessToken
} from './helpers.js';

const enabled = integrationEnabled();
const maybeTest = enabled ? test : test.skip;

maybeTest('usage report aggregates high-volume prayer and event data correctly', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const admin = await seedUser(pool, { admin: true });
  const owner = await seedUser(pool);

  const answeredCount = 80;
  const removedCount = 40;
  const activeCount = 180;
  const totalPrayers = answeredCount + removedCount + activeCount;

  const prayersParams: unknown[] = [];
  const prayerValues: string[] = [];

  for (let i = 0; i < totalPrayers; i += 1) {
    const prayerId = randomUUID();
    const status = i < answeredCount ? 'ANSWERED' : i < answeredCount + removedCount ? 'REMOVED' : 'ACTIVE';
    const createdAt = new Date(Date.now() - i * 60_000);
    const statusChangedAt =
      status === 'ACTIVE' ? null : new Date(createdAt.getTime() + (status === 'ANSWERED' ? 2 : 4) * 3600_000);

    const base = i * 7;
    prayersParams.push(prayerId, owner.userId, `Bulk Prayer ${i}`, 'SHARED_ALL', status, createdAt.toISOString(), statusChangedAt);
    prayerValues.push(
      `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}::timestamptz, $${base + 7}::timestamptz)`
    );
  }

  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status, created_at, status_changed_at)
     VALUES ${prayerValues.join(',')}`,
    prayersParams
  );

  const prayerIdsResult = await pool.query(
    `SELECT id
     FROM prayers
     ORDER BY created_at DESC`
  );
  const prayerIds = prayerIdsResult.rows.map((r) => r.id as string);

  const eventsParams: unknown[] = [];
  const eventValues: string[] = [];
  for (let i = 0; i < prayerIds.length; i += 1) {
    const perPrayerEvents = i % 2 === 0 ? 2 : 1;
    for (let j = 0; j < perPrayerEvents; j += 1) {
      const idx = eventValues.length;
      const base = idx * 3;
      eventsParams.push(prayerIds[i], admin.userId, new Date(Date.now() - idx * 1000).toISOString());
      eventValues.push(`($${base + 1}, $${base + 2}, 'PRAYED', 'NAMED', $${base + 3}::timestamptz)`);
    }
  }

  await pool.query(
    `INSERT INTO prayer_events (prayer_id, actor_user_id, event_type, pray_identity, created_at)
     VALUES ${eventValues.join(',')}`,
    eventsParams
  );

  const expectedPrayResponses = eventValues.length;
  const expectedAverageDurationSeconds = Math.round((answeredCount * 7200 + removedCount * 14400) / (answeredCount + removedCount));

  const { server, baseUrl } = await createServerHarness();
  const adminToken = signAccessToken(admin.userId);

  const usageRes = await fetch(`${baseUrl}/v1/admin/reports/usage?period=LIFETIME&scope=GLOBAL`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(usageRes.status, 200);

  const usageJson = (await usageRes.json()) as {
    data: {
      metrics: {
        prayersSubmitted: number;
        prayersShared: number;
        prayersActive: number;
        prayersAnswered: number;
        prayersRemoved: number;
        averageActiveDurationSeconds: number | null;
        prayResponses: number;
      };
    };
  };

  assert.equal(usageJson.data.metrics.prayersSubmitted, totalPrayers);
  assert.equal(usageJson.data.metrics.prayersShared, totalPrayers);
  assert.equal(usageJson.data.metrics.prayersActive, activeCount);
  assert.equal(usageJson.data.metrics.prayersAnswered, answeredCount);
  assert.equal(usageJson.data.metrics.prayersRemoved, removedCount);
  assert.equal(usageJson.data.metrics.prayResponses, expectedPrayResponses);
  assert.equal(usageJson.data.metrics.averageActiveDurationSeconds, expectedAverageDurationSeconds);

  await closeServer(server);
  await pool.end();
});
