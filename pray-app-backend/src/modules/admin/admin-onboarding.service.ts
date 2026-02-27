import { randomBytes } from 'node:crypto';
import { createHash } from 'node:crypto';
import { env } from '../../config/env.js';
import { pool } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function generateOpaqueToken() {
  return randomBytes(32).toString('hex');
}

class AdminOnboardingService {
  async createBootstrapToken(secret: string) {
    if (!env.ADMIN_BOOTSTRAP_SECRET) {
      throw new AppError('ADMIN_BOOTSTRAP_DISABLED', 'Admin bootstrap is not enabled.', 503);
    }

    if (secret !== env.ADMIN_BOOTSTRAP_SECRET) {
      throw new AppError('ADMIN_BOOTSTRAP_FORBIDDEN', 'Bootstrap secret is invalid.', 403);
    }

    const adminCount = await pool.query('SELECT count(*)::int AS count FROM users WHERE is_admin = true');
    if ((adminCount.rows[0].count as number) > 0) {
      throw new AppError('ADMIN_BOOTSTRAP_ALREADY_COMPLETE', 'An admin already exists.', 409);
    }

    const token = generateOpaqueToken();
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + env.ADMIN_BOOTSTRAP_TOKEN_TTL_HOURS * 60 * 60 * 1000);

    await pool.query('UPDATE admin_bootstrap_tokens SET consumed_at = now() WHERE consumed_at IS NULL');
    await pool.query(
      `INSERT INTO admin_bootstrap_tokens (token_hash, expires_at)
       VALUES ($1, $2)`,
      [tokenHash, expiresAt]
    );

    return {
      token,
      expiresAt
    };
  }

  async claimBootstrapToken(actorUserId: string, token: string) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('admin-bootstrap'))`);

      const userResult = await client.query('SELECT id, is_admin FROM users WHERE id = $1 FOR UPDATE', [actorUserId]);
      if (!userResult.rowCount) {
        throw new AppError('USER_NOT_FOUND', 'User profile not found.', 404);
      }

      if (userResult.rows[0].is_admin as boolean) {
        await client.query('COMMIT');
        return { promoted: true };
      }

      const adminCount = await client.query('SELECT count(*)::int AS count FROM users WHERE is_admin = true');
      if ((adminCount.rows[0].count as number) > 0) {
        throw new AppError('ADMIN_BOOTSTRAP_ALREADY_COMPLETE', 'An admin already exists.', 409);
      }

      const tokenHash = hashToken(token);
      const tokenResult = await client.query(
        `SELECT id, expires_at, consumed_at
         FROM admin_bootstrap_tokens
         WHERE token_hash = $1
         FOR UPDATE`,
        [tokenHash]
      );

      if (!tokenResult.rowCount) {
        throw new AppError('ADMIN_BOOTSTRAP_TOKEN_INVALID', 'Bootstrap token is invalid.', 404);
      }

      const tokenRow = tokenResult.rows[0];
      if (tokenRow.consumed_at) {
        throw new AppError('ADMIN_BOOTSTRAP_TOKEN_CONSUMED', 'Bootstrap token has already been used.', 409);
      }
      if (new Date(tokenRow.expires_at as string).getTime() < Date.now()) {
        throw new AppError('ADMIN_BOOTSTRAP_TOKEN_EXPIRED', 'Bootstrap token has expired.', 401);
      }

      await client.query('UPDATE users SET is_admin = true, updated_at = now() WHERE id = $1', [actorUserId]);
      await client.query(
        `UPDATE admin_bootstrap_tokens
         SET consumed_at = now(), consumed_by_user_id = $1
         WHERE id = $2`,
        [actorUserId, tokenRow.id]
      );

      await client.query(
        `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, target_id, details_json)
         VALUES ($1, 'ADMIN', 'ADMIN_BOOTSTRAP_CLAIMED', 'user', $1, '{}'::jsonb)`,
        [actorUserId]
      );

      await client.query('COMMIT');
      return { promoted: true };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async createAdminInvite(actorAdminUserId: string, phone: string) {
    const token = generateOpaqueToken();
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + env.ADMIN_INVITE_TTL_HOURS * 60 * 60 * 1000);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE admin_invites
         SET revoked_at = now()
         WHERE invited_phone_e164 = $1
           AND accepted_at IS NULL
           AND revoked_at IS NULL`,
        [phone]
      );

      const insert = await client.query(
        `INSERT INTO admin_invites (invited_phone_e164, token_hash, invited_by_admin_user_id, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [phone, tokenHash, actorAdminUserId, expiresAt]
      );

      await client.query(
        `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, target_id, details_json)
         VALUES ($1, 'ADMIN', 'ADMIN_INVITE_CREATED', 'user', null, $2::jsonb)`,
        [actorAdminUserId, JSON.stringify({ invitedPhone: phone, inviteId: insert.rows[0].id })]
      );

      await client.query('COMMIT');
      return {
        inviteId: insert.rows[0].id as string,
        inviteToken: token,
        expiresAt
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async acceptAdminInvite(actorUserId: string, token: string) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const userResult = await client.query('SELECT id, phone_e164 FROM users WHERE id = $1 FOR UPDATE', [actorUserId]);
      if (!userResult.rowCount) {
        throw new AppError('USER_NOT_FOUND', 'User profile not found.', 404);
      }
      const userPhone = userResult.rows[0].phone_e164 as string;

      const tokenHash = hashToken(token);
      const inviteResult = await client.query(
        `SELECT id, invited_phone_e164, expires_at, accepted_at, revoked_at
         FROM admin_invites
         WHERE token_hash = $1
         FOR UPDATE`,
        [tokenHash]
      );

      if (!inviteResult.rowCount) {
        throw new AppError('ADMIN_INVITE_INVALID', 'Admin invite token is invalid.', 404);
      }

      const invite = inviteResult.rows[0];
      if (invite.accepted_at) {
        throw new AppError('ADMIN_INVITE_ALREADY_ACCEPTED', 'Admin invite has already been accepted.', 409);
      }
      if (invite.revoked_at) {
        throw new AppError('ADMIN_INVITE_REVOKED', 'Admin invite is no longer active.', 409);
      }
      if (new Date(invite.expires_at as string).getTime() < Date.now()) {
        throw new AppError('ADMIN_INVITE_EXPIRED', 'Admin invite has expired.', 401);
      }
      if ((invite.invited_phone_e164 as string) !== userPhone) {
        throw new AppError('ADMIN_INVITE_PHONE_MISMATCH', 'Admin invite does not match this account phone number.', 403);
      }

      await client.query('UPDATE users SET is_admin = true, updated_at = now() WHERE id = $1', [actorUserId]);
      await client.query(
        `UPDATE admin_invites
         SET accepted_at = now(), accepted_by_user_id = $1
         WHERE id = $2`,
        [actorUserId, invite.id]
      );

      await client.query(
        `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, target_id, details_json)
         VALUES ($1, 'ADMIN', 'ADMIN_INVITE_ACCEPTED', 'user', $1, $2::jsonb)`,
        [actorUserId, JSON.stringify({ inviteId: invite.id })]
      );

      await client.query('COMMIT');
      return { promoted: true };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

export const adminOnboardingService = new AdminOnboardingService();
