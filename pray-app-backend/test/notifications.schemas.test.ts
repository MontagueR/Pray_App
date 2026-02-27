import assert from 'node:assert/strict';
import test from 'node:test';
import { listNotificationsQuerySchema } from '../src/modules/notifications/notifications.schemas.js';

test('listNotificationsQuerySchema defaults', () => {
  const parsed = listNotificationsQuerySchema.parse({});
  assert.equal(parsed.limit, 25);
  assert.equal(parsed.offset, 0);
});
