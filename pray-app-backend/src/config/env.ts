import dotenv from 'dotenv';
import fs from 'node:fs';
import { z } from 'zod';

dotenv.config();

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  DATABASE_SSL_REJECT_UNAUTHORIZED: z
    .string()
    .optional()
    .default('true')
    .transform((value) => value === 'true'),
  DATABASE_SSL_CA_FILE: z
    .string()
    .optional()
    .transform((value) => (value && value.length ? value : undefined))
    .refine((value) => !value || fs.existsSync(value), 'DATABASE_SSL_CA_FILE must point to an existing file'),
  DATABASE_SSL_CA_BASE64: z
    .string()
    .optional()
    .transform((value) => (value && value.length ? value : undefined)),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),
  OTP_EXPIRY_MINUTES: z.coerce.number().default(10),
  OTP_MAX_RESENDS_PER_HOUR: z.coerce.number().default(3),
  OTP_MAX_SENDS_PER_DAY: z.coerce.number().default(10),
  OTP_MAX_VERIFY_ATTEMPTS: z.coerce.number().default(5),
  OTP_LOCKOUT_MINUTES: z.coerce.number().default(30),
  ADMIN_BOOTSTRAP_SECRET: z.string().optional(),
  ADMIN_BOOTSTRAP_TOKEN_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  ADMIN_INVITE_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(72),
  ALLOW_DEMO_ADMIN: z
    .string()
    .optional()
    .default('false')
    .transform((value) => value === 'true'),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_VERIFY_SERVICE_SID: z.string().optional(),
  TWILIO_MESSAGING_SERVICE_SID: z.string().optional(),
  TWILIO_FROM_NUMBER: z.string().optional(),
  APNS_TEAM_ID: z.string().optional(),
  APNS_KEY_ID: z.string().optional(),
  APNS_BUNDLE_ID: z.string().optional(),
  APNS_PRIVATE_KEY: z.string().optional(),
  APNS_USE_SANDBOX: z
    .string()
    .optional()
    .default('false')
    .transform((value) => value === 'true'),
  S3_REGION: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  NOTIFICATION_PROVIDER_MODE: z.enum(['mock', 'real']).default('mock'),
  NOTIFICATION_MAX_RETRIES: z.coerce.number().int().min(0).default(5),
  NOTIFICATION_BASE_RETRY_SECONDS: z.coerce.number().int().min(1).default(30),
  STORAGE_SKIP_VERIFY: z
    .string()
    .optional()
    .default('false')
    .transform((value) => value === 'true')
});

export const env = EnvSchema.parse(process.env);
