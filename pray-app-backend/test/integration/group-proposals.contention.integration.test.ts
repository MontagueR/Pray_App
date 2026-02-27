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

maybeTest('burst admin approvals on one proposal produce exactly one approval and one group', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const proposer = await seedUser(pool);
  const admins = await Promise.all([
    seedUser(pool, { admin: true }),
    seedUser(pool, { admin: true }),
    seedUser(pool, { admin: true }),
    seedUser(pool, { admin: true }),
    seedUser(pool, { admin: true }),
    seedUser(pool, { admin: true })
  ]);

  const { server, baseUrl } = await createServerHarness();

  const submitRes = await fetch(`${baseUrl}/v1/group-proposals`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${signAccessToken(proposer.userId)}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      proposedName: 'Burst Contention Proposal',
      description: 'High contention approval race'
    })
  });
  assert.equal(submitRes.status, 201);
  const submitJson = (await submitRes.json()) as { data: { id: string } };
  const proposalId = submitJson.data.id;

  const attempts = await Promise.all(
    admins.map((admin) =>
      fetch(`${baseUrl}/v1/group-proposals/${proposalId}/approve`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${signAccessToken(admin.userId)}`,
          'content-type': 'application/json'
        }
      })
    )
  );

  const successCount = attempts.filter((res) => res.status === 200).length;
  const conflictCount = attempts.filter((res) => res.status === 409).length;

  assert.equal(successCount, 1);
  assert.equal(conflictCount, admins.length - 1);

  const proposal = await pool.query(
    `SELECT status, reviewed_by_user_id
     FROM group_proposals
     WHERE id = $1`,
    [proposalId]
  );
  assert.equal(proposal.rows[0].status, 'APPROVED');
  assert.ok(proposal.rows[0].reviewed_by_user_id);

  const groupCount = await pool.query(
    `SELECT count(*)::int AS count
     FROM groups
     WHERE lower(name) = lower($1)`,
    ['Burst Contention Proposal']
  );
  assert.equal(groupCount.rows[0].count, 1);

  const auditCount = await pool.query(
    `SELECT count(*)::int AS count
     FROM admin_audit_log
     WHERE action = 'GROUP_PROPOSAL_APPROVED'
       AND target_id = $1::uuid`,
    [proposalId]
  );
  assert.equal(auditCount.rows[0].count, 1);

  await closeServer(server);
  await pool.end();
});
