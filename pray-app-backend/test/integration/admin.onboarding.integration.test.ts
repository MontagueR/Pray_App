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

maybeTest('bootstrap token can promote first admin when no admins exist', async () => {
  process.env.ADMIN_BOOTSTRAP_SECRET = 'integration-bootstrap-secret';

  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const candidate = await seedUser(pool, { admin: false, verified: true });
  const { server, baseUrl } = await createServerHarness();

  const createRes = await fetch(`${baseUrl}/v1/auth/admin/bootstrap/create`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret: 'integration-bootstrap-secret' })
  });
  assert.equal(createRes.status, 201);
  const createJson = (await createRes.json()) as { data: { token: string } };

  const claimRes = await fetch(`${baseUrl}/v1/auth/admin/bootstrap/claim`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${signAccessToken(candidate.userId)}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ token: createJson.data.token })
  });
  assert.equal(claimRes.status, 200);

  const adminCheck = await pool.query('SELECT is_admin FROM users WHERE id = $1', [candidate.userId]);
  assert.equal(adminCheck.rows[0].is_admin, true);

  await closeServer(server);
  await pool.end();
});

maybeTest('admin invite can be created by admin and accepted by matching phone user', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const admin = await seedUser(pool, { admin: true });
  const invited = await seedUser(pool, { admin: false, verified: true });
  const otherUser = await seedUser(pool, { admin: false, verified: true });
  const { server, baseUrl } = await createServerHarness();

  const createInviteRes = await fetch(`${baseUrl}/v1/admin/invites`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${signAccessToken(admin.userId)}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ phone: invited.phone })
  });
  assert.equal(createInviteRes.status, 201);
  const createInviteJson = (await createInviteRes.json()) as { data: { inviteToken: string } };

  const wrongUserAccept = await fetch(`${baseUrl}/v1/auth/admin/invites/accept`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${signAccessToken(otherUser.userId)}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ token: createInviteJson.data.inviteToken })
  });
  assert.equal(wrongUserAccept.status, 403);

  const acceptRes = await fetch(`${baseUrl}/v1/auth/admin/invites/accept`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${signAccessToken(invited.userId)}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ token: createInviteJson.data.inviteToken })
  });
  assert.equal(acceptRes.status, 200);

  const adminCheck = await pool.query('SELECT is_admin FROM users WHERE id = $1', [invited.userId]);
  assert.equal(adminCheck.rows[0].is_admin, true);

  await closeServer(server);
  await pool.end();
});
