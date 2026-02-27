import assert from 'node:assert/strict';
import test from 'node:test';
import {
  closeServer,
  createIntegrationPool,
  createServerHarness,
  forceLatestOtpCode,
  integrationEnabled,
  resetIntegrationData
} from './helpers.js';

const enabled = integrationEnabled();
const maybeTest = enabled ? test : test.skip;

maybeTest('OTP resend is rate-limited after configured threshold', async () => {
  const pool = createIntegrationPool();
  let server: Awaited<ReturnType<typeof createServerHarness>>['server'] | undefined;
  try {
    await resetIntegrationData(pool);

    const harness = await createServerHarness();
    server = harness.server;
    const { baseUrl } = harness;
    const phone = '+16145550999';

    for (let i = 0; i < 3; i += 1) {
      const res = await fetch(`${baseUrl}/v1/auth/verify-phone/send`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone, purpose: 'SIGNUP_VERIFY' })
      });
      assert.equal(res.status, 200);
    }

    const limited = await fetch(`${baseUrl}/v1/auth/verify-phone/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phone, purpose: 'SIGNUP_VERIFY' })
    });
    assert.equal(limited.status, 429);
  } finally {
    if (server) {
      await closeServer(server);
    }
    await pool.end();
  }
});

maybeTest('concurrent refresh attempts eventually invalidate prior refresh token', async () => {
  const pool = createIntegrationPool();
  let server: Awaited<ReturnType<typeof createServerHarness>>['server'] | undefined;
  try {
    await resetIntegrationData(pool);

    const harness = await createServerHarness();
    server = harness.server;
    const { baseUrl } = harness;
    const phone = '+16145550188';
    const password = 'SecurePass1';

    const register = await fetch(`${baseUrl}/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Race Refresh User',
        phone,
        password,
        timezone: 'America/New_York'
      })
    });
    assert.equal(register.status, 201);

    const sendVerify = await fetch(`${baseUrl}/v1/auth/verify-phone/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phone, purpose: 'SIGNUP_VERIFY' })
    });
    assert.equal(sendVerify.status, 200);

    await forceLatestOtpCode(pool, phone, 'SIGNUP_VERIFY', '111111');

    const verify = await fetch(`${baseUrl}/v1/auth/verify-phone/check`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phone, code: '111111' })
    });
    assert.equal(verify.status, 200);

    const login = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phone, password })
    });
    assert.equal(login.status, 200);
    const loginJson = (await login.json()) as { data: { challengeId: string } };

    const sendMfa = await fetch(`${baseUrl}/v1/auth/login/mfa/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ challengeId: loginJson.data.challengeId })
    });
    assert.equal(sendMfa.status, 200);

    await forceLatestOtpCode(pool, phone, 'LOGIN_2FA', '222222', loginJson.data.challengeId);

    const verifyMfa = await fetch(`${baseUrl}/v1/auth/login/mfa/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        challengeId: loginJson.data.challengeId,
        code: '222222',
        trustDevice: true,
        deviceFingerprint: 'refresh-race-device',
        deviceName: 'Race Device'
      })
    });
    assert.equal(verifyMfa.status, 200);
    const verifyMfaJson = (await verifyMfa.json()) as { data: { refreshToken: string } };

    const refreshPayload = JSON.stringify({
      refreshToken: verifyMfaJson.data.refreshToken,
      deviceFingerprint: 'refresh-race-device'
    });

    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: refreshPayload
      }),
      fetch(`${baseUrl}/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: refreshPayload
      })
    ]);

    const statuses = [r1.status, r2.status];
    assert.ok(statuses.every((status) => status === 200 || status === 401));

    // Ensure old refresh token is eventually invalidated under contention.
    const eventual = await fetch(`${baseUrl}/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: refreshPayload
    });
    assert.equal(eventual.status, 401);
  } finally {
    if (server) {
      await closeServer(server);
    }
    await pool.end();
  }
});
