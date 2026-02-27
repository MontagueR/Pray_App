import { z } from 'zod';

export const createPrayerSchema = z
  .object({
    title: z.string().min(1).max(160),
    note: z.string().max(10000).optional(),
    visibility: z.enum(['PRIVATE', 'SHARED_GROUP', 'SHARED_ALL']),
    shareAnonymous: z.boolean().default(false),
    groupIds: z.array(z.string().uuid()).optional()
  })
  .superRefine((value, ctx) => {
    if (value.visibility === 'SHARED_GROUP' && (!value.groupIds || value.groupIds.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'groupIds is required when visibility is SHARED_GROUP'
      });
    }
  });

export const feedQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0)
});

export const prayPrayerSchema = z.object({
  identity: z.enum(['NAMED', 'ANONYMOUS'])
});

export const prayerStatusSchema = z.object({
  status: z.enum(['ANSWERED', 'REMOVED'])
});

export const presignAttachmentSchema = z.object({
  filename: z.string().min(1).max(255),
  mimeType: z.enum(['image/jpeg', 'image/png', 'application/pdf']),
  sizeBytes: z.number().int().positive().max(8 * 1024 * 1024)
});

export const commitAttachmentSchema = z.object({
  storageKey: z.string().min(1).max(1000),
  originalFilename: z.string().min(1).max(255),
  mimeType: z.enum(['image/jpeg', 'image/png', 'application/pdf']),
  sizeBytes: z.number().int().positive().max(8 * 1024 * 1024)
});
