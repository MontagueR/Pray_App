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

maybeTest('admin reports usage and activity log endpoints return data', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const admin = await seedUser(pool, { admin: true });
  const owner = await seedUser(pool);

  const prayerId = randomUUID();
  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status)
     VALUES ($1, $2, 'Report Prayer', 'SHARED_ALL', 'ACTIVE')`,
    [prayerId, owner.userId]
  );
  await pool.query(
    `INSERT INTO prayer_events (prayer_id, actor_user_id, event_type, pray_identity)
     VALUES ($1, $2, 'PRAYED', 'NAMED')`,
    [prayerId, admin.userId]
  );

  const { server, baseUrl } = await createServerHarness();
  const adminToken = signAccessToken(admin.userId);

  const usageRes = await fetch(`${baseUrl}/v1/admin/reports/usage?period=LIFETIME&scope=GLOBAL`, {
    headers: {
      authorization: `Bearer ${adminToken}`
    }
  });
  assert.equal(usageRes.status, 200);

  const usageJson = (await usageRes.json()) as { data: { metrics: { prayersSubmitted: number } } };
  assert.equal(usageJson.data.metrics.prayersSubmitted, 1);

  const activityRes = await fetch(`${baseUrl}/v1/admin/reports/activity-log?limit=10&offset=0`, {
    headers: {
      authorization: `Bearer ${adminToken}`
    }
  });
  assert.equal(activityRes.status, 200);

  const activityJson = (await activityRes.json()) as { data: Array<{ action: string }> };
  assert.ok(Array.isArray(activityJson.data));

  await closeServer(server);
  await pool.end();
});
