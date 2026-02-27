import { Router } from 'express';
import { requireAuth } from '../../lib/auth.js';
import { asyncHandler, ok } from '../../lib/http.js';
import { adminOnboardingService } from '../admin/admin-onboarding.service.js';
import {
  adminBootstrapClaimSchema,
  adminBootstrapCreateSchema,
  adminInviteAcceptSchema,
  checkOtpSchema,
  forgotPasswordConfirmSchema,
  forgotPasswordSendSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerSchema,
  sendMfaSchema,
  sendOtpSchema,
  verifyMfaSchema
} from './auth.schemas.js';
import { authService } from './auth.service.js';

export const authRouter = Router();

authRouter.post(
  '/admin/bootstrap/create',
  asyncHandler(async (req, res) => {
    const input = adminBootstrapCreateSchema.parse(req.body);
    const data = await adminOnboardingService.createBootstrapToken(input.secret);
    return ok(res, data, 201);
  })
);

authRouter.post(
  '/admin/bootstrap/claim',
  requireAuth,
  asyncHandler(async (req, res) => {
    const input = adminBootstrapClaimSchema.parse(req.body);
    const data = await adminOnboardingService.claimBootstrapToken(req.auth!.userId, input.token);
    return ok(res, data);
  })
);

authRouter.post(
  '/admin/invites/accept',
  requireAuth,
  asyncHandler(async (req, res) => {
    const input = adminInviteAcceptSchema.parse(req.body);
    const data = await adminOnboardingService.acceptAdminInvite(req.auth!.userId, input.token);
    return ok(res, data);
  })
);

authRouter.post(
  '/register',
  asyncHandler(async (req, res) => {
    const input = registerSchema.parse(req.body);
    const data = await authService.register(input);
    return ok(res, data, 201);
  })
);

authRouter.post(
  '/verify-phone/send',
  asyncHandler(async (req, res) => {
    const input = sendOtpSchema.parse(req.body);
    const data = await authService.sendOtp(input.phone, input.purpose);
    return ok(res, data);
  })
);

authRouter.post(
  '/verify-phone/check',
  asyncHandler(async (req, res) => {
    const input = checkOtpSchema.parse(req.body);
    const data = await authService.checkSignupOtp(input.phone, input.code);
    return ok(res, data);
  })
);

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const input = loginSchema.parse(req.body);
    const data = await authService.login(input.phone, input.password);
    return ok(res, data);
  })
);

authRouter.post(
  '/login/mfa/send',
  asyncHandler(async (req, res) => {
    const input = sendMfaSchema.parse(req.body);
    const data = await authService.sendMfa(input.challengeId);
    return ok(res, data);
  })
);

authRouter.post(
  '/login/mfa/verify',
  asyncHandler(async (req, res) => {
    const input = verifyMfaSchema.parse(req.body);
    const data = await authService.verifyMfa(input);
    return ok(res, data);
  })
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const input = refreshSchema.parse(req.body);
    const data = await authService.refresh(input);
    return ok(res, data);
  })
);

authRouter.post(
  '/forgot-password/send',
  asyncHandler(async (req, res) => {
    const input = forgotPasswordSendSchema.parse(req.body);
    const data = await authService.forgotPasswordSend(input.phone);
    return ok(res, data);
  })
);

authRouter.post(
  '/forgot-password/confirm',
  asyncHandler(async (req, res) => {
    const input = forgotPasswordConfirmSchema.parse(req.body);
    const data = await authService.forgotPasswordConfirm(input.phone, input.code, input.newPassword);
    return ok(res, data);
  })
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const input = logoutSchema.parse(req.body);
    const data = await authService.logout(input.refreshToken);
    return ok(res, data);
  })
);
