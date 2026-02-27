import { pool } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';

type GroupDirectoryQuery = {
  q?: string;
  limit: number;
  offset: number;
};

class GroupsService {
  async listDirectory(query: GroupDirectoryQuery) {
    const values: unknown[] = [];
    let where = `WHERE visibility = 'DIRECTORY_LISTED' AND status = 'ACTIVE'`;

    if (query.q?.trim()) {
      values.push(`%${query.q.trim()}%`);
      where += ` AND name ILIKE $${values.length}`;
    }

    values.push(query.limit, query.offset);

    const result = await pool.query(
      `SELECT id, name, description, visibility, status, created_at
       FROM groups
       ${where}
       ORDER BY name ASC
       LIMIT $${values.length - 1}
       OFFSET $${values.length}`,
      values
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      visibility: row.visibility,
      status: row.status,
      createdAt: row.created_at
    }));
  }

  async requestToJoin(userId: string, groupId: string) {
    await this.ensureGroupExists(groupId);

    const existing = await pool.query(
      `SELECT status
       FROM group_memberships
       WHERE user_id = $1 AND group_id = $2`,
      [userId, groupId]
    );

    if (!existing.rowCount) {
      await pool.query(
        `INSERT INTO group_memberships (user_id, group_id, role, status)
         VALUES ($1, $2, 'MEMBER', 'PENDING')`,
        [userId, groupId]
      );
    } else {
      const status = existing.rows[0].status as string;
      if (status === 'APPROVED') {
        return { requested: false, status: 'APPROVED' };
      }

      await pool.query(
        `UPDATE group_memberships
         SET status = 'PENDING', updated_at = now()
         WHERE user_id = $1 AND group_id = $2`,
        [userId, groupId]
      );
    }

    await this.writeAudit(userId, 'USER', 'GROUP_JOIN_REQUESTED', 'group', groupId, {});
    return { requested: true, status: 'PENDING' };
  }

  async listJoinRequests(actorUserId: string, groupId: string) {
    await this.ensureGroupManager(actorUserId, groupId);

    const result = await pool.query(
      `SELECT gm.user_id, u.full_name, u.phone_e164, gm.role, gm.status, gm.created_at
       FROM group_memberships gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = $1
         AND gm.status = 'PENDING'
       ORDER BY gm.created_at ASC`,
      [groupId]
    );

    return result.rows.map((row: any) => ({
      userId: row.user_id,
      fullName: row.full_name,
      phone: row.phone_e164,
      role: row.role,
      status: row.status,
      requestedAt: row.created_at
    }));
  }

  async approveJoinRequest(actorUserId: string, groupId: string, targetUserId: string) {
    const actorRole = await this.ensureGroupManager(actorUserId, groupId);

    const result = await pool.query(
      `UPDATE group_memberships
       SET status = 'APPROVED', approved_by_user_id = $3, updated_at = now()
       WHERE group_id = $1 AND user_id = $2 AND status = 'PENDING'
       RETURNING user_id, group_id, status`,
      [groupId, targetUserId, actorUserId]
    );

    if (!result.rowCount) {
      throw new AppError('GROUP_JOIN_REQUEST_NOT_FOUND', 'No pending join request for this user.', 404);
    }

    await this.writeAudit(actorUserId, actorRole, 'GROUP_JOIN_APPROVED', 'group', groupId, {
      targetUserId
    });

    return {
      userId: targetUserId,
      groupId,
      status: 'APPROVED'
    };
  }

  async denyJoinRequest(actorUserId: string, groupId: string, targetUserId: string) {
    const actorRole = await this.ensureGroupManager(actorUserId, groupId);

    const result = await pool.query(
      `UPDATE group_memberships
       SET status = 'DENIED', approved_by_user_id = $3, updated_at = now()
       WHERE group_id = $1 AND user_id = $2 AND status = 'PENDING'
       RETURNING user_id, group_id, status`,
      [groupId, targetUserId, actorUserId]
    );

    if (!result.rowCount) {
      throw new AppError('GROUP_JOIN_REQUEST_NOT_FOUND', 'No pending join request for this user.', 404);
    }

    await this.writeAudit(actorUserId, actorRole, 'GROUP_JOIN_DENIED', 'group', groupId, {
      targetUserId
    });

    return {
      userId: targetUserId,
      groupId,
      status: 'DENIED'
    };
  }

  async promoteCoordinator(actorUserId: string, groupId: string, targetUserId: string) {
    const actorRole = await this.ensureGroupManager(actorUserId, groupId);
    const target = await this.getTargetMembership(groupId, targetUserId);

    if (target.status !== 'APPROVED') {
      throw new AppError('GROUP_MEMBER_NOT_APPROVED', 'Only approved members can be promoted.', 409);
    }

    if (target.role === 'ADMIN' && actorRole !== 'ADMIN') {
      throw new AppError('FORBIDDEN', 'Only global admins can manage group-admin memberships.', 403);
    }

    if (target.role === 'COORDINATOR') {
      return { userId: targetUserId, groupId, role: 'COORDINATOR', status: target.status };
    }

    await pool.query(
      `UPDATE group_memberships
       SET role = 'COORDINATOR', updated_at = now()
       WHERE group_id = $1 AND user_id = $2`,
      [groupId, targetUserId]
    );

    await this.writeAudit(actorUserId, actorRole, 'GROUP_MEMBER_PROMOTED_COORDINATOR', 'group', groupId, {
      targetUserId
    });

    return { userId: targetUserId, groupId, role: 'COORDINATOR', status: 'APPROVED' };
  }

  async demoteToMember(actorUserId: string, groupId: string, targetUserId: string) {
    const actorRole = await this.ensureGroupManager(actorUserId, groupId);
    const target = await this.getTargetMembership(groupId, targetUserId);

    if (target.status !== 'APPROVED') {
      throw new AppError('GROUP_MEMBER_NOT_APPROVED', 'Only approved members can be demoted.', 409);
    }

    if (target.role === 'ADMIN' && actorRole !== 'ADMIN') {
      throw new AppError('FORBIDDEN', 'Only global admins can manage group-admin memberships.', 403);
    }

    if (targetUserId === actorUserId && actorRole !== 'ADMIN') {
      throw new AppError('FORBIDDEN', 'Coordinators cannot demote themselves.', 403);
    }

    await pool.query(
      `UPDATE group_memberships
       SET role = 'MEMBER', updated_at = now()
       WHERE group_id = $1 AND user_id = $2`,
      [groupId, targetUserId]
    );

    await this.writeAudit(actorUserId, actorRole, 'GROUP_MEMBER_DEMOTED_MEMBER', 'group', groupId, {
      targetUserId
    });

    return { userId: targetUserId, groupId, role: 'MEMBER', status: 'APPROVED' };
  }

  async removeMember(actorUserId: string, groupId: string, targetUserId: string) {
    const actorRole = await this.ensureGroupManager(actorUserId, groupId);
    const target = await this.getTargetMembership(groupId, targetUserId);

    if (target.role === 'ADMIN' && actorRole !== 'ADMIN') {
      throw new AppError('FORBIDDEN', 'Only global admins can remove group-admin memberships.', 403);
    }

    if (targetUserId === actorUserId && actorRole !== 'ADMIN') {
      throw new AppError('FORBIDDEN', 'Coordinators cannot remove themselves.', 403);
    }

    await pool.query(
      `UPDATE group_memberships
       SET status = 'REMOVED', updated_at = now()
       WHERE group_id = $1 AND user_id = $2`,
      [groupId, targetUserId]
    );

    await this.writeAudit(actorUserId, actorRole, 'GROUP_MEMBER_REMOVED', 'group', groupId, {
      targetUserId
    });

    return { userId: targetUserId, groupId, status: 'REMOVED' };
  }

  private async ensureGroupExists(groupId: string) {
    const group = await pool.query('SELECT id FROM groups WHERE id = $1 AND status = \'ACTIVE\'', [groupId]);
    if (!group.rowCount) {
      throw new AppError('GROUP_NOT_FOUND', 'Group not found or inactive.', 404);
    }
  }

  private async ensureGroupManager(actorUserId: string, groupId: string): Promise<'COORDINATOR' | 'ADMIN'> {
    await this.ensureGroupExists(groupId);

    const admin = await pool.query('SELECT is_admin FROM users WHERE id = $1', [actorUserId]);
    if (!admin.rowCount) {
      throw new AppError('USER_NOT_FOUND', 'Acting user was not found.', 404);
    }

    if (admin.rows[0].is_admin as boolean) {
      return 'ADMIN';
    }

    const membership = await pool.query(
      `SELECT 1
       FROM group_memberships
       WHERE user_id = $1
         AND group_id = $2
         AND status = 'APPROVED'
         AND role IN ('COORDINATOR', 'ADMIN')
       LIMIT 1`,
      [actorUserId, groupId]
    );

    if (!membership.rowCount) {
      throw new AppError('FORBIDDEN', 'Coordinator or admin permissions are required for this group.', 403);
    }

    return 'COORDINATOR';
  }

  private async getTargetMembership(groupId: string, targetUserId: string) {
    const result = await pool.query(
      `SELECT role, status
       FROM group_memberships
       WHERE group_id = $1 AND user_id = $2`,
      [groupId, targetUserId]
    );

    if (!result.rowCount) {
      throw new AppError('GROUP_MEMBERSHIP_NOT_FOUND', 'Target user is not a member of this group.', 404);
    }

    return {
      role: result.rows[0].role as 'MEMBER' | 'COORDINATOR' | 'ADMIN',
      status: result.rows[0].status as 'PENDING' | 'APPROVED' | 'DENIED' | 'REMOVED'
    };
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

export const groupsService = new GroupsService();
