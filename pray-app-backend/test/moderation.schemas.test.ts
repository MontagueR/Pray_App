import assert from 'node:assert/strict';
import test from 'node:test';
import {
  moderationPrayerParamsSchema,
  moderationReviewSchema,
  reportPrayerSchema
} from '../src/modules/moderation/moderation.schemas.js';

test('moderationPrayerParamsSchema requires uuid', () => {
  assert.throws(() => moderationPrayerParamsSchema.parse({ id: 'bad' }));
});

test('reportPrayerSchema accepts optional reason', () => {
  const parsed = reportPrayerSchema.parse({ reason: 'Inappropriate content' });
  assert.equal(parsed.reason, 'Inappropriate content');
});

test('moderationReviewSchema accepts optional reviewer note', () => {
  const parsed = moderationReviewSchema.parse({ reviewerNote: 'Reviewed and resolved.' });
  assert.equal(parsed.reviewerNote, 'Reviewed and resolved.');
});
