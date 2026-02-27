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

maybeTest('attachment commit rejects storage keys outside prayer namespace', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const owner = await seedUser(pool);
  const prayerId = randomUUID();

  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status)
     VALUES ($1, $2, 'Attachment Guard', 'PRIVATE', 'ACTIVE')`,
    [prayerId, owner.userId]
  );

  const { server, baseUrl } = await createServerHarness();
  const token = signAccessToken(owner.userId);

  const commitRes = await fetch(`${baseUrl}/v1/prayers/${prayerId}/attachments/commit`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      storageKey: `prayers/${randomUUID()}/wrong.pdf`,
      originalFilename: 'wrong.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048
    })
  });

  assert.equal(commitRes.status, 400);

  await closeServer(server);
  await pool.end();
});
