import { createServer, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

const { Pool } = pg;

export function integrationEnabled() {
  return Boolean(process.env.INTEGRATION_DATABASE_URL);
}

export function integrationSkipReason() {
  return 'Set INTEGRATION_DATABASE_URL to run DB-backed integration tests.';
}

export function createIntegrationPool() {
  return new Pool({ connectionString: process.env.INTEGRATION_DATABASE_URL });
}

export async function resetIntegrationData(pool: pg.Pool) {
  await pool.query(`
    TRUNCATE TABLE
      admin_invites,
      admin_bootstrap_tokens,
      notifications,
      prayer_reports,
      prayer_attachments,
      prayer_events,
      hidden_prayers,
      prayer_group_targets,
      prayers,
      group_proposals,
      group_memberships,
      groups,
      trusted_devices,
      auth_login_challenges,
      otp_events,
      admin_audit_log,
      user_notification_preferences,
      users
    RESTART IDENTITY CASCADE
  `);
}

export async function createServerHarness() {
  process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
  process.env.DATABASE_URL = process.env.DATABASE_URL ?? process.env.INTEGRATION_DATABASE_URL;
  process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET ?? 'integration-access-secret';
  process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET ?? 'integration-refresh-secret';
  process.env.ADMIN_BOOTSTRAP_SECRET = process.env.ADMIN_BOOTSTRAP_SECRET ?? 'integration-bootstrap-secret';
  process.env.ADMIN_BOOTSTRAP_TOKEN_TTL_HOURS = process.env.ADMIN_BOOTSTRAP_TOKEN_TTL_HOURS ?? '24';
  process.env.ADMIN_INVITE_TTL_HOURS = process.env.ADMIN_INVITE_TTL_HOURS ?? '72';
  process.env.ALLOW_DEMO_ADMIN = process.env.ALLOW_DEMO_ADMIN ?? 'true';
  process.env.NOTIFICATION_PROVIDER_MODE = process.env.NOTIFICATION_PROVIDER_MODE ?? 'mock';
  process.env.NOTIFICATION_MAX_RETRIES = process.env.NOTIFICATION_MAX_RETRIES ?? '3';
  process.env.NOTIFICATION_BASE_RETRY_SECONDS = process.env.NOTIFICATION_BASE_RETRY_SECONDS ?? '1';
  process.env.S3_REGION = process.env.S3_REGION ?? 'us-east-2';
  process.env.S3_BUCKET = process.env.S3_BUCKET ?? 'integration-bucket';
  process.env.AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID ?? 'integration-access-key';
  process.env.AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY ?? 'integration-secret-key';
  process.env.STORAGE_SKIP_VERIFY = process.env.STORAGE_SKIP_VERIFY ?? 'true';

  const { createApp } = await import('../../src/app.js');
  const app = createApp();
  const server = createServer(app);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Could not determine integration server address');
  }

  const baseUrl = `http://127.0.0.1:${address.port}`;
  return { server, baseUrl };
}

export async function closeServer(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

export async function seedUser(pool: pg.Pool, options?: { admin?: boolean; verified?: boolean }) {
  const phone = `+1555${Math.floor(Math.random() * 1_000_0000)
    .toString()
    .padStart(7, '0')}`;

  const result = await pool.query(
    `INSERT INTO users (
      id, full_name, phone_e164, password_hash, is_phone_verified, is_admin, account_status
    ) VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')
    RETURNING id, phone_e164`,
    [
      randomUUID(),
      'Integration User',
      phone,
      '$2b$12$KIXj7N6w4Q4f8hGCm6jH7eW6hYTRh2f9MAB0H9fE0N8mNhlZldJjG',
      options?.verified ?? true,
      options?.admin ?? false
    ]
  );

  const userId = result.rows[0].id as string;

  await pool.query(
    `INSERT INTO user_notification_preferences (
      user_id, request_notice_channels, activity_notice_channels, timezone
    ) VALUES ($1, ARRAY['PUSH'], ARRAY['PUSH'], 'America/New_York')`,
    [userId]
  );

  return { userId, phone: result.rows[0].phone_e164 as string };
}

export function signAccessToken(userId: string) {
  const secret = process.env.JWT_ACCESS_SECRET ?? 'integration-access-secret';
  return jwt.sign({ sub: userId, type: 'access' }, secret, { expiresIn: '15m' });
}

export async function forceLatestOtpCode(
  pool: pg.Pool,
  phone: string,
  purpose: 'SIGNUP_VERIFY' | 'LOGIN_2FA' | 'PASSWORD_RESET',
  code: string,
  challengeId?: string
) {
  const hash = await bcrypt.hash(code, 10);
  await pool.query(
    `UPDATE otp_events
     SET code_hash = $4, status = 'SENT', attempt_count = 0, expires_at = now() + interval '10 minute'
     WHERE id = (
       SELECT id
       FROM otp_events
       WHERE phone_e164 = $1
         AND purpose = $2
         AND ($3::uuid IS NULL OR challenge_id = $3::uuid)
       ORDER BY created_at DESC
       LIMIT 1
     )`,
    [phone, purpose, challengeId ?? null, hash]
  );
}
