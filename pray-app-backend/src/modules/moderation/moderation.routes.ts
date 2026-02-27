import { Router } from 'express';
import { requireAuth } from '../../lib/auth.js';
import { asyncHandler, ok } from '../../lib/http.js';
import { moderationPrayerParamsSchema, moderationReviewSchema, reportPrayerSchema } from './moderation.schemas.js';
import { moderationService } from './moderation.service.js';

export const moderationRouter = Router();

moderationRouter.use(requireAuth);

moderationRouter.post(
  '/prayers/:id/report',
  asyncHandler(async (req, res) => {
    const params = moderationPrayerParamsSchema.parse(req.params);
    const input = reportPrayerSchema.parse(req.body ?? {});
    const data = await moderationService.reportPrayer(req.auth!.userId, params.id, input.reason);
    return ok(res, data, 201);
  })
);

moderationRouter.post(
  '/prayers/:id/archive',
  asyncHandler(async (req, res) => {
    const params = moderationPrayerParamsSchema.parse(req.params);
    const input = moderationReviewSchema.parse(req.body ?? {});
    const data = await moderationService.archivePrayer(req.auth!.userId, params.id, input.reviewerNote);
    return ok(res, data);
  })
);

moderationRouter.post(
  '/prayers/:id/dismiss',
  asyncHandler(async (req, res) => {
    const params = moderationPrayerParamsSchema.parse(req.params);
    const input = moderationReviewSchema.parse(req.body ?? {});
    const data = await moderationService.dismissPrayerReports(req.auth!.userId, params.id, input.reviewerNote);
    return ok(res, data);
  })
);
