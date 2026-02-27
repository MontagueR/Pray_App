import assert from 'node:assert/strict';
import test from 'node:test';
import { mapStorageError } from '../src/lib/storage.js';

test('mapStorageError maps access-denied errors to permission denied', () => {
  const mapped = mapStorageError({ name: 'AccessDenied', $metadata: { httpStatusCode: 403 } }, 'VERIFY');
  assert.equal(mapped.code, 'STORAGE_PERMISSION_DENIED');
  assert.equal(mapped.status, 502);
});

test('mapStorageError maps timeout errors to retryable storage timeout', () => {
  const mapped = mapStorageError({ name: 'TimeoutError', $metadata: { httpStatusCode: 504 } }, 'PRESIGN');
  assert.equal(mapped.code, 'STORAGE_TIMEOUT');
  assert.equal(mapped.status, 503);
});

test('mapStorageError maps missing upload object to attachment verify object missing', () => {
  const mapped = mapStorageError({ name: 'NotFound', $metadata: { httpStatusCode: 404 } }, 'VERIFY');
  assert.equal(mapped.code, 'ATTACHMENT_VERIFY_OBJECT_MISSING');
  assert.equal(mapped.status, 400);
});

test('mapStorageError uses phase-specific generic fallback code', () => {
  const presignMapped = mapStorageError({ name: 'InternalError' }, 'PRESIGN');
  const verifyMapped = mapStorageError({ name: 'InternalError' }, 'VERIFY');

  assert.equal(presignMapped.code, 'ATTACHMENT_PRESIGN_FAILED');
  assert.equal(verifyMapped.code, 'ATTACHMENT_VERIFY_FAILED');
});
