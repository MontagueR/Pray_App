import { Router } from 'express';
import { env } from '../../config/env.js';
import { requireAdmin } from '../../lib/admin.js';
import { requireAuth } from '../../lib/auth.js';
import { AppError } from '../../lib/errors.js';
import { asyncHandler, ok } from '../../lib/http.js';
import { activityLogQuerySchema, usageReportQuerySchema } from './admin-reports.schemas.js';
import { adminOnboardingService } from './admin-onboarding.service.js';
import { adminReportsService } from './admin-reports.service.js';
import { adminCreateInviteSchema, adminDemoSeedSchema, adminUserListQuerySchema, adminUpdateUserSchema } from './admin.schemas.js';
import { adminService } from './admin.service.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, asyncHandler(requireAdmin));

function requireDemoAdminEnabled() {
  const allowDemoAdmin = process.env.ALLOW_DEMO_ADMIN
    ? process.env.ALLOW_DEMO_ADMIN === 'true'
    : env.ALLOW_DEMO_ADMIN;

  if (!allowDemoAdmin) {
    throw new AppError(
      'FORBIDDEN',
      'Demo admin endpoints are disabled. Set ALLOW_DEMO_ADMIN=true to enable.',
      403
    );
  }
}

adminRouter.get(
  '/users',
  asyncHandler(async (req, res) => {
    const query = adminUserListQuerySchema.parse(req.query);
    const data = await adminService.listUsers(query);
    return ok(res, data);
  })
);

adminRouter.patch(
  '/users/:id',
  asyncHandler(async (req, res) => {
    const input = adminUpdateUserSchema.parse(req.body);
    const data = await adminService.updateUser(req.auth!.userId, String(req.params.id), input);
    return ok(res, data);
  })
);

adminRouter.post(
  '/invites',
  asyncHandler(async (req, res) => {
    const input = adminCreateInviteSchema.parse(req.body);
    const data = await adminOnboardingService.createAdminInvite(req.auth!.userId, input.phone);
    return ok(res, data, 201);
  })
);

adminRouter.get(
  '/reports/usage',
  asyncHandler(async (req, res) => {
    const query = usageReportQuerySchema.parse(req.query);
    const data = await adminReportsService.usage(query);
    return ok(res, data);
  })
);

adminRouter.get(
  '/reports/activity-log',
  asyncHandler(async (req, res) => {
    const query = activityLogQuerySchema.parse(req.query);
    const data = await adminReportsService.activityLog(query);
    return ok(res, data);
  })
);

adminRouter.post(
  '/demo/seed',
  asyncHandler(async (req, res) => {
    requireDemoAdminEnabled();
    const input = adminDemoSeedSchema.parse(req.body ?? {});
    const data = await adminService.seedDemoData(req.auth!.userId, input);
    return ok(res, data, 201);
  })
);

adminRouter.post(
  '/demo/cleanup',
  asyncHandler(async (req, res) => {
    requireDemoAdminEnabled();
    const data = await adminService.cleanupDemoData(req.auth!.userId);
    return ok(res, data);
  })
);
