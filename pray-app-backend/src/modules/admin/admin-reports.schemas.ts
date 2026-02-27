import { z } from 'zod';

export const usageReportQuerySchema = z.object({
  period: z.enum(['MONTH', 'QUARTER', 'YEAR', 'LIFETIME']).default('MONTH'),
  scope: z.enum(['GLOBAL', 'GROUP']).default('GLOBAL'),
  groupId: z.string().uuid().optional()
});

export const activityLogQuerySchema = z.object({
  dateFrom: z.string().datetime().optional(),
  dateTo: z.string().datetime().optional(),
  action: z.string().max(120).optional(),
  groupId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0)
});
