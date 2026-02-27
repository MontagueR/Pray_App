import { env } from '../config/env.js';
import { pool } from '../lib/db.js';
import { deliverNotification } from '../modules/notifications/delivery.js';

type WorkerNotificationRow = {
  id: string;
  user_id: string;
  phone_e164: string | null;
  kind: string;
  channel: 'SMS' | 'PUSH';
  delivery_mode: 'IMMEDIATE' | 'DIGEST';
  payload_json: Record<string, unknown>;
  retry_count: number;
};

export async function processNotificationsBatch(batchSize = 100) {
  const result = await pool.query(
    `SELECT n.id, n.user_id, u.phone_e164, n.kind, n.channel, n.delivery_mode, n.payload_json, n.retry_count
     FROM notifications n
     LEFT JOIN users u ON u.id = n.user_id
     WHERE n.status = 'PENDING'
       AND (n.scheduled_at IS NULL OR n.scheduled_at <= now())
     ORDER BY n.scheduled_at NULLS FIRST, n.created_at ASC
     LIMIT $1`,
    [batchSize]
  );

  let sent = 0;
  let failed = 0;
  let retried = 0;
  let skipped = 0;
  const providerErrors: Record<string, number> = {};

  function countProviderError(error?: string) {
    if (!error) {
      return;
    }
    const code = error.split(':', 1)[0] || error;
    providerErrors[code] = (providerErrors[code] ?? 0) + 1;
  }

  for (const row of result.rows as WorkerNotificationRow[]) {
    const delivery = await deliverNotification({
      channel: row.channel,
      recipientPhone: row.phone_e164,
      payload: row.payload_json
    });

    if (delivery.outcome === 'SENT') {
      await pool.query(
        `UPDATE notifications
         SET status = 'SENT', sent_at = now(), last_error = NULL
         WHERE id = $1`,
        [row.id]
      );
      sent += 1;
      continue;
    }

    if (delivery.outcome === 'SKIPPED') {
      countProviderError(delivery.error);
      await pool.query(
        `UPDATE notifications
         SET status = 'SKIPPED', last_error = $2
         WHERE id = $1`,
        [row.id, delivery.error ?? null]
      );
      skipped += 1;
      continue;
    }

    const nextRetryCount = row.retry_count + 1;
    if (delivery.outcome === 'RETRY' && nextRetryCount <= env.NOTIFICATION_MAX_RETRIES) {
      countProviderError(delivery.error);
      const retryDelaySeconds = env.NOTIFICATION_BASE_RETRY_SECONDS * 2 ** (nextRetryCount - 1);
      await pool.query(
        `UPDATE notifications
         SET retry_count = $2,
             last_error = $3,
             scheduled_at = now() + ($4::text || ' seconds')::interval,
             status = 'PENDING'
         WHERE id = $1`,
        [row.id, nextRetryCount, delivery.error ?? null, retryDelaySeconds]
      );
      retried += 1;
      continue;
    }

    countProviderError(delivery.error);
    await pool.query(
      `UPDATE notifications
       SET status = 'FAILED', retry_count = $2, last_error = $3
       WHERE id = $1`,
      [row.id, nextRetryCount, delivery.error ?? 'DELIVERY_FAILED']
    );
    failed += 1;
  }

  return {
    scanned: result.rowCount,
    sent,
    failed,
    retried,
    skipped,
    providerErrors
  };
}
