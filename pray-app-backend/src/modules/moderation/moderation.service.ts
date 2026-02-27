import { pool } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';

class ModerationService {
  async reportPrayer(userId: string, prayerId: string, reason?: string) {
    const prayer = await pool.query('SELECT id FROM prayers WHERE id = $1', [prayerId]);
    if (!prayer.rowCount) {
      throw new AppError('PRAYER_NOT_FOUND', 'Prayer was not found.', 404);
    }

    const existing = await pool.query(
      `SELECT id
       FROM prayer_reports
       WHERE prayer_id = $1
         AND reported_by_user_id = $2
         AND status = 'OPEN'
       LIMIT 1`,
      [prayerId, userId]
    );

    if (existing.rowCount) {
      return { reported: false, status: 'OPEN' };
    }

    await pool.query(
      `INSERT INTO prayer_reports (prayer_id, reported_by_user_id, reason)
       VALUES ($1, $2, $3)`,
      [prayerId, userId, reason ?? null]
    );

    await this.writeAudit(userId, 'USER', 'PRAYER_REPORTED', 'prayer', prayerId, {
      reasonProvided: Boolean(reason)
    });

    return { reported: true, status: 'OPEN' };
  }

  async archivePrayer(actorUserId: string, prayerId: string, reviewerNote?: string) {
    const role = await this.ensureModerationPermission(actorUserId, prayerId);

    const updated = await pool.query(
      `UPDATE prayers
       SET status = 'ARCHIVED_BY_ADMIN', status_changed_at = now(), updated_at = now()
       WHERE id = $1 AND status <> 'ARCHIVED_BY_ADMIN'
       RETURNING id, status`,
      [prayerId]
    );

    if (!updated.rowCount) {
      throw new AppError('PRAYER_NOT_FOUND', 'Prayer not found or already archived.', 404);
    }

    await pool.query(
      `UPDATE prayer_reports
       SET status = 'RESOLVED', reviewed_by_user_id = $2, reviewed_at = now(), reviewer_note = $3
       WHERE prayer_id = $1 AND status = 'OPEN'`,
      [prayerId, actorUserId, reviewerNote ?? null]
    );

    await this.writeAudit(actorUserId, role, 'PRAYER_ARCHIVED_BY_MODERATION', 'prayer', prayerId, {
      reviewerNoteProvided: Boolean(reviewerNote)
    });

    return {
      prayerId,
      status: 'ARCHIVED_BY_ADMIN'
    };
  }

  async dismissPrayerReports(actorUserId: string, prayerId: string, reviewerNote?: string) {
    const role = await this.ensureModerationPermission(actorUserId, prayerId);

    const updated = await pool.query(
      `UPDATE prayer_reports
       SET status = 'DISMISSED', reviewed_by_user_id = $2, reviewed_at = now(), reviewer_note = $3
       WHERE prayer_id = $1
         AND status = 'OPEN'
       RETURNING id`,
      [prayerId, actorUserId, reviewerNote ?? null]
    );

    if (!updated.rowCount) {
      throw new AppError('PRAYER_REPORT_NOT_FOUND', 'No open prayer reports were found for this prayer.', 404);
    }

    await this.writeAudit(actorUserId, role, 'PRAYER_REPORT_DISMISSED', 'prayer', prayerId, {
      dismissedCount: updated.rowCount,
      reviewerNoteProvided: Boolean(reviewerNote)
    });

    return {
      prayerId,
      status: 'DISMISSED',
      dismissedCount: updated.rowCount
    };
  }

  private async ensureModerationPermission(actorUserId: string, prayerId: string): Promise<'COORDINATOR' | 'ADMIN'> {
    const actor = await pool.query('SELECT is_admin FROM users WHERE id = $1', [actorUserId]);
    if (!actor.rowCount) {
      throw new AppError('USER_NOT_FOUND', 'User was not found.', 404);
    }

    if (actor.rows[0].is_admin as boolean) {
      return 'ADMIN';
    }

    const prayer = await pool.query(
      `SELECT visibility
       FROM prayers
       WHERE id = $1`,
      [prayerId]
    );

    if (!prayer.rowCount) {
      throw new AppError('PRAYER_NOT_FOUND', 'Prayer was not found.', 404);
    }

    const visibility = prayer.rows[0].visibility as 'PRIVATE' | 'SHARED_GROUP' | 'SHARED_ALL';
    if (visibility !== 'SHARED_GROUP') {
      throw new AppError('FORBIDDEN', 'Only admins can archive non-group prayers.', 403);
    }

    const coordinator = await pool.query(
      `SELECT 1
       FROM prayer_group_targets pgt
       JOIN group_memberships gm ON gm.group_id = pgt.group_id
       WHERE pgt.prayer_id = $1
         AND gm.user_id = $2
         AND gm.status = 'APPROVED'
         AND gm.role IN ('COORDINATOR', 'ADMIN')
       LIMIT 1`,
      [prayerId, actorUserId]
    );

    if (!coordinator.rowCount) {
      throw new AppError('FORBIDDEN', 'Coordinator or admin permissions are required to archive this prayer.', 403);
    }

    return 'COORDINATOR';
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

export const moderationService = new ModerationService();
