import { HeadObjectCommand, type HeadObjectCommandOutput, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from './errors.js';

type S3LikeError = {
  name?: string;
  code?: string;
  message?: string;
  $metadata?: {
    httpStatusCode?: number;
  };
};

function createS3Client() {
  if (!env.S3_REGION || !env.S3_BUCKET) {
    throw new AppError('STORAGE_NOT_CONFIGURED', 'S3 storage configuration is missing.', 503);
  }

  return new S3Client({
    region: env.S3_REGION,
    credentials:
      env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY
        ? {
            accessKeyId: env.AWS_ACCESS_KEY_ID,
            secretAccessKey: env.AWS_SECRET_ACCESS_KEY
          }
        : undefined
  });
}

export async function presignPrayerAttachmentUpload(params: {
  prayerId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}) {
  if (!env.S3_BUCKET) {
    throw new AppError('STORAGE_NOT_CONFIGURED', 'S3 bucket is not configured.', 503);
  }

  const safeName = params.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storageKey = `prayers/${params.prayerId}/${Date.now()}-${randomUUID()}-${safeName}`;

  const client = createS3Client();
  const command = new PutObjectCommand({
    Bucket: env.S3_BUCKET,
    Key: storageKey,
    ContentType: params.mimeType,
    ContentLength: params.sizeBytes
  });

  let uploadUrl: string;
  try {
    uploadUrl = await getSignedUrl(client, command, { expiresIn: 600 });
  } catch (error) {
    throw mapStorageError(error, 'PRESIGN');
  }

  return {
    uploadUrl,
    storageKey,
    expiresInSeconds: 600,
    maxSizeBytes: 8 * 1024 * 1024
  };
}

export async function verifyPrayerAttachmentObject(params: {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
}) {
  if (env.STORAGE_SKIP_VERIFY) {
    return { verified: true, skipped: true };
  }

  if (!env.S3_BUCKET) {
    throw new AppError('STORAGE_NOT_CONFIGURED', 'S3 bucket is not configured.', 503);
  }

  const client = createS3Client();
  let head: HeadObjectCommandOutput;
  try {
    head = await client.send(
      new HeadObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: params.storageKey
      })
    );
  } catch (error) {
    throw mapStorageError(error, 'VERIFY');
  }

  if ((head.ContentLength ?? -1) !== params.sizeBytes) {
    throw new AppError('ATTACHMENT_VERIFY_FAILED', 'Uploaded object size does not match commit request.', 400);
  }

  if ((head.ContentType ?? '').toLowerCase() !== params.mimeType.toLowerCase()) {
    throw new AppError('ATTACHMENT_VERIFY_FAILED', 'Uploaded object MIME type does not match commit request.', 400);
  }

  return { verified: true, skipped: false };
}

export function mapStorageError(error: unknown, phase: 'PRESIGN' | 'VERIFY') {
  if (error instanceof AppError) {
    return error;
  }

  const value = error as S3LikeError | undefined;
  const name = value?.name ?? value?.code ?? '';
  const status = value?.$metadata?.httpStatusCode;

  if (name === 'NotFound' || name === 'NoSuchKey') {
    return new AppError(
      'ATTACHMENT_VERIFY_OBJECT_MISSING',
      'Uploaded object was not found in storage. Upload may not have completed.',
      400
    );
  }

  if (name === 'NoSuchBucket') {
    return new AppError('STORAGE_NOT_CONFIGURED', 'Attachment storage bucket is not available.', 503);
  }

  if (
    name === 'AccessDenied' ||
    name === 'Forbidden' ||
    name === 'InvalidAccessKeyId' ||
    name === 'SignatureDoesNotMatch' ||
    status === 401 ||
    status === 403
  ) {
    return new AppError('STORAGE_PERMISSION_DENIED', 'Attachment storage access is denied.', 502);
  }

  if (name === 'TimeoutError' || name === 'NetworkingError' || name === 'RequestTimeout' || status === 408 || status === 504) {
    return new AppError('STORAGE_TIMEOUT', 'Attachment storage request timed out. Please retry.', 503);
  }

  const genericCode = phase === 'PRESIGN' ? 'ATTACHMENT_PRESIGN_FAILED' : 'ATTACHMENT_VERIFY_FAILED';
  return new AppError(genericCode, 'Attachment storage operation failed.', 502);
}
