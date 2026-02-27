import { z } from 'zod';

export const groupDirectoryQuerySchema = z.object({
  q: z.string().max(140).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0)
});

export const joinRequestParamsSchema = z.object({
  id: z.string().uuid()
});

export const joinRequestActionParamsSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid()
});

export const groupMemberActionParamsSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid()
});
