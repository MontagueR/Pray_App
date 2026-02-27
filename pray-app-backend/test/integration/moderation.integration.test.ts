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

maybeTest('user can report prayer and admin can archive prayer', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const owner = await seedUser(pool);
  const reporter = await seedUser(pool);
  const admin = await seedUser(pool, { admin: true });

  const prayerId = randomUUID();
  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status)
     VALUES ($1, $2, 'Moderation Prayer', 'SHARED_ALL', 'ACTIVE')`,
    [prayerId, owner.userId]
  );

  const { server, baseUrl } = await createServerHarness();
  const reporterToken = signAccessToken(reporter.userId);
  const adminToken = signAccessToken(admin.userId);

  const reportRes = await fetch(`${baseUrl}/v1/moderation/prayers/${prayerId}/report`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${reporterToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ reason: 'Inappropriate' })
  });
  assert.equal(reportRes.status, 201);

  const archiveRes = await fetch(`${baseUrl}/v1/moderation/prayers/${prayerId}/archive`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ reviewerNote: 'Escalated and archived.' })
  });
  assert.equal(archiveRes.status, 200);

  const prayer = await pool.query('SELECT status FROM prayers WHERE id = $1', [prayerId]);
  assert.equal(prayer.rows[0].status, 'ARCHIVED_BY_ADMIN');

  const report = await pool.query('SELECT status, reviewer_note FROM prayer_reports WHERE prayer_id = $1', [prayerId]);
  assert.equal(report.rows[0].status, 'RESOLVED');
  assert.equal(report.rows[0].reviewer_note, 'Escalated and archived.');

  await closeServer(server);
  await pool.end();
});

maybeTest('coordinator can archive shared-group prayer for their group', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const owner = await seedUser(pool);
  const coordinator = await seedUser(pool);

  const groupId = randomUUID();
  const prayerId = randomUUID();

  await pool.query(`INSERT INTO groups (id, name, status) VALUES ($1, $2, 'ACTIVE')`, [
    groupId,
    `ModerationGroup-${groupId.slice(0, 8)}`
  ]);

  await pool.query(
    `INSERT INTO group_memberships (user_id, group_id, role, status)
     VALUES ($1, $2, 'COORDINATOR', 'APPROVED')`,
    [coordinator.userId, groupId]
  );

  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status)
     VALUES ($1, $2, 'Group Moderation Prayer', 'SHARED_GROUP', 'ACTIVE')`,
    [prayerId, owner.userId]
  );
  await pool.query(`INSERT INTO prayer_group_targets (prayer_id, group_id) VALUES ($1, $2)`, [prayerId, groupId]);

  const { server, baseUrl } = await createServerHarness();
  const coordinatorToken = signAccessToken(coordinator.userId);

  const archiveRes = await fetch(`${baseUrl}/v1/moderation/prayers/${prayerId}/archive`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${coordinatorToken}`,
      'content-type': 'application/json'
    }
  });
  assert.equal(archiveRes.status, 200);

  const prayer = await pool.query('SELECT status FROM prayers WHERE id = $1', [prayerId]);
  assert.equal(prayer.rows[0].status, 'ARCHIVED_BY_ADMIN');

  await closeServer(server);
  await pool.end();
});

maybeTest('coordinator cannot archive shared-all prayer', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const owner = await seedUser(pool);
  const coordinator = await seedUser(pool);

  const prayerId = randomUUID();
  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status)
     VALUES ($1, $2, 'Global Moderation Prayer', 'SHARED_ALL', 'ACTIVE')`,
    [prayerId, owner.userId]
  );

  const { server, baseUrl } = await createServerHarness();
  const coordinatorToken = signAccessToken(coordinator.userId);

  const archiveRes = await fetch(`${baseUrl}/v1/moderation/prayers/${prayerId}/archive`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${coordinatorToken}`,
      'content-type': 'application/json'
    }
  });
  assert.equal(archiveRes.status, 403);

  await closeServer(server);
  await pool.end();
});

maybeTest('admin can dismiss open reports with reviewer note without archiving prayer', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const owner = await seedUser(pool);
  const reporter = await seedUser(pool);
  const admin = await seedUser(pool, { admin: true });

  const prayerId = randomUUID();
  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status)
     VALUES ($1, $2, 'Dismissable Prayer', 'SHARED_ALL', 'ACTIVE')`,
    [prayerId, owner.userId]
  );

  await pool.query(
    `INSERT INTO prayer_reports (prayer_id, reported_by_user_id, reason, status)
     VALUES ($1, $2, 'Not actionable', 'OPEN')`,
    [prayerId, reporter.userId]
  );

  const { server, baseUrl } = await createServerHarness();

  const dismissRes = await fetch(`${baseUrl}/v1/moderation/prayers/${prayerId}/dismiss`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${signAccessToken(admin.userId)}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ reviewerNote: 'Insufficient evidence.' })
  });
  assert.equal(dismissRes.status, 200);

  const prayer = await pool.query('SELECT status FROM prayers WHERE id = $1', [prayerId]);
  assert.equal(prayer.rows[0].status, 'ACTIVE');

  const report = await pool.query(
    `SELECT status, reviewed_by_user_id, reviewer_note
     FROM prayer_reports
     WHERE prayer_id = $1`,
    [prayerId]
  );
  assert.equal(report.rows[0].status, 'DISMISSED');
  assert.equal(report.rows[0].reviewed_by_user_id, admin.userId);
  assert.equal(report.rows[0].reviewer_note, 'Insufficient evidence.');

  await closeServer(server);
  await pool.end();
});

