import assert from 'node:assert/strict';
import test from 'node:test';
import {
  groupMemberActionParamsSchema,
  groupDirectoryQuerySchema,
  joinRequestActionParamsSchema,
  joinRequestParamsSchema
} from '../src/modules/groups/groups.schemas.js';

test('groupDirectoryQuerySchema applies defaults', () => {
  const parsed = groupDirectoryQuerySchema.parse({});
  assert.equal(parsed.limit, 25);
  assert.equal(parsed.offset, 0);
});

test('joinRequestParamsSchema requires uuid', () => {
  assert.throws(() => joinRequestParamsSchema.parse({ id: 'not-a-uuid' }));
});

test('joinRequestActionParamsSchema accepts ids', () => {
  const parsed = joinRequestActionParamsSchema.parse({
    id: '7f4a1569-6a6b-4b28-b65c-9f434d4fdbca',
    userId: '3d0d49fd-a69f-4906-8b0f-a6de292f5d96'
  });

  assert.equal(parsed.id, '7f4a1569-6a6b-4b28-b65c-9f434d4fdbca');
  assert.equal(parsed.userId, '3d0d49fd-a69f-4906-8b0f-a6de292f5d96');
});

test('groupMemberActionParamsSchema accepts ids', () => {
  const parsed = groupMemberActionParamsSchema.parse({
    id: '5cf70695-881f-485f-ace0-8a194a5503f8',
    userId: '3094279e-39e4-4ebb-9a9e-8268c2f6b9e6'
  });

  assert.equal(parsed.id, '5cf70695-881f-485f-ace0-8a194a5503f8');
  assert.equal(parsed.userId, '3094279e-39e4-4ebb-9a9e-8268c2f6b9e6');
});
