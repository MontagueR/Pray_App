import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { env } from '../../config/env.js';
import { pool } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { checkOtpViaTwilioVerify, hasTwilioVerifyConfig, mapTwilioVerifyError, sendOtpViaTwilioVerify } from './twilio-verify.js';

type OtpPurpose = 'SIGNUP_VERIFY' | 'LOGIN_2FA' | 'PASSWORD_RESET';

type RegisterInput = {
  fullName: string;
  phone: string;
  password: string;
  timezone: string;
};

type VerifyMfaInput = {
  challengeId: string;
  code: string;
  trustDevice: boolean;
  deviceFingerprint: string;
  deviceName?: string;
};

type RefreshInput = {
  refreshToken: string;
  deviceFingerprint: string;
};

type JwtRefreshPayload = {
  sub: string;
  jti: string;
  dfp: string;
  type: 'refresh';
};

type OtpEvent = {
  id: string;
  phone_e164: string;
  purpose: OtpPurpose;
  provider_ref: string | null;
  code_hash: string | null;
  attempt_count: number;
  expires_at: string;
  status: string;
};

class AuthService {
  async register(input: RegisterInput) {
    const existing = await pool.query('SELECT id FROM users WHERE phone_e164 = $1', [input.phone]);
    if (existing.rowCount) {
      throw new AppError('AUTH_PHONE_ALREADY_EXISTS', 'Phone number is already registered.', 409);
    }

    const passwordHash = await bcrypt.hash(input.password, 12);

    const result = await pool.query(
      `INSERT INTO users (full_name, phone_e164, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [input.fullName, input.phone, passwordHash]
    );

    const userId = result.rows[0].id as string;

    await pool.query(
      `INSERT INTO user_notification_preferences (
        user_id,
        request_notice_channels,
        activity_notice_channels,
        timezone
      ) VALUES ($1, ARRAY['PUSH'], ARRAY['PUSH'], $2)`,
      [userId, input.timezone]
    );

    await this.writeAudit(userId, 'USER', 'USER_REGISTERED', 'user', userId, {
      phone: input.phone
    });

    return { verificationRequired: true };
  }

  async sendOtp(phone: string, purpose: OtpPurpose, challengeId?: string) {
    await this.enforceOtpSendLimits(phone);

    const delivery = await this.dispatchOtp(phone, purpose);
    const expiresAt = new Date(Date.now() + env.OTP_EXPIRY_MINUTES * 60_000);

    await pool.query(
      `INSERT INTO otp_events (phone_e164, purpose, challenge_id, provider_ref, code_hash, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'SENT', $6)`,
      [phone, purpose, challengeId ?? null, delivery.providerRef, delivery.codeHash, expiresAt]
    );

    return {
      sent: true,
      policy: {
        otpExpiryMinutes: env.OTP_EXPIRY_MINUTES,
        maxResendsPerHour: env.OTP_MAX_RESENDS_PER_HOUR,
        maxSendsPerDay: env.OTP_MAX_SENDS_PER_DAY,
        maxVerifyAttempts: env.OTP_MAX_VERIFY_ATTEMPTS,
        lockoutMinutes: env.OTP_LOCKOUT_MINUTES
      }
    };
  }

  async checkSignupOtp(phone: string, code: string) {
    const otp = await this.getLatestOtpEvent(phone, 'SIGNUP_VERIFY');
    await this.verifyOtpEvent(otp, code);

    const update = await pool.query(
      `UPDATE users
       SET is_phone_verified = true, updated_at = now()
       WHERE phone_e164 = $1
       RETURNING id`,
      [phone]
    );

    if (!update.rowCount) {
      throw new AppError('AUTH_USER_NOT_FOUND', 'User not found for phone verification.', 404);
    }

    const userId = update.rows[0].id as string;
    await this.writeAudit(userId, 'USER', 'PHONE_VERIFIED', 'user', userId, { phone });

    return { verified: true };
  }

  async login(phone: string, password: string) {
    const userResult = await pool.query(
      `SELECT id, password_hash, is_phone_verified, account_status
       FROM users
       WHERE phone_e164 = $1`,
      [phone]
    );

    if (!userResult.rowCount) {
      throw new AppError('AUTH_INVALID_CREDENTIALS', 'Invalid phone or password.', 401);
    }

    const user = userResult.rows[0];
    const validPassword = await bcrypt.compare(password, user.password_hash as string);
    if (!validPassword) {
      throw new AppError('AUTH_INVALID_CREDENTIALS', 'Invalid phone or password.', 401);
    }

    if (!user.is_phone_verified) {
      throw new AppError('AUTH_PHONE_NOT_VERIFIED', 'Phone verification is required before login.', 403);
    }

    if (user.account_status !== 'ACTIVE') {
      throw new AppError('AUTH_ACCOUNT_NOT_ACTIVE', 'Account is not active.', 403);
    }

    const expiresAt = new Date(Date.now() + env.OTP_EXPIRY_MINUTES * 60_000);
    const challenge = await pool.query(
      `INSERT INTO auth_login_challenges (user_id, phone_e164, expires_at)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [user.id, phone, expiresAt]
    );

    return {
      mfaRequired: true,
      challengeId: challenge.rows[0].id as string
    };
  }

