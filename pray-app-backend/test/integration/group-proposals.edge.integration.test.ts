import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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

maybeTest('admin can deny proposal', async () => {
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
      proposedName: 'Deny Me Group',
      description: 'Group to deny in integration test'
    })
  });

  assert.equal(submitRes.status, 201);
  const submitJson = (await submitRes.json()) as { data: { id: string } };

  const denyRes = await fetch(`${baseUrl}/v1/group-proposals/${submitJson.data.id}/deny`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'content-type': 'application/json'
    }
  });

  assert.equal(denyRes.status, 200);

  const proposal = await pool.query('SELECT status FROM group_proposals WHERE id = $1', [submitJson.data.id]);
  assert.equal(proposal.rows[0].status, 'DENIED');

  await closeServer(server);
  await pool.end();
});

maybeTest('duplicate pending proposal name by same user is rejected', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const proposer = await seedUser(pool);

  const { server, baseUrl } = await createServerHarness();
  const proposerToken = signAccessToken(proposer.userId);

  const body = JSON.stringify({
    proposedName: 'Duplicate Proposal Group',
    description: 'First proposal'
  });

  const first = await fetch(`${baseUrl}/v1/group-proposals`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${proposerToken}`,
      'content-type': 'application/json'
    },
    body
  });
  assert.equal(first.status, 201);

  const second = await fetch(`${baseUrl}/v1/group-proposals`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${proposerToken}`,
      'content-type': 'application/json'
    },
    body
  });

  assert.equal(second.status, 409);

  await closeServer(server);
  await pool.end();
});

maybeTest('approve proposal fails when target group name already exists', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const proposer = await seedUser(pool);
  const admin = await seedUser(pool, { admin: true });

  await pool.query(`INSERT INTO groups (id, name, status) VALUES ($1, $2, 'ACTIVE')`, [
    randomUUID(),
    'Existing Collision Group'
  ]);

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
      proposedName: 'Existing Collision Group',
      description: 'Should collide with existing group'
    })
  });
  assert.equal(submitRes.status, 201);
  const submitJson = (await submitRes.json()) as { data: { id: string } };

  const approveRes = await fetch(`${baseUrl}/v1/group-proposals/${submitJson.data.id}/approve`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'content-type': 'application/json'
    }
  });
  assert.equal(approveRes.status, 409);

  await closeServer(server);
  await pool.end();
});

maybeTest('concurrent approval attempts result in one success and one conflict', async () => {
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
      proposedName: 'Concurrent Approval Group',
      description: 'Race approval test'
    })
  });
  assert.equal(submitRes.status, 201);
  const submitJson = (await submitRes.json()) as { data: { id: string } };
  const proposalId = submitJson.data.id;

  const [a, b] = await Promise.all([
    fetch(`${baseUrl}/v1/group-proposals/${proposalId}/approve`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' }
    }),
    fetch(`${baseUrl}/v1/group-proposals/${proposalId}/approve`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' }
    })
  ]);

  const statuses = [a.status, b.status].sort((x, y) => x - y);
  assert.equal(statuses[0], 200);
  assert.equal(statuses[1], 409);

  await closeServer(server);
  await pool.end();
});
