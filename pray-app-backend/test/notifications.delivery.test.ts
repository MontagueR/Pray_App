import assert from 'node:assert/strict';
import test from 'node:test';
import { extractPushDeviceToken, mapApnsResponse, mapTwilioSmsError } from '../src/modules/notifications/delivery.js';

test('extractPushDeviceToken returns trimmed token when present', () => {
  assert.equal(extractPushDeviceToken({ deviceToken: '  abc123  ' }), 'abc123');
  assert.equal(extractPushDeviceToken({ deviceToken: '' }), null);
});

test('mapTwilioSmsError classifies retryable and non-retryable cases', () => {
  const rateLimited = mapTwilioSmsError({ status: 429, code: 20429, message: 'Too many requests' });
  assert.equal(rateLimited.outcome, 'RETRY');

  const rejected = mapTwilioSmsError({ status: 400, message: 'Bad request' });
  assert.equal(rejected.outcome, 'FAILED');

  const serverError = mapTwilioSmsError({ status: 503, message: 'Service unavailable' });
  assert.equal(serverError.outcome, 'RETRY');
});

test('mapApnsResponse classifies APNs responses', () => {
  const sent = mapApnsResponse({ status: 200 });
  assert.equal(sent.outcome, 'SENT');

  const badToken = mapApnsResponse({ status: 400, body: { reason: 'BadDeviceToken' } });
  assert.equal(badToken.outcome, 'FAILED');

  const overloaded = mapApnsResponse({ status: 429, body: { reason: 'TooManyRequests' } });
  assert.equal(overloaded.outcome, 'RETRY');
});
