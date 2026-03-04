import { pool } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';

type AdminUpdateUserInput = {
  fullName?: string;
  phone?: string;
  accountStatus?: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
  isAdmin?: boolean;
};

type AdminDemoSeedInput = {
  prayerCount: number;
  notificationCount: number;
  includeGroup: boolean;
};

class AdminService {
  async listUsers(query: { q?: string; limit: number; offset: number }) {
    const values: unknown[] = [];
    let where = '';

    if (query.q?.trim()) {
      values.push(`%${query.q.trim()}%`);
      where = `WHERE full_name ILIKE $${values.length} OR phone_e164 ILIKE $${values.length}`;
    }

    values.push(query.limit, query.offset);

    const result = await pool.query(
      `SELECT id, full_name, phone_e164, is_phone_verified, is_admin, account_status, created_at
       FROM users
       ${where}
       ORDER BY created_at DESC
       LIMIT $${values.length - 1}
       OFFSET $${values.length}`,
      values
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      fullName: row.full_name,
      phone: row.phone_e164,
      isPhoneVerified: row.is_phone_verified,
      isAdmin: row.is_admin,
      accountStatus: row.account_status,
      createdAt: row.created_at
    }));
  }

  async updateUser(actorUserId: string, targetUserId: string, input: AdminUpdateUserInput) {
    if (input.phone) {
      const dup = await pool.query('SELECT id FROM users WHERE phone_e164 = $1 AND id <> $2', [
        input.phone,
        targetUserId
      ]);
      if (dup.rowCount) {
        throw new AppError('AUTH_PHONE_ALREADY_EXISTS', 'Phone number already belongs to another account.', 409);
      }
    }

    const updates: string[] = [];
    const values: unknown[] = [targetUserId];

    if (input.fullName !== undefined) {
      values.push(input.fullName);
      updates.push(`full_name = $${values.length}`);
    }
    if (input.phone !== undefined) {
      values.push(input.phone);
      updates.push(`phone_e164 = $${values.length}`);
    }
    if (input.accountStatus !== undefined) {
      values.push(input.accountStatus);
      updates.push(`account_status = $${values.length}`);
    }
    if (input.isAdmin !== undefined) {
      values.push(input.isAdmin);
      updates.push(`is_admin = $${values.length}`);
    }

    values.push(actorUserId, JSON.stringify(input));

    const query = `
      WITH updated AS (
        UPDATE users
        SET ${updates.join(', ')}, updated_at = now()
        WHERE id = $1
        RETURNING id, full_name, phone_e164, is_phone_verified, is_admin, account_status, created_at
      )
      INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, target_id, details_json)
      SELECT $${values.length - 1}, 'ADMIN', 'ADMIN_USER_UPDATED', 'user', id, $${values.length}::jsonb
      FROM updated
      RETURNING target_id
    `;

    const auditInsert = await pool.query(query, values);
    if (!auditInsert.rowCount) {
      throw new AppError('USER_NOT_FOUND', 'Target user not found.', 404);
    }

    const result = await pool.query(
      `SELECT id, full_name, phone_e164, is_phone_verified, is_admin, account_status, created_at
       FROM users
       WHERE id = $1`,
      [targetUserId]
    );

    const row = result.rows[0];
    return {
      id: row.id,
      fullName: row.full_name,
      phone: row.phone_e164,
      isPhoneVerified: row.is_phone_verified,
      isAdmin: row.is_admin,
      accountStatus: row.account_status,
      createdAt: row.created_at
    };
  }

  async seedDemoData(actorUserId: string, input: AdminDemoSeedInput) {
    const client = await pool.connect();
    const markerPrefix = 'DEMO::SEED::';
    const demoTag = 'DEMO_SEED_V1';
    const stamp = new Date().toISOString().replace(/[T:.]/g, '-');

    try {
      await client.query('BEGIN');
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('admin-demo-seed'))`);

      let groupId: string | null = null;
      if (input.includeGroup) {
        const group = await client.query(
          `INSERT INTO groups (name, description, visibility, status, created_by_user_id, approved_by_user_id)
           VALUES ($1, $2, 'DIRECTORY_LISTED', 'ACTIVE', $3, $3)
           RETURNING id`,
          [`${markerPrefix}Group ${stamp}`, `${markerPrefix}Coordinator demo group`, actorUserId]
        );
        groupId = group.rows[0].id as string;

        await client.query(
          `INSERT INTO group_memberships (user_id, group_id, role, status, approved_by_user_id)
           VALUES ($1, $2, 'COORDINATOR', 'APPROVED', $1)
           ON CONFLICT (user_id, group_id)
           DO UPDATE SET role = 'COORDINATOR', status = 'APPROVED', approved_by_user_id = $1, updated_at = now()`,
          [actorUserId, groupId]
        );
      }

      const createdPrayerIds: string[] = [];
      for (let i = 0; i < input.prayerCount; i += 1) {
        const visibility = groupId && i % 2 === 1 ? 'SHARED_GROUP' : 'SHARED_ALL';
        const prayer = await client.query(
          `INSERT INTO prayers (owner_user_id, title, note, visibility, share_anonymous)
           VALUES ($1, $2, $3, $4::prayer_visibility, false)
           RETURNING id`,
          [actorUserId, `${markerPrefix}Prayer ${i + 1} ${stamp}`, `${markerPrefix}Generated demo prayer`, visibility]
        );
        const prayerId = prayer.rows[0].id as string;
        createdPrayerIds.push(prayerId);

        if (visibility === 'SHARED_GROUP' && groupId) {
          await client.query(`INSERT INTO prayer_group_targets (prayer_id, group_id) VALUES ($1, $2)`, [prayerId, groupId]);
        }
      }

      if (input.notificationCount > 0) {
        for (let i = 0; i < input.notificationCount; i += 1) {
          await client.query(
            `INSERT INTO notifications (user_id, kind, channel, delivery_mode, payload_json, status)
             VALUES ($1, 'SYSTEM', 'PUSH', 'IMMEDIATE', $2::jsonb, 'PENDING')`,
            [
              actorUserId,
              JSON.stringify({
                demoTag,
                markerPrefix,
                index: i + 1,
                message: 'Demo seeded notification'
              })
            ]
          );
        }
      }

      await client.query(
        `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, details_json)
         VALUES ($1, 'ADMIN', 'ADMIN_DEMO_SEED', 'system', $2::jsonb)`,
        [
          actorUserId,
          JSON.stringify({
            markerPrefix,
            demoTag,
            groupId,
            prayerCount: createdPrayerIds.length,
            notificationCount: input.notificationCount
          })
        ]
      );

      await client.query('COMMIT');
      return {
        markerPrefix,
        demoTag,
        created: {
          groupId,
          prayerCount: createdPrayerIds.length,
          notificationCount: input.notificationCount
        }
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async cleanupDemoData(actorUserId: string) {
    const client = await pool.connect();
    const markerPrefix = 'DEMO::SEED::';
    const demoTag = 'DEMO_SEED_V1';

    try {
      await client.query('BEGIN');
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('admin-demo-cleanup'))`);

      const notificationsDeleted = await client.query(
        `DELETE FROM notifications WHERE payload_json->>'demoTag' = $1`,
        [demoTag]
      );

      const prayersDeleted = await client.query(`DELETE FROM prayers WHERE title LIKE $1`, [`${markerPrefix}%`]);
      const groupsDeleted = await client.query(`DELETE FROM groups WHERE name LIKE $1`, [`${markerPrefix}%`]);

      await client.query(
        `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, details_json)
         VALUES ($1, 'ADMIN', 'ADMIN_DEMO_CLEANUP', 'system', $2::jsonb)`,
        [
          actorUserId,
          JSON.stringify({
            markerPrefix,
            demoTag,
            notificationsDeleted: notificationsDeleted.rowCount ?? 0,
            prayersDeleted: prayersDeleted.rowCount ?? 0,
            groupsDeleted: groupsDeleted.rowCount ?? 0
          })
        ]
      );

      await client.query('COMMIT');
      return {
        markerPrefix,
        demoTag,
        deleted: {
          notifications: notificationsDeleted.rowCount ?? 0,
          prayers: prayersDeleted.rowCount ?? 0,
          groups: groupsDeleted.rowCount ?? 0
        }
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

export const adminService = new AdminService();
