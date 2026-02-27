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

maybeTest('prayer action enqueues notifications and recipient can list them', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const owner = await seedUser(pool);
  const intercessor = await seedUser(pool);

  await pool.query(
    `UPDATE user_notification_preferences
     SET activity_notice_frequency = 'IMMEDIATE',
         activity_notice_channels = ARRAY['PUSH','SMS']
     WHERE user_id = $1`,
    [owner.userId]
  );

  const prayerId = randomUUID();
  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status)
     VALUES ($1, $2, 'Notify Prayer', 'SHARED_ALL', 'ACTIVE')`,
    [prayerId, owner.userId]
  );

  const { server, baseUrl } = await createServerHarness();
  const intercessorToken = signAccessToken(intercessor.userId);
  const ownerToken = signAccessToken(owner.userId);

  const prayRes = await fetch(`${baseUrl}/v1/prayers/${prayerId}/pray`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${intercessorToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ identity: 'NAMED' })
  });
  assert.equal(prayRes.status, 200);

  const listRes = await fetch(`${baseUrl}/v1/notifications?limit=10&offset=0`, {
    headers: {
      authorization: `Bearer ${ownerToken}`
    }
  });

  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as { data: Array<{ kind: string; channel: string }> };
  assert.equal(listJson.data.length, 2);
  assert.ok(listJson.data.some((n) => n.kind === 'PRAYER_ACTIVITY' && n.channel === 'PUSH'));
  assert.ok(listJson.data.some((n) => n.kind === 'PRAYER_ACTIVITY' && n.channel === 'SMS'));

  await closeServer(server);
  await pool.end();
});

maybeTest('daily digest preference enqueues digest-mode notifications', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const owner = await seedUser(pool);
  const intercessor = await seedUser(pool);

  await pool.query(
    `UPDATE user_notification_preferences
     SET activity_notice_frequency = 'DAILY_DIGEST',
         activity_notice_time_local = '23:45',
         activity_notice_channels = ARRAY['PUSH']
     WHERE user_id = $1`,
    [owner.userId]
  );

  const prayerId = randomUUID();
  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status)
     VALUES ($1, $2, 'Digest Prayer', 'SHARED_ALL', 'ACTIVE')`,
    [prayerId, owner.userId]
  );

  const { server, baseUrl } = await createServerHarness();
  const intercessorToken = signAccessToken(intercessor.userId);
  const ownerToken = signAccessToken(owner.userId);

  const prayRes = await fetch(`${baseUrl}/v1/prayers/${prayerId}/pray`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${intercessorToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ identity: 'ANONYMOUS' })
  });
  assert.equal(prayRes.status, 200);

  const listRes = await fetch(`${baseUrl}/v1/notifications?limit=10&offset=0`, {
    headers: {
      authorization: `Bearer ${ownerToken}`
    }
  });

  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as {
    data: Array<{ deliveryMode: string; scheduledAt: string | null }>;
  };

  assert.equal(listJson.data.length, 1);
  assert.equal(listJson.data[0].deliveryMode, 'DIGEST');
  assert.ok(listJson.data[0].scheduledAt);

  await closeServer(server);
  await pool.end();
});

maybeTest('invalid timezone falls back to safe digest schedule without crashing', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const owner = await seedUser(pool);
  const intercessor = await seedUser(pool);

  await pool.query(
    `UPDATE user_notification_preferences
     SET activity_notice_frequency = 'DAILY_DIGEST',
         activity_notice_time_local = '21:15',
         timezone = 'Invalid/Timezone',
         activity_notice_channels = ARRAY['PUSH']
     WHERE user_id = $1`,
    [owner.userId]
  );

  const prayerId = randomUUID();
  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status)
     VALUES ($1, $2, 'Fallback Digest Prayer', 'SHARED_ALL', 'ACTIVE')`,
    [prayerId, owner.userId]
  );

  const { server, baseUrl } = await createServerHarness();
  const intercessorToken = signAccessToken(intercessor.userId);
  const ownerToken = signAccessToken(owner.userId);

  const prayRes = await fetch(`${baseUrl}/v1/prayers/${prayerId}/pray`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${intercessorToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ identity: 'NAMED' })
  });
  assert.equal(prayRes.status, 200);

  const listRes = await fetch(`${baseUrl}/v1/notifications?limit=10&offset=0`, {
    headers: {
      authorization: `Bearer ${ownerToken}`
    }
  });
  assert.equal(listRes.status, 200);

  const listJson = (await listRes.json()) as {
    data: Array<{ deliveryMode: string; scheduledAt: string | null }>;
  };
  assert.equal(listJson.data.length, 1);
  assert.equal(listJson.data[0].deliveryMode, 'DIGEST');
  assert.ok(listJson.data[0].scheduledAt);

  await closeServer(server);
  await pool.end();
});
