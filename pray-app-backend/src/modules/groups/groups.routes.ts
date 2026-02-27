import { Router } from 'express';
import { requireAuth } from '../../lib/auth.js';
import { asyncHandler, ok } from '../../lib/http.js';
import {
  groupMemberActionParamsSchema,
  groupDirectoryQuerySchema,
  joinRequestActionParamsSchema,
  joinRequestParamsSchema
} from './groups.schemas.js';
import { groupsService } from './groups.service.js';

export const groupsRouter = Router();

groupsRouter.use(requireAuth);

groupsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = groupDirectoryQuerySchema.parse(req.query);
    const data = await groupsService.listDirectory(query);
    return ok(res, data);
  })
);

groupsRouter.post(
  '/:id/join-requests',
  asyncHandler(async (req, res) => {
    const params = joinRequestParamsSchema.parse(req.params);
    const data = await groupsService.requestToJoin(req.auth!.userId, params.id);
    return ok(res, data, 201);
  })
);

groupsRouter.get(
  '/:id/join-requests',
  asyncHandler(async (req, res) => {
    const params = joinRequestParamsSchema.parse(req.params);
    const data = await groupsService.listJoinRequests(req.auth!.userId, params.id);
    return ok(res, data);
  })
);

groupsRouter.post(
  '/:id/join-requests/:userId/approve',
  asyncHandler(async (req, res) => {
    const params = joinRequestActionParamsSchema.parse(req.params);
    const data = await groupsService.approveJoinRequest(req.auth!.userId, params.id, params.userId);
    return ok(res, data);
  })
);

groupsRouter.post(
  '/:id/join-requests/:userId/deny',
  asyncHandler(async (req, res) => {
    const params = joinRequestActionParamsSchema.parse(req.params);
    const data = await groupsService.denyJoinRequest(req.auth!.userId, params.id, params.userId);
    return ok(res, data);
  })
);

groupsRouter.post(
  '/:id/members/:userId/promote-coordinator',
  asyncHandler(async (req, res) => {
    const params = groupMemberActionParamsSchema.parse(req.params);
    const data = await groupsService.promoteCoordinator(req.auth!.userId, params.id, params.userId);
    return ok(res, data);
  })
);

groupsRouter.post(
  '/:id/members/:userId/demote-member',
  asyncHandler(async (req, res) => {
    const params = groupMemberActionParamsSchema.parse(req.params);
    const data = await groupsService.demoteToMember(req.auth!.userId, params.id, params.userId);
    return ok(res, data);
  })
);

groupsRouter.post(
  '/:id/members/:userId/remove',
  asyncHandler(async (req, res) => {
    const params = groupMemberActionParamsSchema.parse(req.params);
    const data = await groupsService.removeMember(req.auth!.userId, params.id, params.userId);
    return ok(res, data);
  })
);
