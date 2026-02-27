import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTwilioVerifyProviderRef,
  checkOtpViaTwilioVerifyWithClient,
  mapTwilioVerifyError,
  parseTwilioVerifyProviderRef,
  sendOtpViaTwilioVerifyWithClient,
  type TwilioVerifyClient
} from '../src/modules/auth/twilio-verify.js';

function createFakeClient(handlers: {
  createVerification?: (input: { to: string; channel: 'sms' }) => Promise<{ sid?: string }>;
  createCheck?: (input: { to: string; code: string; verificationSid?: string }) => Promise<{ sid?: string; status?: string }>;
}) {
  return {
    verify: {
      v2: {
        services: () => ({
          verifications: {
            create: handlers.createVerification ?? (async () => ({ sid: 'VE-default' }))
          },
          verificationChecks: {
            create: handlers.createCheck ?? (async () => ({ sid: 'VE-check', status: 'approved' }))
          }
        })
      }
    }
  } as TwilioVerifyClient;
}

test('buildTwilioVerifyProviderRef includes SID when present', () => {
  assert.equal(buildTwilioVerifyProviderRef('VE123'), 'TWILIO_VERIFY:VE123');
  assert.equal(buildTwilioVerifyProviderRef(null), 'TWILIO_VERIFY');
});

test('parseTwilioVerifyProviderRef extracts SID only for prefixed values', () => {
  assert.equal(parseTwilioVerifyProviderRef('TWILIO_VERIFY:VE456'), 'VE456');
  assert.equal(parseTwilioVerifyProviderRef('TWILIO_VERIFY'), null);
  assert.equal(parseTwilioVerifyProviderRef('SOMETHING_ELSE'), null);
});

test('sendOtpViaTwilioVerifyWithClient maps returned verification SID into provider_ref', async () => {
  const client = createFakeClient({
    createVerification: async () => ({ sid: 'VE999' })
  });

  const result = await sendOtpViaTwilioVerifyWithClient(client, '+16145550123', 'VA123');
  assert.equal(result.providerRef, 'TWILIO_VERIFY:VE999');
});

test('checkOtpViaTwilioVerifyWithClient sends verificationSid when provider_ref contains one', async () => {
  let captured: { to: string; code: string; verificationSid?: string } | null = null;
  const client = createFakeClient({
    createCheck: async (input) => {
      captured = input;
      return { status: 'approved', sid: 'VE-check' };
    }
  });

  const result = await checkOtpViaTwilioVerifyWithClient(client, {
    phone: '+16145550123',
    code: '123456',
    providerRef: 'TWILIO_VERIFY:VE777',
    serviceSid: 'VA123'
  });

  assert.equal(result.approved, true);
  assert.equal(captured?.verificationSid, 'VE777');
});

test('mapTwilioVerifyError maps Twilio rate-limit responses to 429 app error', () => {
  const mapped = mapTwilioVerifyError({ status: 429, code: 20429, message: 'Too many requests' });
  assert.equal(mapped.appCode, 'AUTH_OTP_PROVIDER_RATE_LIMITED');
  assert.equal(mapped.status, 429);
});

test('mapTwilioVerifyError maps Twilio validation responses to provider rejected', () => {
  const mapped = mapTwilioVerifyError({ status: 400, code: 60200, message: 'Invalid parameter' });
  assert.equal(mapped.appCode, 'AUTH_OTP_PROVIDER_REJECTED');
  assert.equal(mapped.status, 502);
});

test('mapTwilioVerifyError defaults unknown provider errors to unavailable', () => {
  const mapped = mapTwilioVerifyError(new Error('socket timeout'));
  assert.equal(mapped.appCode, 'AUTH_OTP_PROVIDER_UNAVAILABLE');
  assert.equal(mapped.status, 502);
});
