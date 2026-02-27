import { z } from 'zod';

export const createGroupProposalSchema = z.object({
  proposedName: z.string().min(3).max(140),
  description: z.string().max(5000).optional()
});

export const listGroupProposalsQuerySchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'DENIED']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0)
});

export const proposalIdParamsSchema = z.object({
  id: z.string().uuid()
});
