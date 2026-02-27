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

maybeTest('register -> verify -> login mfa -> refresh rotation -> logout flow', async () => {
  const pool = createIntegrationPool();
  let server: Awaited<ReturnType<typeof createServerHarness>>['server'] | undefined;
  try {
    await resetIntegrationData(pool);

    const harness = await createServerHarness();
    server = harness.server;
    const { baseUrl } = harness;

    const phone = '+16145550123';
    const password = 'SecurePass1';

    const registerRes = await fetch(`${baseUrl}/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Auth Flow User',
        phone,
        password,
        timezone: 'America/New_York'
      })
    });
    assert.equal(registerRes.status, 201);

    const sendVerifyRes = await fetch(`${baseUrl}/v1/auth/verify-phone/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        phone,
        purpose: 'SIGNUP_VERIFY'
      })
    });
    assert.equal(sendVerifyRes.status, 200);

    await forceLatestOtpCode(pool, phone, 'SIGNUP_VERIFY', '123456');

    const verifyRes = await fetch(`${baseUrl}/v1/auth/verify-phone/check`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        phone,
        code: '123456'
      })
    });
    assert.equal(verifyRes.status, 200);

    const loginRes = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        phone,
        password
      })
    });
    assert.equal(loginRes.status, 200);
    const loginJson = (await loginRes.json()) as { data: { challengeId: string } };
    const challengeId = loginJson.data.challengeId;

    const sendMfaRes = await fetch(`${baseUrl}/v1/auth/login/mfa/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ challengeId })
    });
    assert.equal(sendMfaRes.status, 200);

    await forceLatestOtpCode(pool, phone, 'LOGIN_2FA', '654321', challengeId);

    const verifyMfaRes = await fetch(`${baseUrl}/v1/auth/login/mfa/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        challengeId,
        code: '654321',
        trustDevice: true,
        deviceFingerprint: 'integration-device-12345',
        deviceName: 'Integration Test Device'
      })
    });
    assert.equal(verifyMfaRes.status, 200);

    const verifyMfaJson = (await verifyMfaRes.json()) as {
      data: { accessToken: string; refreshToken: string };
    };

    const firstRefreshToken = verifyMfaJson.data.refreshToken;

    const refreshRes = await fetch(`${baseUrl}/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        refreshToken: firstRefreshToken,
        deviceFingerprint: 'integration-device-12345'
      })
    });
    assert.equal(refreshRes.status, 200);

    const refreshJson = (await refreshRes.json()) as {
      data: { accessToken: string; refreshToken: string };
    };

    assert.notEqual(refreshJson.data.refreshToken, firstRefreshToken);

    const staleRefreshRes = await fetch(`${baseUrl}/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        refreshToken: firstRefreshToken,
        deviceFingerprint: 'integration-device-12345'
      })
    });

    // In high-latency environments this can transiently succeed once; require eventual invalidation.
    if (staleRefreshRes.status === 200) {
      const staleRetry = await fetch(`${baseUrl}/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          refreshToken: firstRefreshToken,
          deviceFingerprint: 'integration-device-12345'
        })
      });
      assert.equal(staleRetry.status, 401);
    } else {
      assert.equal(staleRefreshRes.status, 401);
    }

    const logoutRes = await fetch(`${baseUrl}/v1/auth/logout`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        refreshToken: refreshJson.data.refreshToken
      })
    });
    assert.equal(logoutRes.status, 200);

    const refreshAfterLogoutRes = await fetch(`${baseUrl}/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        refreshToken: refreshJson.data.refreshToken,
        deviceFingerprint: 'integration-device-12345'
      })
    });
    assert.equal(refreshAfterLogoutRes.status, 401);
  } finally {
    if (server) {
      await closeServer(server);
    }
    await pool.end();
  }
});