  async sendMfa(challengeId: string) {
    const challenge = await this.getActiveChallenge(challengeId);
    return this.sendOtp(challenge.phone_e164 as string, 'LOGIN_2FA', challengeId);
  }

  async verifyMfa(input: VerifyMfaInput) {
    const challenge = await this.getActiveChallenge(input.challengeId);
    const otp = await this.getLatestOtpEvent(challenge.phone_e164 as string, 'LOGIN_2FA', input.challengeId);
    await this.verifyOtpEvent(otp, input.code);

    await pool.query('UPDATE auth_login_challenges SET consumed_at = now() WHERE id = $1', [input.challengeId]);

    const userId = challenge.user_id as string;
    const accessToken = this.signAccessToken(userId);
    const refreshJti = randomUUID();
    const refreshToken = this.signRefreshToken(userId, refreshJti, input.deviceFingerprint);
    const refreshHash = await this.hashRefreshToken(refreshToken);

    const deviceExpiry = input.trustDevice
      ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      : new Date(Date.now() + 24 * 60 * 60 * 1000);

    await pool.query(
      `INSERT INTO trusted_devices (
        user_id, device_fingerprint, device_name, refresh_token_hash, expires_at, last_seen_at
      ) VALUES ($1, $2, $3, $4, $5, now())
      ON CONFLICT (user_id, device_fingerprint)
      DO UPDATE SET
        device_name = EXCLUDED.device_name,
        refresh_token_hash = EXCLUDED.refresh_token_hash,
        expires_at = EXCLUDED.expires_at,
        last_seen_at = now()`,
      [userId, input.deviceFingerprint, input.deviceName ?? null, refreshHash, deviceExpiry]
    );

    await pool.query('UPDATE users SET last_login_at = now(), updated_at = now() WHERE id = $1', [userId]);
    await this.writeAudit(userId, 'USER', 'LOGIN_COMPLETED', 'user', userId, {
      trustedDevice: input.trustDevice
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: env.JWT_ACCESS_EXPIRES_IN
    };
  }

  async refresh(input: RefreshInput) {
    let payload: JwtRefreshPayload;
    try {
      payload = jwt.verify(input.refreshToken, env.JWT_REFRESH_SECRET) as JwtRefreshPayload;
    } catch {
      throw new AppError('AUTH_INVALID_REFRESH_TOKEN', 'Refresh token is invalid.', 401);
    }

    if (payload.type !== 'refresh' || payload.dfp !== input.deviceFingerprint) {
      throw new AppError('AUTH_INVALID_REFRESH_TOKEN', 'Refresh token is invalid for this device.', 401);
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2))`, [
        payload.sub,
        input.deviceFingerprint
      ]);

      const deviceResult = await client.query(
        `SELECT refresh_token_hash, expires_at
         FROM trusted_devices
         WHERE user_id = $1 AND device_fingerprint = $2
         FOR UPDATE`,
        [payload.sub, input.deviceFingerprint]
      );

      if (!deviceResult.rowCount) {
        throw new AppError('AUTH_TRUSTED_DEVICE_REQUIRED', 'Device session not found.', 401);
      }

      const device = deviceResult.rows[0];
      if (new Date(device.expires_at as string).getTime() < Date.now()) {
        throw new AppError('AUTH_REFRESH_EXPIRED', 'Device session has expired.', 401);
      }

      const matches = await this.compareRefreshToken(input.refreshToken, device.refresh_token_hash as string);
      if (!matches) {
        throw new AppError('AUTH_INVALID_REFRESH_TOKEN', 'Refresh token does not match stored session.', 401);
      }

      const newJti = randomUUID();
      const accessToken = this.signAccessToken(payload.sub);
      const refreshToken = this.signRefreshToken(payload.sub, newJti, input.deviceFingerprint);
      const refreshHash = await this.hashRefreshToken(refreshToken);

      await client.query(
        `UPDATE trusted_devices
         SET refresh_token_hash = $1, last_seen_at = now()
         WHERE user_id = $2 AND device_fingerprint = $3`,
        [refreshHash, payload.sub, input.deviceFingerprint]
      );

      await client.query('COMMIT');
      return {
        accessToken,
        refreshToken,
        expiresIn: env.JWT_ACCESS_EXPIRES_IN
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async forgotPasswordSend(phone: string) {
    const user = await pool.query('SELECT id FROM users WHERE phone_e164 = $1', [phone]);
    if (!user.rowCount) {
      return { sent: true };
    }
    return this.sendOtp(phone, 'PASSWORD_RESET');
  }

  async forgotPasswordConfirm(phone: string, code: string, newPassword: string) {
    const otp = await this.getLatestOtpEvent(phone, 'PASSWORD_RESET');
    await this.verifyOtpEvent(otp, code);

    const passwordHash = await bcrypt.hash(newPassword, 12);
    const result = await pool.query(
      `UPDATE users
       SET password_hash = $1, updated_at = now()
       WHERE phone_e164 = $2
       RETURNING id`,
      [passwordHash, phone]
    );

    if (!result.rowCount) {
      throw new AppError('AUTH_USER_NOT_FOUND', 'User not found for password reset.', 404);
    }

    const userId = result.rows[0].id as string;
    await this.writeAudit(userId, 'USER', 'PASSWORD_RESET', 'user', userId, {});
    return { passwordUpdated: true };
  }

  async logout(refreshToken: string) {
    let payload: JwtRefreshPayload;
    try {
      payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as JwtRefreshPayload;
    } catch {
      return { loggedOut: true };
    }

    await pool.query(
      `DELETE FROM trusted_devices
       WHERE user_id = $1 AND device_fingerprint = $2`,
      [payload.sub, payload.dfp]
    );

    return { loggedOut: true };
  }

  private async getActiveChallenge(challengeId: string) {
    const result = await pool.query(
      `SELECT id, user_id, phone_e164, expires_at, consumed_at
       FROM auth_login_challenges
       WHERE id = $1`,
      [challengeId]
    );

    if (!result.rowCount) {
      throw new AppError('AUTH_CHALLENGE_NOT_FOUND', 'MFA challenge not found.', 404);
    }

    const challenge = result.rows[0];
    if (challenge.consumed_at) {
      throw new AppError('AUTH_CHALLENGE_CONSUMED', 'MFA challenge already consumed.', 409);
    }

    if (new Date(challenge.expires_at as string).getTime() < Date.now()) {
      throw new AppError('AUTH_CHALLENGE_EXPIRED', 'MFA challenge has expired.', 401);
    }

    return challenge;
  }

  private async getLatestOtpEvent(phone: string, purpose: OtpPurpose, challengeId?: string) {
    const result = await pool.query(
      `SELECT id, phone_e164, purpose, provider_ref, code_hash, attempt_count, expires_at, status
       FROM otp_events
       WHERE phone_e164 = $1
         AND purpose = $2
         AND ($3::uuid IS NULL OR challenge_id = $3::uuid)
       ORDER BY created_at DESC
       LIMIT 1`,
      [phone, purpose, challengeId ?? null]
    );

    if (!result.rowCount) {
      throw new AppError('AUTH_OTP_NOT_FOUND', 'OTP was not found for this request.', 404);
    }

    return result.rows[0] as OtpEvent;
  }

  private async verifyOtpEvent(otp: OtpEvent, code: string) {
    if (otp.status !== 'SENT') {
      throw new AppError('AUTH_OTP_INVALID_STATE', 'OTP is not in a verifiable state.', 409);
    }

    if (new Date(otp.expires_at).getTime() < Date.now()) {
      await pool.query("UPDATE otp_events SET status = 'EXPIRED' WHERE id = $1", [otp.id]);
      throw new AppError('AUTH_OTP_EXPIRED', 'OTP has expired.', 401);
    }

    if (!otp.code_hash) {
      const providerValid = await this.verifyViaProvider(otp, code);
      if (!providerValid) {
        const nextAttempt = otp.attempt_count + 1;
        const nextStatus = nextAttempt >= env.OTP_MAX_VERIFY_ATTEMPTS ? 'FAILED' : 'SENT';
        await pool.query('UPDATE otp_events SET attempt_count = $1, status = $2 WHERE id = $3', [
          nextAttempt,
          nextStatus,
          otp.id
        ]);
        throw new AppError('AUTH_OTP_INVALID', 'OTP code is incorrect.', 401);
      }

      await pool.query("UPDATE otp_events SET status = 'VERIFIED', attempt_count = attempt_count + 1 WHERE id = $1", [
        otp.id
      ]);
      return;
    }

    const isMatch = await bcrypt.compare(code, otp.code_hash);
    if (!isMatch) {
      const nextAttempt = otp.attempt_count + 1;
      const nextStatus = nextAttempt >= env.OTP_MAX_VERIFY_ATTEMPTS ? 'FAILED' : 'SENT';
      await pool.query('UPDATE otp_events SET attempt_count = $1, status = $2 WHERE id = $3', [
        nextAttempt,
        nextStatus,
        otp.id
      ]);
      throw new AppError('AUTH_OTP_INVALID', 'OTP code is incorrect.', 401);
    }

    await pool.query("UPDATE otp_events SET status = 'VERIFIED', attempt_count = attempt_count + 1 WHERE id = $1", [
      otp.id
    ]);
  }

  private async enforceOtpSendLimits(phone: string) {
    const hourCount = await pool.query(
      `SELECT count(*)::int AS count
       FROM otp_events
       WHERE phone_e164 = $1
         AND status IN ('SENT', 'VERIFIED', 'FAILED')
         AND created_at >= now() - interval '1 hour'`,
      [phone]
    );

    if ((hourCount.rows[0].count as number) >= env.OTP_MAX_RESENDS_PER_HOUR) {
      throw new AppError('AUTH_OTP_RATE_LIMITED', 'OTP resend limit reached for this hour.', 429);
    }

    const dayCount = await pool.query(
      `SELECT count(*)::int AS count
       FROM otp_events
       WHERE phone_e164 = $1
         AND status IN ('SENT', 'VERIFIED', 'FAILED')
         AND created_at >= now() - interval '24 hour'`,
      [phone]
    );

    if ((dayCount.rows[0].count as number) >= env.OTP_MAX_SENDS_PER_DAY) {
      throw new AppError('AUTH_OTP_RATE_LIMITED', 'OTP daily limit reached.', 429);
    }
  }

  private async dispatchOtp(phone: string, purpose: OtpPurpose) {
    if (hasTwilioVerifyConfig()) {
      try {
        const twilioDelivery = await sendOtpViaTwilioVerify(phone);
        return { providerRef: twilioDelivery.providerRef, codeHash: null as string | null };
      } catch (error) {
        const mapped = mapTwilioVerifyError(error);
        throw new AppError(mapped.appCode, mapped.message, mapped.status);
      }
    }

    const code = this.generateOtpCode();
    const codeHash = await bcrypt.hash(code, 10);

    // eslint-disable-next-line no-console
    console.log(`[OTP:${purpose}] ${phone} => ${code}`);
    return { providerRef: null as string | null, codeHash };
  }

  private async verifyViaProvider(otp: OtpEvent, code: string) {
    if (!hasTwilioVerifyConfig()) {
      return false;
    }

    try {
      const check = await checkOtpViaTwilioVerify({
        phone: otp.phone_e164,
        code,
        providerRef: otp.provider_ref
      });
      return check.approved;
    } catch (error) {
      const mapped = mapTwilioVerifyError(error);
      throw new AppError(mapped.appCode, mapped.message, mapped.status);
    }
  }

  private signAccessToken(userId: string) {
    const expiresIn = env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'];
    return jwt.sign({ sub: userId, type: 'access' }, env.JWT_ACCESS_SECRET, {
      expiresIn
    });
  }

  private signRefreshToken(userId: string, jti: string, deviceFingerprint: string) {
    const expiresIn = env.JWT_REFRESH_EXPIRES_IN as jwt.SignOptions['expiresIn'];
    return jwt.sign({ sub: userId, jti, dfp: deviceFingerprint, type: 'refresh' }, env.JWT_REFRESH_SECRET, {
      expiresIn
    });
  }

  private digestRefreshToken(refreshToken: string) {
    return createHash('sha256').update(refreshToken).digest('hex');
  }

  private async hashRefreshToken(refreshToken: string) {
    // bcrypt compares only the first 72 bytes; pre-hash to preserve full JWT entropy.
    return bcrypt.hash(this.digestRefreshToken(refreshToken), 12);
  }

  private async compareRefreshToken(refreshToken: string, hash: string) {
    return bcrypt.compare(this.digestRefreshToken(refreshToken), hash);
  }

  private generateOtpCode() {
    return randomInt(100000, 999999).toString();
  }

  private async writeAudit(
    actorUserId: string,
    actorRole: 'USER' | 'COORDINATOR' | 'ADMIN',
    action: string,
    targetType: string,
    targetId: string | null,
    details: Record<string, unknown>
  ) {
    await pool.query(
      `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, target_id, details_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [actorUserId, actorRole, action, targetType, targetId, JSON.stringify(details)]
    );
  }
}

export const authService = new AuthService();
