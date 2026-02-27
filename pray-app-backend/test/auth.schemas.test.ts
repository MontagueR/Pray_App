import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adminBootstrapClaimSchema,
  adminBootstrapCreateSchema,
  adminInviteAcceptSchema,
  loginSchema,
  registerSchema
} from '../src/modules/auth/auth.schemas.js';

test('registerSchema accepts valid payload', () => {
  const parsed = registerSchema.parse({
    fullName: 'Test User',
    phone: '+16145551234',
    password: 'SecurePass1',
    timezone: 'America/New_York'
  });

  assert.equal(parsed.phone, '+16145551234');
});

test('registerSchema rejects weak password', () => {
  assert.throws(() => {
    registerSchema.parse({
      fullName: 'Test User',
      phone: '+16145551234',
      password: 'weakpass',
      timezone: 'America/New_York'
    });
  });
});

test('loginSchema accepts valid payload', () => {
  const parsed = loginSchema.parse({
    phone: '+16145551234',
    password: 'ValidPass1'
  });

  assert.equal(parsed.phone, '+16145551234');
});

test('admin bootstrap and invite schemas accept valid payloads', () => {
  const createParsed = adminBootstrapCreateSchema.parse({ secret: 'bootstrap-secret' });
  assert.equal(createParsed.secret, 'bootstrap-secret');

  const claimParsed = adminBootstrapClaimSchema.parse({ token: 'a'.repeat(64) });
  assert.equal(claimParsed.token.length, 64);

  const inviteParsed = adminInviteAcceptSchema.parse({ token: 'b'.repeat(64) });
  assert.equal(inviteParsed.token.length, 64);
});
