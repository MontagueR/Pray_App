import assert from 'node:assert/strict';
import test from 'node:test';
import {
  commitAttachmentSchema,
  createPrayerSchema,
  presignAttachmentSchema
} from '../src/modules/prayers/prayers.schemas.js';

test('createPrayerSchema enforces groupIds for SHARED_GROUP', () => {
  assert.throws(() => {
    createPrayerSchema.parse({
      title: 'Need prayer',
      visibility: 'SHARED_GROUP',
      shareAnonymous: false
    });
  });
});

test('createPrayerSchema allows private without groupIds', () => {
  const parsed = createPrayerSchema.parse({
    title: 'Private prayer',
    visibility: 'PRIVATE',
    shareAnonymous: false
  });

  assert.equal(parsed.visibility, 'PRIVATE');
});

test('attachment schemas enforce size and types', () => {
  const presign = presignAttachmentSchema.parse({
    filename: 'note.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1024
  });
  assert.equal(presign.mimeType, 'application/pdf');

  const commit = commitAttachmentSchema.parse({
    storageKey: 'prayers/x/note.pdf',
    originalFilename: 'note.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1024
  });
  assert.equal(commit.storageKey, 'prayers/x/note.pdf');
});
