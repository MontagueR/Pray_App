import { randomUUID } from 'node:crypto';
import { pool } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';

class GroupProposalsService {
  async createProposal(userId: string, input: { proposedName: string; description?: string }) {
    const existing = await pool.query(
      `SELECT id
       FROM group_proposals
       WHERE proposed_by_user_id = $1
         AND lower(proposed_name) = lower($2)
         AND status = 'PENDING'
       LIMIT 1`,
      [userId, input.proposedName]
    );

    if (existing.rowCount) {
      throw new AppError('GROUP_PROPOSAL_DUPLICATE', 'A pending proposal with this name already exists.', 409);
    }

    const created = await pool.query(
      `INSERT INTO group_proposals (proposed_by_user_id, proposed_name, description)
       VALUES ($1, $2, $3)
       RETURNING id, proposed_by_user_id, proposed_name, description, status, created_at`,
      [userId, input.proposedName, input.description ?? null]
    );

    const row = created.rows[0];

    await this.writeAudit(userId, 'USER', 'GROUP_PROPOSAL_SUBMITTED', 'group_proposal', row.id as string, {
      proposedName: row.proposed_name
    });

    return {
      id: row.id,
      proposedByUserId: row.proposed_by_user_id,
      proposedName: row.proposed_name,
      description: row.description,
      status: row.status,
      createdAt: row.created_at
    };
  }

  async listProposals(actorUserId: string, query: { status?: 'PENDING' | 'APPROVED' | 'DENIED'; limit: number; offset: number }) {
    await this.ensureAdmin(actorUserId);

    const values: unknown[] = [];
    let where = '';

    if (query.status) {
      values.push(query.status);
      where = `WHERE gp.status = $${values.length}`;
    }

    values.push(query.limit, query.offset);

    const result = await pool.query(
      `SELECT gp.id, gp.proposed_by_user_id, u.full_name AS proposed_by_name,
              gp.proposed_name, gp.description, gp.status, gp.reviewed_by_user_id,
              gp.reviewed_at, gp.created_at
       FROM group_proposals gp
       JOIN users u ON u.id = gp.proposed_by_user_id
       ${where}
       ORDER BY gp.created_at DESC
       LIMIT $${values.length - 1}
       OFFSET $${values.length}`,
      values
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      proposedByUserId: row.proposed_by_user_id,
      proposedByName: row.proposed_by_name,
      proposedName: row.proposed_name,
      description: row.description,
      status: row.status,
      reviewedByUserId: row.reviewed_by_user_id,
      reviewedAt: row.reviewed_at,
      createdAt: row.created_at
    }));
  }

  async approveProposal(actorUserId: string, proposalId: string) {
    await this.ensureAdmin(actorUserId);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const proposal = await client.query(
        `SELECT id, proposed_by_user_id, proposed_name, description, status
         FROM group_proposals
         WHERE id = $1
         FOR UPDATE`,
        [proposalId]
      );

      if (!proposal.rowCount) {
        throw new AppError('GROUP_PROPOSAL_NOT_FOUND', 'Group proposal not found.', 404);
      }

      const row = proposal.rows[0];
      if (row.status !== 'PENDING') {
        throw new AppError('GROUP_PROPOSAL_NOT_PENDING', 'Only pending proposals can be approved.', 409);
      }

      const existingGroup = await client.query(
        'SELECT id FROM groups WHERE lower(name) = lower($1) LIMIT 1',
        [row.proposed_name]
      );

      if (existingGroup.rowCount) {
        throw new AppError('GROUP_NAME_EXISTS', 'A group with this name already exists.', 409);
      }

      const groupId = randomUUID();
      await client.query(
        `INSERT INTO groups (id, name, description, visibility, status, created_by_user_id, approved_by_user_id)
         VALUES ($1, $2, $3, 'DIRECTORY_LISTED', 'ACTIVE', $4, $5)`,
        [groupId, row.proposed_name, row.description ?? null, row.proposed_by_user_id, actorUserId]
      );

      await client.query(
        `UPDATE group_proposals
         SET status = 'APPROVED', reviewed_by_user_id = $2, reviewed_at = now()
         WHERE id = $1
           AND status = 'PENDING'`,
        [proposalId, actorUserId]
      );

      await client.query(
        `INSERT INTO group_memberships (user_id, group_id, role, status, approved_by_user_id)
         VALUES ($1, $2, 'COORDINATOR', 'APPROVED', $3)
         ON CONFLICT (user_id, group_id)
         DO UPDATE SET role = 'COORDINATOR', status = 'APPROVED', approved_by_user_id = $3, updated_at = now()`,
        [row.proposed_by_user_id, groupId, actorUserId]
      );

      await client.query(
        `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, target_id, details_json)
         VALUES ($1, 'ADMIN', 'GROUP_PROPOSAL_APPROVED', 'group_proposal', $2, $3::jsonb)`,
        [
          actorUserId,
          proposalId,
          JSON.stringify({
            createdGroupId: groupId,
            proposedByUserId: row.proposed_by_user_id,
            proposedName: row.proposed_name
          })
        ]
      );

      await client.query('COMMIT');

      return {
        proposalId,
        status: 'APPROVED',
        createdGroupId: groupId,
        coordinatorUserId: row.proposed_by_user_id
      };
    } catch (error) {
      await client.query('ROLLBACK');
      if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
        throw new AppError('GROUP_NAME_EXISTS', 'A group with this name already exists.', 409);
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async denyProposal(actorUserId: string, proposalId: string) {
    await this.ensureAdmin(actorUserId);

    const result = await pool.query(
      `UPDATE group_proposals
       SET status = 'DENIED', reviewed_by_user_id = $2, reviewed_at = now()
       WHERE id = $1 AND status = 'PENDING'
       RETURNING id`,
      [proposalId, actorUserId]
    );

    if (!result.rowCount) {
      throw new AppError('GROUP_PROPOSAL_NOT_FOUND', 'Pending group proposal not found.', 404);
    }

    await this.writeAudit(actorUserId, 'ADMIN', 'GROUP_PROPOSAL_DENIED', 'group_proposal', proposalId, {});

    return {
      proposalId,
      status: 'DENIED'
    };
  }

  private async ensureAdmin(userId: string) {
    const result = await pool.query('SELECT is_admin FROM users WHERE id = $1', [userId]);
    if (!result.rowCount) {
      throw new AppError('USER_NOT_FOUND', 'User was not found.', 404);
    }

    if (!(result.rows[0].is_admin as boolean)) {
      throw new AppError('FORBIDDEN', 'Admin permissions are required.', 403);
    }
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

export const groupProposalsService = new GroupProposalsService();
