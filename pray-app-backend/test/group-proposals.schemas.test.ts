import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGroupProposalSchema,
  listGroupProposalsQuerySchema,
  proposalIdParamsSchema
} from '../src/modules/groups/group-proposals.schemas.js';

test('createGroupProposalSchema validates name length', () => {
  assert.throws(() => {
    createGroupProposalSchema.parse({ proposedName: 'ab' });
  });

  const parsed = createGroupProposalSchema.parse({
    proposedName: 'Mens Thursday Morning Study',
    description: 'Weekly small group prayer and study.'
  });

  assert.equal(parsed.proposedName, 'Mens Thursday Morning Study');
});

test('listGroupProposalsQuerySchema validates status and defaults', () => {
  const parsed = listGroupProposalsQuerySchema.parse({ status: 'PENDING' });
  assert.equal(parsed.status, 'PENDING');
  assert.equal(parsed.limit, 25);
});

test('proposalIdParamsSchema requires uuid', () => {
  assert.throws(() => proposalIdParamsSchema.parse({ id: 'not-uuid' }));
});
