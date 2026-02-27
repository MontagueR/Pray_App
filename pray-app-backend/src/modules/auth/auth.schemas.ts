import { z } from 'zod';

export const registerSchema = z.object({
  fullName: z.string().min(1).max(120),
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/),
  password: z
    .string()
    .min(8)
    .max(20)
    .regex(/[A-Z]/, 'Must include uppercase letter')
    .regex(/[a-z]/, 'Must include lowercase letter')
    .regex(/[0-9]/, 'Must include number'),
  timezone: z.string().min(1).max(64)
});

export const sendOtpSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/),
  purpose: z.enum(['SIGNUP_VERIFY', 'LOGIN_2FA', 'PASSWORD_RESET'])
});

export const checkOtpSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/),
  code: z.string().min(4).max(10)
});

export const loginSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/),
  password: z.string().min(8).max(72)
});

export const sendMfaSchema = z.object({
  challengeId: z.string().uuid()
});

export const verifyMfaSchema = z.object({
  challengeId: z.string().uuid(),
  code: z.string().min(4).max(10),
  trustDevice: z.boolean().default(false),
  deviceFingerprint: z.string().min(8),
  deviceName: z.string().max(120).optional()
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(16),
  deviceFingerprint: z.string().min(8)
});

export const forgotPasswordSendSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/)
});

export const forgotPasswordConfirmSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/),
  code: z.string().min(4).max(10),
  newPassword: z
    .string()
    .min(8)
    .max(20)
    .regex(/[A-Z]/)
    .regex(/[a-z]/)
    .regex(/[0-9]/)
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(16)
});

export const adminBootstrapCreateSchema = z.object({
  secret: z.string().min(1)
});

export const adminBootstrapClaimSchema = z.object({
  token: z.string().min(32).max(256)
});

export const adminInviteAcceptSchema = z.object({
  token: z.string().min(32).max(256)
});
