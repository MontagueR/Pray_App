import assert from 'node:assert/strict';
import test from 'node:test';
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

maybeTest('admin can seed and cleanup demo data safely', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const admin = await seedUser(pool, { admin: true });
  const { server, baseUrl } = await createServerHarness();
  const adminToken = signAccessToken(admin.userId);

  const seedRes = await fetch(`${baseUrl}/v1/admin/demo/seed`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      prayerCount: 2,
      notificationCount: 2,
      includeGroup: true
    })
  });
  assert.equal(seedRes.status, 201);

  const seedJson = (await seedRes.json()) as {
    data: {
      markerPrefix: string;
      demoTag: string;
      created: { groupId: string | null; prayerCount: number; notificationCount: number };
    };
  };
  assert.equal(seedJson.data.created.prayerCount, 2);
  assert.equal(seedJson.data.created.notificationCount, 2);
  assert.ok(seedJson.data.created.groupId);

  const prayersCount = await pool.query(`SELECT count(*)::int AS count FROM prayers WHERE title LIKE 'DEMO::SEED::%'`);
  const groupsCount = await pool.query(`SELECT count(*)::int AS count FROM groups WHERE name LIKE 'DEMO::SEED::%'`);
  const notificationsCount = await pool.query(
    `SELECT count(*)::int AS count FROM notifications WHERE payload_json->>'demoTag' = 'DEMO_SEED_V1'`
  );

  assert.equal(prayersCount.rows[0].count, 2);
  assert.equal(groupsCount.rows[0].count, 1);
  assert.equal(notificationsCount.rows[0].count, 2);

  const cleanupRes = await fetch(`${baseUrl}/v1/admin/demo/cleanup`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${adminToken}`
    }
  });
  assert.equal(cleanupRes.status, 200);

  const cleanupJson = (await cleanupRes.json()) as {
    data: {
      deleted: { notifications: number; prayers: number; groups: number };
    };
  };
  assert.equal(cleanupJson.data.deleted.prayers, 2);
  assert.equal(cleanupJson.data.deleted.groups, 1);
  assert.equal(cleanupJson.data.deleted.notifications, 2);

  const prayersAfter = await pool.query(`SELECT count(*)::int AS count FROM prayers WHERE title LIKE 'DEMO::SEED::%'`);
  const groupsAfter = await pool.query(`SELECT count(*)::int AS count FROM groups WHERE name LIKE 'DEMO::SEED::%'`);
  const notificationsAfter = await pool.query(
    `SELECT count(*)::int AS count FROM notifications WHERE payload_json->>'demoTag' = 'DEMO_SEED_V1'`
  );

  assert.equal(prayersAfter.rows[0].count, 0);
  assert.equal(groupsAfter.rows[0].count, 0);
  assert.equal(notificationsAfter.rows[0].count, 0);

  await closeServer(server);
  await pool.end();
});

maybeTest('non-admin cannot seed demo data', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const user = await seedUser(pool, { admin: false });
  const { server, baseUrl } = await createServerHarness();
  const token = signAccessToken(user.userId);

  const res = await fetch(`${baseUrl}/v1/admin/demo/seed`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ prayerCount: 1, notificationCount: 1, includeGroup: false })
  });

  assert.equal(res.status, 403);

  await closeServer(server);
  await pool.end();
});

maybeTest('admin demo endpoints are blocked when ALLOW_DEMO_ADMIN is false', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const admin = await seedUser(pool, { admin: true });

  const original = process.env.ALLOW_DEMO_ADMIN;
  process.env.ALLOW_DEMO_ADMIN = 'false';
  const { server, baseUrl } = await createServerHarness();
  const adminToken = signAccessToken(admin.userId);

  const res = await fetch(`${baseUrl}/v1/admin/demo/seed`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ prayerCount: 1, notificationCount: 0, includeGroup: false })
  });

  assert.equal(res.status, 403);

  await closeServer(server);
  process.env.ALLOW_DEMO_ADMIN = original ?? 'true';
  await pool.end();
});
