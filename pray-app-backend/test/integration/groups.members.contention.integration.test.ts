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

maybeTest('coordinator cannot remove group-admin membership, but global admin can', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const globalAdmin = await seedUser(pool, { admin: true });
  const coordinator = await seedUser(pool, { admin: false });
  const groupAdminMember = await seedUser(pool, { admin: false });

  const groupId = randomUUID();
  await pool.query(`INSERT INTO groups (id, name, status) VALUES ($1, $2, 'ACTIVE')`, [
    groupId,
    `AdminRole-${groupId.slice(0, 8)}`
  ]);

  await pool.query(
    `INSERT INTO group_memberships (user_id, group_id, role, status)
     VALUES ($1, $2, 'COORDINATOR', 'APPROVED'),
            ($3, $2, 'ADMIN', 'APPROVED')`,
    [coordinator.userId, groupId, groupAdminMember.userId]
  );

  const { server, baseUrl } = await createServerHarness();

  const coordinatorRemove = await fetch(`${baseUrl}/v1/groups/${groupId}/members/${groupAdminMember.userId}/remove`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${signAccessToken(coordinator.userId)}`,
      'content-type': 'application/json'
    }
  });
  assert.equal(coordinatorRemove.status, 403);

  const adminRemove = await fetch(`${baseUrl}/v1/groups/${groupId}/members/${groupAdminMember.userId}/remove`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${signAccessToken(globalAdmin.userId)}`,
      'content-type': 'application/json'
    }
  });
  assert.equal(adminRemove.status, 200);

  const statusResult = await pool.query(
    `SELECT status
     FROM group_memberships
     WHERE user_id = $1 AND group_id = $2`,
    [groupAdminMember.userId, groupId]
  );
  assert.equal(statusResult.rows[0].status, 'REMOVED');

  await closeServer(server);
  await pool.end();
});

maybeTest('concurrent approve/deny against same pending join request yields one success', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const coordinatorA = await seedUser(pool);
  const coordinatorB = await seedUser(pool);
  const target = await seedUser(pool);

  const groupId = randomUUID();
  await pool.query(`INSERT INTO groups (id, name, status) VALUES ($1, $2, 'ACTIVE')`, [
    groupId,
    `RaceJoin-${groupId.slice(0, 8)}`
  ]);

  await pool.query(
    `INSERT INTO group_memberships (user_id, group_id, role, status)
     VALUES ($1, $2, 'COORDINATOR', 'APPROVED'),
            ($3, $2, 'COORDINATOR', 'APPROVED'),
            ($4, $2, 'MEMBER', 'PENDING')`,
    [coordinatorA.userId, groupId, coordinatorB.userId, target.userId]
  );

  const { server, baseUrl } = await createServerHarness();

  const approvePromise = fetch(`${baseUrl}/v1/groups/${groupId}/join-requests/${target.userId}/approve`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${signAccessToken(coordinatorA.userId)}`,
      'content-type': 'application/json'
    }
  });

  const denyPromise = fetch(`${baseUrl}/v1/groups/${groupId}/join-requests/${target.userId}/deny`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${signAccessToken(coordinatorB.userId)}`,
      'content-type': 'application/json'
    }
  });

  const [approveRes, denyRes] = await Promise.all([approvePromise, denyPromise]);
  const sorted = [approveRes.status, denyRes.status].sort((a, b) => a - b);
  assert.equal(sorted[0], 200);
  assert.equal(sorted[1], 404);

  const membership = await pool.query(
    `SELECT status
     FROM group_memberships
     WHERE user_id = $1 AND group_id = $2`,
    [target.userId, groupId]
  );
  assert.ok(['APPROVED', 'DENIED'].includes(membership.rows[0].status as string));

  await closeServer(server);
  await pool.end();
});
