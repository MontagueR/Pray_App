import assert from 'node:assert/strict';
import test from 'node:test';
import { activityLogQuerySchema, usageReportQuerySchema } from '../src/modules/admin/admin-reports.schemas.js';

test('usageReportQuerySchema defaults and group validation shape', () => {
  const parsed = usageReportQuerySchema.parse({});
  assert.equal(parsed.period, 'MONTH');
  assert.equal(parsed.scope, 'GLOBAL');
});

test('activityLogQuerySchema defaults', () => {
  const parsed = activityLogQuerySchema.parse({});
  assert.equal(parsed.limit, 50);
  assert.equal(parsed.offset, 0);
});
