import { pool } from '../../lib/db.js';
import { nextDigestScheduledAt } from './scheduling.js';

type PrayerActivityInput = {
  prayerId: string;
  ownerUserId: string;
  actorUserId: string;
  outwardIdentity: 'NAMED' | 'ANONYMOUS';
};

class NotificationsService {
  async enqueuePrayerActivity(input: PrayerActivityInput) {
    if (input.ownerUserId === input.actorUserId) {
      return { enqueued: 0 };
    }

    const pref = await pool.query(
      `SELECT activity_notice_frequency, activity_notice_time_local, activity_notice_channels, timezone
       FROM user_notification_preferences
       WHERE user_id = $1`,
      [input.ownerUserId]
    );

    if (!pref.rowCount) {
      return { enqueued: 0 };
    }

    const row = pref.rows[0];
    const frequency = row.activity_notice_frequency as 'IMMEDIATE' | 'DAILY_DIGEST' | 'NEVER';
    const digestTimeLocal = row.activity_notice_time_local as string | null;
    const timezone = row.timezone as string;
    const channels = (row.activity_notice_channels as Array<'PUSH' | 'SMS'>) ?? [];

    if (frequency === 'NEVER' || channels.length === 0) {
      return { enqueued: 0 };
    }

    const deliveryMode = frequency === 'IMMEDIATE' ? 'IMMEDIATE' : 'DIGEST';
    const scheduledAt =
      frequency === 'IMMEDIATE' ? new Date() : nextDigestScheduledAt(digestTimeLocal, timezone);

    const payload = {
      type: 'PRAYER_ACTIVITY',
      prayerId: input.prayerId,
      outwardIdentity: input.outwardIdentity,
      actorUserId: input.actorUserId
    };

    for (const channel of channels) {
      await pool.query(
        `INSERT INTO notifications (user_id, kind, channel, delivery_mode, payload_json, status, scheduled_at)
         VALUES ($1, 'PRAYER_ACTIVITY', $2, $3, $4::jsonb, 'PENDING', $5)`,
        [input.ownerUserId, channel, deliveryMode, JSON.stringify(payload), scheduledAt]
      );
    }

    return { enqueued: channels.length };
  }

  async listForUser(userId: string, limit: number, offset: number) {
    const result = await pool.query(
      `SELECT id, kind, channel, delivery_mode, payload_json, status, retry_count, last_error, scheduled_at, sent_at, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      kind: row.kind,
      channel: row.channel,
      deliveryMode: row.delivery_mode,
      payload: row.payload_json,
      status: row.status,
      retryCount: row.retry_count,
      lastError: row.last_error,
      scheduledAt: row.scheduled_at,
      sentAt: row.sent_at,
      createdAt: row.created_at
    }));
  }
}

export const notificationsService = new NotificationsService();
