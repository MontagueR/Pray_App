import { pool } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';

type UsageQuery = {
  period: 'MONTH' | 'QUARTER' | 'YEAR' | 'LIFETIME';
  scope: 'GLOBAL' | 'GROUP';
  groupId?: string;
};

type ActivityLogQuery = {
  dateFrom?: string;
  dateTo?: string;
  action?: string;
  groupId?: string;
  limit: number;
  offset: number;
};

class AdminReportsService {
  async usage(query: UsageQuery) {
    if (query.scope === 'GROUP' && !query.groupId) {
      throw new AppError('VALIDATION_ERROR', 'groupId is required when scope is GROUP.', 400);
    }

    const startDate = this.getStartDate(query.period);
    const endDate = new Date();
    const dateWhere = query.period === 'LIFETIME' ? '' : 'AND p.created_at >= $1 AND p.created_at <= $2';
    const dateParams = query.period === 'LIFETIME' ? [] : [startDate.toISOString(), endDate.toISOString()];

    const groupJoin = query.scope === 'GROUP' ? 'JOIN prayer_group_targets pgt ON pgt.prayer_id = p.id' : '';
    const groupWhere = query.scope === 'GROUP' ? `AND pgt.group_id = $${dateParams.length + 1}::uuid` : '';
    const groupParams = query.scope === 'GROUP' ? [...dateParams, query.groupId] : dateParams;

    const prayersSubmitted = await pool.query(
      `SELECT count(*)::int AS count
       FROM prayers p
       ${groupJoin}
       WHERE 1=1
         ${dateWhere}
         ${groupWhere}`,
      groupParams
    );

    const prayersShared = await pool.query(
      `SELECT count(*)::int AS count
       FROM prayers p
       ${groupJoin}
       WHERE p.visibility IN ('SHARED_ALL', 'SHARED_GROUP')
         ${dateWhere}
         ${groupWhere}`,
      groupParams
    );

    const prayersActive = await pool.query(
      `SELECT count(*)::int AS count
       FROM prayers p
       ${groupJoin}
       WHERE p.status = 'ACTIVE'
         ${dateWhere}
         ${groupWhere}`,
      groupParams
    );

    const prayersAnswered = await pool.query(
      `SELECT count(*)::int AS count
       FROM prayers p
       ${groupJoin}
       WHERE p.status = 'ANSWERED'
         ${dateWhere}
         ${groupWhere}`,
      groupParams
    );

    const prayersRemoved = await pool.query(
      `SELECT count(*)::int AS count
       FROM prayers p
       ${groupJoin}
       WHERE p.status = 'REMOVED'
         ${dateWhere}
         ${groupWhere}`,
      groupParams
    );

    const avgDuration = await pool.query(
      `SELECT
         avg(extract(epoch from (p.status_changed_at - p.created_at)))::float AS seconds
       FROM prayers p
       ${groupJoin}
       WHERE p.status IN ('ANSWERED', 'REMOVED')
         AND p.status_changed_at IS NOT NULL
         ${dateWhere}
         ${groupWhere}`,
      groupParams
    );

    const prayResponses = await pool.query(
      `SELECT count(*)::int AS count
       FROM prayer_events e
       JOIN prayers p ON p.id = e.prayer_id
       ${query.scope === 'GROUP' ? 'JOIN prayer_group_targets pgt ON pgt.prayer_id = p.id' : ''}
       WHERE e.event_type = 'PRAYED'
         ${query.period === 'LIFETIME' ? '' : 'AND e.created_at >= $1 AND e.created_at <= $2'}
         ${query.scope === 'GROUP' ? `AND pgt.group_id = $${dateParams.length + 1}::uuid` : ''}`,
      groupParams
    );

    return {
      period: query.period,
      scope: query.scope,
      groupId: query.groupId ?? null,
      metrics: {
        prayersSubmitted: prayersSubmitted.rows[0].count as number,
        prayersShared: prayersShared.rows[0].count as number,
        prayersActive: prayersActive.rows[0].count as number,
        prayersAnswered: prayersAnswered.rows[0].count as number,
        prayersRemoved: prayersRemoved.rows[0].count as number,
        averageActiveDurationSeconds: avgDuration.rows[0].seconds ? Math.round(avgDuration.rows[0].seconds) : null,
        prayResponses: prayResponses.rows[0].count as number
      }
    };
  }

  async activityLog(query: ActivityLogQuery) {
    const values: unknown[] = [];
    const where: string[] = [];

    if (query.dateFrom) {
      values.push(query.dateFrom);
      where.push(`created_at >= $${values.length}::timestamptz`);
    }

    if (query.dateTo) {
      values.push(query.dateTo);
      where.push(`created_at <= $${values.length}::timestamptz`);
    }

    if (query.action) {
      values.push(query.action);
      where.push(`action = $${values.length}`);
    }

    if (query.groupId) {
      values.push(query.groupId);
      where.push(`group_id = $${values.length}::uuid`);
    }

    values.push(query.limit, query.offset);

    const result = await pool.query(
      `SELECT id, actor_user_id, actor_role, action, target_type, target_id, group_id, details_json, created_at
       FROM admin_audit_log
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY created_at DESC
       LIMIT $${values.length - 1}
       OFFSET $${values.length}`,
      values
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      actorUserId: row.actor_user_id,
      actorRole: row.actor_role,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      groupId: row.group_id,
      details: row.details_json,
      createdAt: row.created_at
    }));
  }

  private getStartDate(period: UsageQuery['period']) {
    const now = new Date();

    if (period === 'LIFETIME') {
      return new Date(0);
    }

    if (period === 'MONTH') {
      return new Date(now.getFullYear(), now.getMonth(), 1);
    }

    if (period === 'QUARTER') {
      const quarterStartMonth = Math.floor(now.getMonth() / 3) * 3;
      return new Date(now.getFullYear(), quarterStartMonth, 1);
    }

    return new Date(now.getFullYear(), 0, 1);
  }
}

export const adminReportsService = new AdminReportsService();
