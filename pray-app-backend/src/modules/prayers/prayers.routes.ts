import { Router } from 'express';
import { requireAuth } from '../../lib/auth.js';
import { asyncHandler, ok } from '../../lib/http.js';
import {
  commitAttachmentSchema,
  createPrayerSchema,
  feedQuerySchema,
  prayerStatusSchema,
  prayPrayerSchema,
  presignAttachmentSchema
} from './prayers.schemas.js';
import { prayersService } from './prayers.service.js';

export const prayersRouter = Router();

prayersRouter.use(requireAuth);

prayersRouter.get(
  '/feed',
  asyncHandler(async (req, res) => {
    const query = feedQuerySchema.parse(req.query);
    const data = await prayersService.getFeed(req.auth!.userId, query.limit, query.offset);
    return ok(res, data);
  })
);

prayersRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createPrayerSchema.parse(req.body);
    const data = await prayersService.createPrayer(req.auth!.userId, input);
    return ok(res, data, 201);
  })
);

prayersRouter.post(
  '/:id/pray',
  asyncHandler(async (req, res) => {
    const input = prayPrayerSchema.parse(req.body);
    const data = await prayersService.prayForPrayer(req.auth!.userId, String(req.params.id), input.identity);
    return ok(res, data);
  })
);

prayersRouter.post(
  '/:id/hide',
  asyncHandler(async (req, res) => {
    const data = await prayersService.hidePrayer(req.auth!.userId, String(req.params.id));
    return ok(res, data);
  })
);

prayersRouter.post(
  '/:id/status',
  asyncHandler(async (req, res) => {
    const input = prayerStatusSchema.parse(req.body);
    const data = await prayersService.updatePrayerStatus(req.auth!.userId, String(req.params.id), input.status);
    return ok(res, data);
  })
);

prayersRouter.post(
  '/:id/attachments/presign',
  asyncHandler(async (req, res) => {
    const input = presignAttachmentSchema.parse(req.body);
    const data = await prayersService.presignAttachment(req.auth!.userId, String(req.params.id), input);
    return ok(res, data);
  })
);

prayersRouter.post(
  '/:id/attachments/commit',
  asyncHandler(async (req, res) => {
    const input = commitAttachmentSchema.parse(req.body);
    const data = await prayersService.commitAttachment(req.auth!.userId, String(req.params.id), input);
    return ok(res, data, 201);
  })
);

prayersRouter.delete(
  '/:id/attachments/:attachmentId',
  asyncHandler(async (req, res) => {
    const data = await prayersService.deleteAttachment(
      req.auth!.userId,
      String(req.params.id),
      String(req.params.attachmentId)
    );
    return ok(res, data);
  })
);
