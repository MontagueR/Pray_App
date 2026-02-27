import assert from 'node:assert/strict';
import test from 'node:test';
import { adminCreateInviteSchema, adminUpdateUserSchema } from '../src/modules/admin/admin.schemas.js';

test('adminUpdateUserSchema requires at least one field', () => {
  assert.throws(() => adminUpdateUserSchema.parse({}));
});

test('adminUpdateUserSchema accepts immutable field edits', () => {
  const parsed = adminUpdateUserSchema.parse({
    fullName: 'Updated Name',
    phone: '+16145550000'
  });

  assert.equal(parsed.fullName, 'Updated Name');
  assert.equal(parsed.phone, '+16145550000');
});

test('adminCreateInviteSchema accepts valid phone payload', () => {
  const parsed = adminCreateInviteSchema.parse({ phone: '+16145550111' });
  assert.equal(parsed.phone, '+16145550111');
});
