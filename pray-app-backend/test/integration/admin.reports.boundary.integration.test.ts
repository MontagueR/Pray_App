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

maybeTest('usage report respects MONTH boundary and GROUP scope', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const admin = await seedUser(pool, { admin: true });
  const owner = await seedUser(pool);

  const groupId = randomUUID();
  await pool.query(`INSERT INTO groups (id, name, status) VALUES ($1, $2, 'ACTIVE')`, [
    groupId,
    `ReportGroup-${groupId.slice(0, 8)}`
  ]);

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const prevMonthDate = new Date(monthStart);
  prevMonthDate.setDate(prevMonthDate.getDate() - 1);

  const thisMonthDate = new Date(monthStart);
  thisMonthDate.setDate(thisMonthDate.getDate() + 1);

  const prayerInMonth = randomUUID();
  const prayerPrevMonth = randomUUID();

  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status, created_at)
     VALUES ($1, $2, 'In Month', 'SHARED_GROUP', 'ACTIVE', $3),
            ($4, $2, 'Prev Month', 'SHARED_GROUP', 'ACTIVE', $5)`,
    [prayerInMonth, owner.userId, thisMonthDate.toISOString(), prayerPrevMonth, prevMonthDate.toISOString()]
  );

  await pool.query(
    `INSERT INTO prayer_group_targets (prayer_id, group_id)
     VALUES ($1, $3), ($2, $3)`,
    [prayerInMonth, prayerPrevMonth, groupId]
  );

  const { server, baseUrl } = await createServerHarness();
  const adminToken = signAccessToken(admin.userId);

  const globalUsageRes = await fetch(`${baseUrl}/v1/admin/reports/usage?period=MONTH&scope=GLOBAL`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(globalUsageRes.status, 200);
  const globalUsageJson = (await globalUsageRes.json()) as {
    data: { metrics: { prayersSubmitted: number } };
  };
  assert.equal(globalUsageJson.data.metrics.prayersSubmitted, 1);

  const groupUsageRes = await fetch(
    `${baseUrl}/v1/admin/reports/usage?period=MONTH&scope=GROUP&groupId=${groupId}`,
    {
      headers: { authorization: `Bearer ${adminToken}` }
    }
  );
  assert.equal(groupUsageRes.status, 200);
  const groupUsageJson = (await groupUsageRes.json()) as {
    data: { metrics: { prayersSubmitted: number } };
  };
  assert.equal(groupUsageJson.data.metrics.prayersSubmitted, 1);

  await closeServer(server);
  await pool.end();
});

maybeTest('activity log report filters by action and date range', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const admin = await seedUser(pool, { admin: true });

  const now = new Date();
  const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);

  await pool.query(
    `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, details_json, created_at)
     VALUES
       ($1, 'ADMIN', 'ACTION_KEEP', 'system', '{}'::jsonb, $2),
       ($1, 'ADMIN', 'ACTION_DROP', 'system', '{}'::jsonb, $3)`,
    [admin.userId, now.toISOString(), twoDaysAgo.toISOString()]
  );

  const { server, baseUrl } = await createServerHarness();
  const adminToken = signAccessToken(admin.userId);

  const from = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const to = new Date(now.getTime() + 60 * 1000).toISOString();

  const res = await fetch(
    `${baseUrl}/v1/admin/reports/activity-log?action=ACTION_KEEP&dateFrom=${encodeURIComponent(from)}&dateTo=${encodeURIComponent(to)}`,
    {
      headers: { authorization: `Bearer ${adminToken}` }
    }
  );

  assert.equal(res.status, 200);
  const json = (await res.json()) as { data: Array<{ action: string }> };
  assert.equal(json.data.length, 1);
  assert.equal(json.data[0].action, 'ACTION_KEEP');

  await closeServer(server);
  await pool.end();
});

maybeTest('usage report respects QUARTER and YEAR boundaries', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const admin = await seedUser(pool, { admin: true });
  const owner = await seedUser(pool);

  const now = new Date();
  const yearStart = new Date(now.getFullYear(), 0, 1);
  const quarterStartMonth = Math.floor(now.getMonth() / 3) * 3;
  const quarterStart = new Date(now.getFullYear(), quarterStartMonth, 1);

  const prevYearDate = new Date(yearStart);
  prevYearDate.setDate(prevYearDate.getDate() - 1);

  const yearOnlyDate =
    quarterStartMonth === 0 ? new Date(now.getFullYear() - 1, 11, 31) : new Date(now.getFullYear(), 0, 2);
  const quarterDate = new Date(quarterStart);
  quarterDate.setDate(quarterDate.getDate() + 1);

  const prevYearPrayer = randomUUID();
  const yearPrayer = randomUUID();
  const quarterPrayer = randomUUID();

  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status, created_at)
     VALUES
       ($1, $4, 'Prev Year', 'SHARED_ALL', 'ACTIVE', $5),
       ($2, $4, 'Year Prayer', 'SHARED_ALL', 'ACTIVE', $6),
       ($3, $4, 'Quarter Prayer', 'SHARED_ALL', 'ACTIVE', $7)`,
    [prevYearPrayer, yearPrayer, quarterPrayer, owner.userId, prevYearDate.toISOString(), yearOnlyDate.toISOString(), quarterDate.toISOString()]
  );

  const { server, baseUrl } = await createServerHarness();
  const adminToken = signAccessToken(admin.userId);

  const yearRes = await fetch(`${baseUrl}/v1/admin/reports/usage?period=YEAR&scope=GLOBAL`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(yearRes.status, 200);
  const yearJson = (await yearRes.json()) as { data: { metrics: { prayersSubmitted: number } } };
  const expectedYearCount = quarterStartMonth === 0 ? 1 : 2;
  assert.equal(yearJson.data.metrics.prayersSubmitted, expectedYearCount);

  const quarterRes = await fetch(`${baseUrl}/v1/admin/reports/usage?period=QUARTER&scope=GLOBAL`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(quarterRes.status, 200);
  const quarterJson = (await quarterRes.json()) as { data: { metrics: { prayersSubmitted: number } } };
  assert.equal(quarterJson.data.metrics.prayersSubmitted, 1);

  await closeServer(server);
  await pool.end();
});

maybeTest('activity log pagination handles high-volume records', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const admin = await seedUser(pool, { admin: true });

  const values: string[] = [];
  const params: unknown[] = [];
  for (let i = 0; i < 120; i += 1) {
    params.push(admin.userId, `ACTION_BULK_${i}`, new Date(Date.now() - i * 1000).toISOString());
    const base = i * 3;
    values.push(`($${base + 1}, 'ADMIN', $${base + 2}, 'system', '{}'::jsonb, $${base + 3}::timestamptz)`);
  }

  await pool.query(
    `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, details_json, created_at)
     VALUES ${values.join(',')}`,
    params
  );

  const { server, baseUrl } = await createServerHarness();
  const adminToken = signAccessToken(admin.userId);

  const page1 = await fetch(`${baseUrl}/v1/admin/reports/activity-log?limit=50&offset=0`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(page1.status, 200);
  const page1Json = (await page1.json()) as { data: Array<{ action: string }> };
  assert.equal(page1Json.data.length, 50);

  const page3 = await fetch(`${baseUrl}/v1/admin/reports/activity-log?limit=50&offset=100`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(page3.status, 200);
  const page3Json = (await page3.json()) as { data: Array<{ action: string }> };
  assert.equal(page3Json.data.length, 20);

  await closeServer(server);
  await pool.end();
});
