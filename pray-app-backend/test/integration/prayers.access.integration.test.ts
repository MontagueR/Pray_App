import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  closeServer,
  createIntegrationPool,
  createServerHarness,
  integrationEnabled,
  integrationSkipReason,
  resetIntegrationData,
  seedUser
} from './helpers.js';

const enabled = integrationEnabled();
const maybeTest = enabled ? test : test.skip;

maybeTest('shared-group prayers are visible only to approved group members', async () => {
  const pool = createIntegrationPool();
  await resetIntegrationData(pool);

  const owner = await seedUser(pool);
  const member = await seedUser(pool);
  const outsider = await seedUser(pool);

  const groupId = randomUUID();
  await pool.query(
    `INSERT INTO groups (id, name, status) VALUES ($1, $2, 'ACTIVE')`,
    [groupId, `Group-${groupId.slice(0, 8)}`]
  );

  await pool.query(
    `INSERT INTO group_memberships (user_id, group_id, role, status)
     VALUES ($1, $2, 'MEMBER', 'APPROVED')`,
    [owner.userId, groupId]
  );
  await pool.query(
    `INSERT INTO group_memberships (user_id, group_id, role, status)
     VALUES ($1, $2, 'MEMBER', 'APPROVED')`,
    [member.userId, groupId]
  );

  const prayerId = randomUUID();
  await pool.query(
    `INSERT INTO prayers (id, owner_user_id, title, visibility, status)
     VALUES ($1, $2, 'Group prayer', 'SHARED_GROUP', 'ACTIVE')`,
    [prayerId, owner.userId]
  );
  await pool.query(
    `INSERT INTO prayer_group_targets (prayer_id, group_id) VALUES ($1, $2)`,
    [prayerId, groupId]
  );

  const memberVisible = await pool.query(
    `SELECT 1
     FROM prayers p
     WHERE p.id = $1
       AND (
         p.owner_user_id = $2
         OR p.visibility = 'SHARED_ALL'
         OR (
           p.visibility = 'SHARED_GROUP'
           AND EXISTS (
             SELECT 1
             FROM prayer_group_targets pgt
             JOIN group_memberships gm ON gm.group_id = pgt.group_id
             WHERE pgt.prayer_id = p.id
               AND gm.user_id = $2
               AND gm.status = 'APPROVED'
           )
         )
       )`,
    [prayerId, member.userId]
  );

  const outsiderVisible = await pool.query(
    `SELECT 1
     FROM prayers p
     WHERE p.id = $1
       AND (
         p.owner_user_id = $2
         OR p.visibility = 'SHARED_ALL'
         OR (
           p.visibility = 'SHARED_GROUP'
           AND EXISTS (
             SELECT 1
             FROM prayer_group_targets pgt
             JOIN group_memberships gm ON gm.group_id = pgt.group_id
             WHERE pgt.prayer_id = p.id
               AND gm.user_id = $2
               AND gm.status = 'APPROVED'
           )
         )
       )`,
    [prayerId, outsider.userId]
  );

  assert.equal(memberVisible.rowCount, 1);
  assert.equal(outsiderVisible.rowCount, 0);

  await pool.end();
});

maybeTest('app factory starts server for integration harness', async () => {
  const { server, baseUrl } = await createServerHarness();
  const response = await fetch(`${baseUrl}/v1/health/live`);
  assert.equal(response.status, 200);
  await closeServer(server);
});

if (!enabled) {
  test('integration test skip reason', () => {
    assert.ok(integrationSkipReason().includes('INTEGRATION_DATABASE_URL'));
  });
}
