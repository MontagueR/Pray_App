import { z } from 'zod';

export const moderationPrayerParamsSchema = z.object({
  id: z.string().uuid()
});

export const reportPrayerSchema = z.object({
  reason: z.string().max(2000).optional()
});

export const moderationReviewSchema = z.object({
  reviewerNote: z.string().trim().min(1).max(2000).optional()
});
