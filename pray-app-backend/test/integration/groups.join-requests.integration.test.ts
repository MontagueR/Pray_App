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

maybeTest('group join-request lifecycle works for member and coordinator', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const coordinator = await seedUser(pool);
  const member = await seedUser(pool);

  const groupId = randomUUID();
  await pool.query(
    `INSERT INTO groups (id, name, status) VALUES ($1, $2, 'ACTIVE')`,
    [groupId, `Group-${groupId.slice(0, 8)}`]
  );

  await pool.query(
    `INSERT INTO group_memberships (user_id, group_id, role, status)
     VALUES ($1, $2, 'COORDINATOR', 'APPROVED')`,
    [coordinator.userId, groupId]
  );

  const { server, baseUrl } = await createServerHarness();
  const memberToken = signAccessToken(member.userId);
  const coordinatorToken = signAccessToken(coordinator.userId);

  const joinRes = await fetch(`${baseUrl}/v1/groups/${groupId}/join-requests`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${memberToken}`,
      'content-type': 'application/json'
    }
  });
  assert.equal(joinRes.status, 201);

  const listRes = await fetch(`${baseUrl}/v1/groups/${groupId}/join-requests`, {
    headers: {
      authorization: `Bearer ${coordinatorToken}`
    }
  });
  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as { data: Array<{ userId: string }> };
  assert.equal(listJson.data.length, 1);
  assert.equal(listJson.data[0].userId, member.userId);

  const approveRes = await fetch(`${baseUrl}/v1/groups/${groupId}/join-requests/${member.userId}/approve`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${coordinatorToken}`,
      'content-type': 'application/json'
    }
  });
  assert.equal(approveRes.status, 200);

  const membership = await pool.query(
    `SELECT status
     FROM group_memberships
     WHERE user_id = $1 AND group_id = $2`,
    [member.userId, groupId]
  );
  assert.equal(membership.rows[0].status, 'APPROVED');

  await closeServer(server);
  await pool.end();
});
