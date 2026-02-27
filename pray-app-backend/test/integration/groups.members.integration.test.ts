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

maybeTest('coordinator can promote, demote, and remove members', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const coordinator = await seedUser(pool);
  const member = await seedUser(pool);

  const groupId = randomUUID();
  await pool.query(`INSERT INTO groups (id, name, status) VALUES ($1, $2, 'ACTIVE')`, [
    groupId,
    `Gov-${groupId.slice(0, 8)}`
  ]);

  await pool.query(
    `INSERT INTO group_memberships (user_id, group_id, role, status)
     VALUES ($1, $2, 'COORDINATOR', 'APPROVED')`,
    [coordinator.userId, groupId]
  );

  await pool.query(
    `INSERT INTO group_memberships (user_id, group_id, role, status)
     VALUES ($1, $2, 'MEMBER', 'APPROVED')`,
    [member.userId, groupId]
  );

  const { server, baseUrl } = await createServerHarness();
  const coordToken = signAccessToken(coordinator.userId);

  const promoteRes = await fetch(
    `${baseUrl}/v1/groups/${groupId}/members/${member.userId}/promote-coordinator`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${coordToken}`,
        'content-type': 'application/json'
      }
    }
  );
  assert.equal(promoteRes.status, 200);

  let membership = await pool.query(
    `SELECT role, status FROM group_memberships WHERE user_id = $1 AND group_id = $2`,
    [member.userId, groupId]
  );
  assert.equal(membership.rows[0].role, 'COORDINATOR');
  assert.equal(membership.rows[0].status, 'APPROVED');

  const demoteRes = await fetch(`${baseUrl}/v1/groups/${groupId}/members/${member.userId}/demote-member`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${coordToken}`,
      'content-type': 'application/json'
    }
  });
  assert.equal(demoteRes.status, 200);

  membership = await pool.query(`SELECT role FROM group_memberships WHERE user_id = $1 AND group_id = $2`, [
    member.userId,
    groupId
  ]);
  assert.equal(membership.rows[0].role, 'MEMBER');

  const removeRes = await fetch(`${baseUrl}/v1/groups/${groupId}/members/${member.userId}/remove`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${coordToken}`,
      'content-type': 'application/json'
    }
  });
  assert.equal(removeRes.status, 200);

  membership = await pool.query(`SELECT status FROM group_memberships WHERE user_id = $1 AND group_id = $2`, [
    member.userId,
    groupId
  ]);
  assert.equal(membership.rows[0].status, 'REMOVED');

  await closeServer(server);
  await pool.end();
});

maybeTest('coordinator cannot remove themselves', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const coordinator = await seedUser(pool);
  const groupId = randomUUID();

  await pool.query(`INSERT INTO groups (id, name, status) VALUES ($1, $2, 'ACTIVE')`, [
    groupId,
    `SelfGuard-${groupId.slice(0, 8)}`
  ]);
  await pool.query(
    `INSERT INTO group_memberships (user_id, group_id, role, status)
     VALUES ($1, $2, 'COORDINATOR', 'APPROVED')`,
    [coordinator.userId, groupId]
  );

  const { server, baseUrl } = await createServerHarness();
  const coordToken = signAccessToken(coordinator.userId);

  const removeSelfRes = await fetch(`${baseUrl}/v1/groups/${groupId}/members/${coordinator.userId}/remove`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${coordToken}`,
      'content-type': 'application/json'
    }
  });

  assert.equal(removeSelfRes.status, 403);

  await closeServer(server);
  await pool.end();
});
