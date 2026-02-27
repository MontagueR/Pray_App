import assert from 'node:assert/strict';
import test from 'node:test';
import { updatePreferencesSchema } from '../src/modules/users/me.schemas.js';

test('updatePreferencesSchema requires digest times for DAILY_DIGEST', () => {
  assert.throws(() => {
    updatePreferencesSchema.parse({
      requestNoticeFrequency: 'DAILY_DIGEST',
      requestNoticeChannels: ['PUSH'],
      activityNoticeFrequency: 'NEVER',
      activityNoticeChannels: ['SMS'],
      timezone: 'America/New_York'
    });
  });
});

test('updatePreferencesSchema accepts complete digest payload', () => {
  const parsed = updatePreferencesSchema.parse({
    requestNoticeFrequency: 'DAILY_DIGEST',
    requestNoticeTimeLocal: '08:30',
    requestNoticeChannels: ['PUSH', 'SMS'],
    activityNoticeFrequency: 'DAILY_DIGEST',
    activityNoticeTimeLocal: '09:00',
    activityNoticeChannels: ['PUSH'],
    timezone: 'America/New_York'
  });

  assert.equal(parsed.requestNoticeTimeLocal, '08:30');
  assert.equal(parsed.activityNoticeTimeLocal, '09:00');
});
