import { Router } from 'express';
import { requireAuth } from '../../lib/auth.js';
import { asyncHandler, ok } from '../../lib/http.js';
import { listNotificationsQuerySchema } from './notifications.schemas.js';
import { notificationsService } from './notifications.service.js';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);

notificationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listNotificationsQuerySchema.parse(req.query);
    const data = await notificationsService.listForUser(req.auth!.userId, query.limit, query.offset);
    return ok(res, data);
  })
);
