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

maybeTest('admin can list and update user immutable fields', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const admin = await seedUser(pool, { admin: true });
  const target = await seedUser(pool);

  const { server, baseUrl } = await createServerHarness();
  const adminToken = signAccessToken(admin.userId);

  const listRes = await fetch(`${baseUrl}/v1/admin/users`, {
    headers: {
      authorization: `Bearer ${adminToken}`
    }
  });
  assert.equal(listRes.status, 200);

  const patchRes = await fetch(`${baseUrl}/v1/admin/users/${target.userId}`, {
    method: 'PATCH',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      fullName: 'Updated Integration User',
      accountStatus: 'SUSPENDED'
    })
  });

  assert.equal(patchRes.status, 200);
  const patchJson = (await patchRes.json()) as { data: { fullName: string; accountStatus: string } };
  assert.equal(patchJson.data.fullName, 'Updated Integration User');
  assert.equal(patchJson.data.accountStatus, 'SUSPENDED');

  const updated = await pool.query('SELECT full_name, account_status FROM users WHERE id = $1', [target.userId]);
  assert.equal(updated.rows[0].full_name, 'Updated Integration User');
  assert.equal(updated.rows[0].account_status, 'SUSPENDED');

  await closeServer(server);
  await pool.end();
});

maybeTest('non-admin cannot access admin user endpoints', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const user = await seedUser(pool, { admin: false });
  const token = signAccessToken(user.userId);

  const { server, baseUrl } = await createServerHarness();

  const listRes = await fetch(`${baseUrl}/v1/admin/users`, {
    headers: {
      authorization: `Bearer ${token}`
    }
  });

  assert.equal(listRes.status, 403);

  await closeServer(server);
  await pool.end();
});
