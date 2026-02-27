import { pool } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';

type AdminUpdateUserInput = {
  fullName?: string;
  phone?: string;
  accountStatus?: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
  isAdmin?: boolean;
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
}

export const adminService = new AdminService();
