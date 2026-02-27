import { pool } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';

type UpdatePreferencesInput = {
  requestNoticeFrequency: 'IMMEDIATE' | 'DAILY_DIGEST' | 'NEVER';
  requestNoticeTimeLocal?: string | null;
  requestNoticeChannels: Array<'PUSH' | 'SMS'>;
  activityNoticeFrequency: 'IMMEDIATE' | 'DAILY_DIGEST' | 'NEVER';
  activityNoticeTimeLocal?: string | null;
  activityNoticeChannels: Array<'PUSH' | 'SMS'>;
  timezone: string;
};

class MeService {
  async getMe(userId: string) {
    const result = await pool.query(
      `SELECT
        u.id,
        u.full_name,
        u.phone_e164,
        u.is_phone_verified,
        u.is_admin,
        u.account_status,
        u.default_pray_identity,
        p.request_notice_frequency,
        p.request_notice_time_local,
        p.request_notice_channels,
        p.activity_notice_frequency,
        p.activity_notice_time_local,
        p.activity_notice_channels,
        p.timezone
      FROM users u
      JOIN user_notification_preferences p ON p.user_id = u.id
      WHERE u.id = $1`,
      [userId]
    );

    if (!result.rowCount) {
      throw new AppError('USER_NOT_FOUND', 'User profile not found.', 404);
    }

    const row = result.rows[0];
    return {
      id: row.id,
      fullName: row.full_name,
      phone: row.phone_e164,
      isPhoneVerified: row.is_phone_verified,
      isAdmin: row.is_admin,
      accountStatus: row.account_status,
      defaultPrayIdentity: row.default_pray_identity,
      immutableFields: ['fullName', 'phone'],
      preferences: {
        requestNoticeFrequency: row.request_notice_frequency,
        requestNoticeTimeLocal: row.request_notice_time_local,
        requestNoticeChannels: row.request_notice_channels,
        activityNoticeFrequency: row.activity_notice_frequency,
        activityNoticeTimeLocal: row.activity_notice_time_local,
        activityNoticeChannels: row.activity_notice_channels,
        timezone: row.timezone
      }
    };
  }

  async updatePreferences(userId: string, input: UpdatePreferencesInput) {
    await pool.query(
      `UPDATE user_notification_preferences
       SET request_notice_frequency = $2,
           request_notice_time_local = $3,
           request_notice_channels = $4,
           activity_notice_frequency = $5,
           activity_notice_time_local = $6,
           activity_notice_channels = $7,
           timezone = $8,
           updated_at = now()
       WHERE user_id = $1`,
      [
        userId,
        input.requestNoticeFrequency,
        input.requestNoticeTimeLocal ?? null,
        input.requestNoticeChannels,
        input.activityNoticeFrequency,
        input.activityNoticeTimeLocal ?? null,
        input.activityNoticeChannels,
        input.timezone
      ]
    );

    await pool.query(
      `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, target_id, details_json)
       VALUES ($1, 'USER', 'PREFERENCES_UPDATED', 'user', $1, $2::jsonb)`,
      [
        userId,
        JSON.stringify({
          requestNoticeFrequency: input.requestNoticeFrequency,
          activityNoticeFrequency: input.activityNoticeFrequency,
          timezone: input.timezone
        })
      ]
    );

    return this.getMe(userId);
  }
}

export const meService = new MeService();
