import { Router } from 'express';
import { requireAuth } from '../../lib/auth.js';
import { asyncHandler, ok } from '../../lib/http.js';
import { updatePreferencesSchema } from './me.schemas.js';
import { meService } from './me.service.js';

export const meRouter = Router();

meRouter.use(requireAuth);

meRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const data = await meService.getMe(req.auth!.userId);
    return ok(res, data);
  })
);

meRouter.patch(
  '/preferences',
  asyncHandler(async (req, res) => {
    const input = updatePreferencesSchema.parse(req.body);
    const data = await meService.updatePreferences(req.auth!.userId, input);
    return ok(res, data);
  })
);
