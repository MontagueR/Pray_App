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

maybeTest('owner can presign, commit, and delete prayer attachment', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const owner = await seedUser(pool);
  const prayerId = randomUUID();

  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status)
     VALUES ($1, $2, 'Attachment Prayer', 'PRIVATE', 'ACTIVE')`,
    [prayerId, owner.userId]
  );

  const { server, baseUrl } = await createServerHarness();
  const token = signAccessToken(owner.userId);

  const presignRes = await fetch(`${baseUrl}/v1/prayers/${prayerId}/attachments/presign`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      filename: 'attachment.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048
    })
  });
  assert.equal(presignRes.status, 200);

  const presignJson = (await presignRes.json()) as { data: { storageKey: string } };

  const commitRes = await fetch(`${baseUrl}/v1/prayers/${prayerId}/attachments/commit`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      storageKey: presignJson.data.storageKey,
      originalFilename: 'attachment.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048
    })
  });
  assert.equal(commitRes.status, 201);

  const commitJson = (await commitRes.json()) as { data: { id: string } };

  const deleteRes = await fetch(
    `${baseUrl}/v1/prayers/${prayerId}/attachments/${commitJson.data.id}`,
    {
      method: 'DELETE',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json'
      }
    }
  );
  assert.equal(deleteRes.status, 200);

  const remaining = await pool.query(
    `SELECT count(*)::int AS count
     FROM prayer_attachments
     WHERE prayer_id = $1`,
    [prayerId]
  );
  assert.equal(remaining.rows[0].count, 0);

  await closeServer(server);
  await pool.end();
});
