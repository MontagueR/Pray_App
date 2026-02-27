import { Router } from 'express';
import { requireAuth } from '../../lib/auth.js';
import { asyncHandler, ok } from '../../lib/http.js';
import {
  createGroupProposalSchema,
  listGroupProposalsQuerySchema,
  proposalIdParamsSchema
} from './group-proposals.schemas.js';
import { groupProposalsService } from './group-proposals.service.js';

export const groupProposalsRouter = Router();

groupProposalsRouter.use(requireAuth);

groupProposalsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createGroupProposalSchema.parse(req.body);
    const data = await groupProposalsService.createProposal(req.auth!.userId, input);
    return ok(res, data, 201);
  })
);

groupProposalsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listGroupProposalsQuerySchema.parse(req.query);
    const data = await groupProposalsService.listProposals(req.auth!.userId, query);
    return ok(res, data);
  })
);

groupProposalsRouter.post(
  '/:id/approve',
  asyncHandler(async (req, res) => {
    const params = proposalIdParamsSchema.parse(req.params);
    const data = await groupProposalsService.approveProposal(req.auth!.userId, params.id);
    return ok(res, data);
  })
);

groupProposalsRouter.post(
  '/:id/deny',
  asyncHandler(async (req, res) => {
    const params = proposalIdParamsSchema.parse(req.params);
    const data = await groupProposalsService.denyProposal(req.auth!.userId, params.id);
    return ok(res, data);
  })
);