maybeTest('coordinator can dismiss shared-group prayer reports for their group', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const owner = await seedUser(pool);
  const reporter = await seedUser(pool);
  const coordinator = await seedUser(pool);
  const outsider = await seedUser(pool);

  const groupId = randomUUID();
  const prayerId = randomUUID();

  await pool.query(`INSERT INTO groups (id, name, status) VALUES ($1, $2, 'ACTIVE')`, [
    groupId,
    `DismissGroup-${groupId.slice(0, 8)}`
  ]);
  await pool.query(
    `INSERT INTO group_memberships (user_id, group_id, role, status)
     VALUES ($1, $2, 'COORDINATOR', 'APPROVED')`,
    [coordinator.userId, groupId]
  );
  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status)
     VALUES ($1, $2, 'Group Prayer', 'SHARED_GROUP', 'ACTIVE')`,
    [prayerId, owner.userId]
  );
  await pool.query(`INSERT INTO prayer_group_targets (prayer_id, group_id) VALUES ($1, $2)`, [prayerId, groupId]);
  await pool.query(
    `INSERT INTO prayer_reports (prayer_id, reported_by_user_id, reason, status)
     VALUES ($1, $2, 'Flagged', 'OPEN')`,
    [prayerId, reporter.userId]
  );

  const { server, baseUrl } = await createServerHarness();

  const outsiderDismiss = await fetch(`${baseUrl}/v1/moderation/prayers/${prayerId}/dismiss`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${signAccessToken(outsider.userId)}`,
      'content-type': 'application/json'
    }
  });
  assert.equal(outsiderDismiss.status, 403);

  const coordinatorDismiss = await fetch(`${baseUrl}/v1/moderation/prayers/${prayerId}/dismiss`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${signAccessToken(coordinator.userId)}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ reviewerNote: 'Handled at group level.' })
  });
  assert.equal(coordinatorDismiss.status, 200);

  const report = await pool.query('SELECT status, reviewer_note FROM prayer_reports WHERE prayer_id = $1', [prayerId]);
  assert.equal(report.rows[0].status, 'DISMISSED');
  assert.equal(report.rows[0].reviewer_note, 'Handled at group level.');

  await closeServer(server);
  await pool.end();
});
