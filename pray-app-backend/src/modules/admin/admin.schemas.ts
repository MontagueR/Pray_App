import { z } from 'zod';

export const adminUserListQuerySchema = z.object({
  q: z.string().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0)
});

export const adminUpdateUserSchema = z
  .object({
    fullName: z.string().min(1).max(120).optional(),
    phone: z.string().regex(/^\+[1-9]\d{6,14}$/).optional(),
    accountStatus: z.enum(['ACTIVE', 'SUSPENDED', 'DELETED']).optional(),
    isAdmin: z.boolean().optional()
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one updatable field is required.'
  });

export const adminCreateInviteSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/)
});

export const adminDemoSeedSchema = z
  .object({
    prayerCount: z.coerce.number().int().min(1).max(20).default(3),
    notificationCount: z.coerce.number().int().min(0).max(50).default(5),
    includeGroup: z.coerce.boolean().default(true)
  })
  .default({});
