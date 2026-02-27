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

maybeTest('group proposal can be submitted and approved by admin', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const proposer = await seedUser(pool);
  const admin = await seedUser(pool, { admin: true });

  const { server, baseUrl } = await createServerHarness();
  const proposerToken = signAccessToken(proposer.userId);
  const adminToken = signAccessToken(admin.userId);

  const submitRes = await fetch(`${baseUrl}/v1/group-proposals`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${proposerToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      proposedName: 'Integration Prayer Group',
      description: 'Integration test created group proposal'
    })
  });

  assert.equal(submitRes.status, 201);
  const submitJson = (await submitRes.json()) as { data: { id: string } };
  const proposalId = submitJson.data.id;

  const listRes = await fetch(`${baseUrl}/v1/group-proposals?status=PENDING`, {
    headers: {
      authorization: `Bearer ${adminToken}`
    }
  });

  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as { data: Array<{ id: string }> };
  assert.ok(listJson.data.some((p) => p.id === proposalId));

  const approveRes = await fetch(`${baseUrl}/v1/group-proposals/${proposalId}/approve`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'content-type': 'application/json'
    }
  });

  assert.equal(approveRes.status, 200);

  const proposal = await pool.query(
    `SELECT status, reviewed_by_user_id
     FROM group_proposals
     WHERE id = $1`,
    [proposalId]
  );

  assert.equal(proposal.rows[0].status, 'APPROVED');
  assert.equal(proposal.rows[0].reviewed_by_user_id, admin.userId);

  const group = await pool.query(
    `SELECT id
     FROM groups
     WHERE lower(name) = lower($1)
     LIMIT 1`,
    ['Integration Prayer Group']
  );

  assert.equal(group.rowCount, 1);

  await closeServer(server);
  await pool.end();
});
