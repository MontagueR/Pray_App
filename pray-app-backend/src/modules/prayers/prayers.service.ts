import { pool } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { presignPrayerAttachmentUpload, verifyPrayerAttachmentObject } from '../../lib/storage.js';
import { notificationsService } from '../notifications/notifications.service.js';

type CreatePrayerInput = {
  title: string;
  note?: string;
  visibility: 'PRIVATE' | 'SHARED_GROUP' | 'SHARED_ALL';
  shareAnonymous: boolean;
  groupIds?: string[];
};

type AttachmentInput = {
  storageKey: string;
  originalFilename: string;
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  sizeBytes: number;
};

type PresignInput = {
  filename: string;
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  sizeBytes: number;
};

type AccessiblePrayer = {
  id: string;
  owner_user_id: string;
  visibility: 'PRIVATE' | 'SHARED_GROUP' | 'SHARED_ALL';
  status: 'ACTIVE' | 'ANSWERED' | 'REMOVED' | 'ARCHIVED_BY_ADMIN';
};

class PrayersService {
  async createPrayer(userId: string, input: CreatePrayerInput) {
    if (input.visibility === 'SHARED_GROUP' && input.groupIds?.length) {
      const groupCheck = await pool.query(
        'SELECT id FROM groups WHERE id = ANY($1::uuid[]) AND status = \'ACTIVE\'',
        [input.groupIds]
      );
      if (groupCheck.rowCount !== input.groupIds.length) {
        throw new AppError('GROUP_NOT_FOUND', 'One or more target groups are missing or inactive.', 400);
      }

      const adminCheck = await pool.query('SELECT is_admin FROM users WHERE id = $1', [userId]);
      const isAdmin = Boolean(adminCheck.rows[0]?.is_admin);

      if (!isAdmin) {
        const membershipCheck = await pool.query(
          `SELECT count(*)::int AS count
           FROM group_memberships
           WHERE user_id = $1
             AND status = 'APPROVED'
             AND group_id = ANY($2::uuid[])`,
          [userId, input.groupIds]
        );

        if ((membershipCheck.rows[0].count as number) !== input.groupIds.length) {
          throw new AppError(
            'GROUP_MEMBERSHIP_REQUIRED',
            'You must be an approved member of each target group to share there.',
            403
          );
        }
      }
    }

    const created = await pool.query(
      `INSERT INTO prayers (owner_user_id, title, note, visibility, share_anonymous)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, owner_user_id, title, note, visibility, share_anonymous, status, created_at`,
      [userId, input.title, input.note ?? null, input.visibility, input.shareAnonymous]
    );

    const prayer = created.rows[0];

    if (input.visibility === 'SHARED_GROUP' && input.groupIds?.length) {
      await pool.query(
        `INSERT INTO prayer_group_targets (prayer_id, group_id)
         SELECT $1, unnest($2::uuid[])`,
        [prayer.id, input.groupIds]
      );
    }

    await this.writeAudit(userId, 'USER', 'PRAYER_CREATED', 'prayer', prayer.id as string, {
      visibility: input.visibility,
      groupCount: input.groupIds?.length ?? 0
    });

    return {
      id: prayer.id,
      ownerUserId: prayer.owner_user_id,
      title: prayer.title,
      note: prayer.note,
      visibility: prayer.visibility,
      shareAnonymous: prayer.share_anonymous,
      status: prayer.status,
      createdAt: prayer.created_at,
      prayerCount: input.visibility === 'PRIVATE' ? null : 0
    };
  }

  async getFeed(userId: string, limit: number, offset: number) {
    const myPrayersResult = await pool.query(
      `SELECT p.id, p.owner_user_id, p.title, p.visibility, p.status, p.created_at,
              CASE
                WHEN p.visibility = 'PRIVATE' THEN NULL
                ELSE (
                  SELECT count(*)::int FROM prayer_events e
                  WHERE e.prayer_id = p.id AND e.event_type = 'PRAYED'
                )
              END AS prayer_count
       FROM prayers p
       WHERE p.owner_user_id = $1
         AND p.status = 'ACTIVE'
         AND NOT EXISTS (
           SELECT 1 FROM hidden_prayers h
           WHERE h.user_id = $1 AND h.prayer_id = p.id
         )
       ORDER BY p.created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );

    const sharedPrayersResult = await pool.query(
      `SELECT p.id, p.owner_user_id, owner.full_name AS owner_name, p.title, p.visibility, p.status, p.created_at,
              CASE
                WHEN p.visibility = 'PRIVATE' THEN NULL
                ELSE (
                  SELECT count(*)::int FROM prayer_events e
                  WHERE e.prayer_id = p.id AND e.event_type = 'PRAYED'
                )
              END AS prayer_count
       FROM prayers p
       JOIN users owner ON owner.id = p.owner_user_id
       WHERE p.owner_user_id <> $1
         AND p.status = 'ACTIVE'
         AND (
           p.visibility = 'SHARED_ALL'
           OR (
             p.visibility = 'SHARED_GROUP'
             AND EXISTS (
               SELECT 1
               FROM prayer_group_targets pgt
               JOIN group_memberships gm ON gm.group_id = pgt.group_id
               WHERE pgt.prayer_id = p.id
                 AND gm.user_id = $1
                 AND gm.status = 'APPROVED'
             )
           )
         )
         AND NOT EXISTS (
           SELECT 1 FROM hidden_prayers h
           WHERE h.user_id = $1 AND h.prayer_id = p.id
         )
       ORDER BY p.created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );

    return {
      myPrayers: myPrayersResult.rows.map((row: any) => ({
        id: row.id,
        ownerUserId: row.owner_user_id,
        title: row.title,
        visibility: row.visibility,
        status: row.status,
        createdAt: row.created_at,
        prayerCount: row.prayer_count
      })),
      sharedPrayers: sharedPrayersResult.rows.map((row: any) => ({
        id: row.id,
        ownerUserId: row.owner_user_id,
        ownerName: row.owner_name,
        title: row.title,
        visibility: row.visibility,
        status: row.status,
        createdAt: row.created_at,
        prayerCount: row.prayer_count
      }))
    };
  }

  async prayForPrayer(userId: string, prayerId: string, identity: 'NAMED' | 'ANONYMOUS') {
    const prayer = await this.getAccessiblePrayerOrThrow(userId, prayerId);

    if (prayer.status !== 'ACTIVE') {
      throw new AppError('PRAYER_NOT_ACTIVE', 'Prayer is not active.', 409);
    }

    if (prayer.visibility === 'PRIVATE') {
      throw new AppError('PRAYER_PRIVATE_COUNT_DISABLED', 'Private prayers do not accept prayer count actions.', 400);
    }

    await pool.query(
      `INSERT INTO prayer_events (prayer_id, actor_user_id, event_type, pray_identity)
       VALUES ($1, $2, 'PRAYED', $3)`,
      [prayerId, userId, identity]
    );

    const countResult = await pool.query(
      `SELECT count(*)::int AS count
       FROM prayer_events
       WHERE prayer_id = $1 AND event_type = 'PRAYED'`,
      [prayerId]
    );

    await this.writeAudit(userId, 'USER', 'PRAYER_PRAYED', 'prayer', prayerId, {
      outwardIdentity: identity,
      prayerOwnerUserId: prayer.owner_user_id
    });

    await notificationsService.enqueuePrayerActivity({
      prayerId,
      ownerUserId: prayer.owner_user_id,
      actorUserId: userId,
      outwardIdentity: identity
    });

    return {
      prayerId,
      prayerCount: countResult.rows[0].count as number
    };
  }

  async hidePrayer(userId: string, prayerId: string) {
    await this.getAccessiblePrayerOrThrow(userId, prayerId);

    await pool.query(
      `INSERT INTO hidden_prayers (user_id, prayer_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, prayer_id) DO NOTHING`,
      [userId, prayerId]
    );

    await pool.query(
      `INSERT INTO prayer_events (prayer_id, actor_user_id, event_type, metadata_json)
       VALUES ($1, $2, 'HIDDEN_FOR_USER', '{}'::jsonb)`,
      [prayerId, userId]
    );

    return { hidden: true };
  }

  async updatePrayerStatus(userId: string, prayerId: string, status: 'ANSWERED' | 'REMOVED') {
    const result = await pool.query(
      `UPDATE prayers
       SET status = $3, status_changed_at = now(), updated_at = now()
       WHERE id = $1 AND owner_user_id = $2 AND status = 'ACTIVE'
       RETURNING id, status, status_changed_at`,
      [prayerId, userId, status]
    );

    if (!result.rowCount) {
      throw new AppError('PRAYER_NOT_ACCESSIBLE', 'Prayer not found, not owned by user, or not active.', 404);
    }

    await pool.query(
      `INSERT INTO prayer_events (prayer_id, actor_user_id, event_type, metadata_json)
       VALUES ($1, $2, 'STATUS_CHANGED', $3::jsonb)`,
      [prayerId, userId, JSON.stringify({ status })]
    );

    await this.writeAudit(userId, 'USER', 'PRAYER_STATUS_CHANGED', 'prayer', prayerId, { status });

    return {
      prayerId,
      status: result.rows[0].status,
      statusChangedAt: result.rows[0].status_changed_at
    };
  }

  async presignAttachment(userId: string, prayerId: string, input: PresignInput) {
    await this.ensurePrayerManageAccess(userId, prayerId);
    await this.ensureAttachmentSlotsAvailable(prayerId);
    return presignPrayerAttachmentUpload({
      prayerId,
      filename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes
    });
  }

  async commitAttachment(userId: string, prayerId: string, input: AttachmentInput) {
    await this.ensurePrayerManageAccess(userId, prayerId);
    await this.ensureAttachmentSlotsAvailable(prayerId);
    this.ensureAttachmentStorageKeyOwnership(prayerId, input.storageKey);
    await verifyPrayerAttachmentObject({
      storageKey: input.storageKey,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes
    });

    const created = await pool.query(
      `INSERT INTO prayer_attachments (prayer_id, storage_key, original_filename, mime_type, size_bytes, uploaded_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, prayer_id, storage_key, original_filename, mime_type, size_bytes, uploaded_by_user_id, created_at`,
      [prayerId, input.storageKey, input.originalFilename, input.mimeType, input.sizeBytes, userId]
    );

    const row = created.rows[0];

    await this.writeAudit(userId, 'USER', 'PRAYER_ATTACHMENT_COMMITTED', 'prayer', prayerId, {
      attachmentId: row.id,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes
    });

    return {
      id: row.id,
      prayerId: row.prayer_id,
      storageKey: row.storage_key,
      originalFilename: row.original_filename,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes,
      uploadedByUserId: row.uploaded_by_user_id,
      createdAt: row.created_at
    };
  }

  async deleteAttachment(userId: string, prayerId: string, attachmentId: string) {
    await this.ensurePrayerManageAccess(userId, prayerId);

    const deleted = await pool.query(
      `DELETE FROM prayer_attachments
       WHERE id = $1 AND prayer_id = $2
       RETURNING id`,
      [attachmentId, prayerId]
    );

    if (!deleted.rowCount) {
      throw new AppError('ATTACHMENT_NOT_FOUND', 'Attachment not found for this prayer.', 404);
    }

    await this.writeAudit(userId, 'USER', 'PRAYER_ATTACHMENT_DELETED', 'prayer', prayerId, {
      attachmentId
    });

    return { deleted: true };
  }

  private async getAccessiblePrayerOrThrow(userId: string, prayerId: string): Promise<AccessiblePrayer> {
    const prayerResult = await pool.query(
      `SELECT id, owner_user_id, visibility, status
       FROM prayers
       WHERE id = $1`,
      [prayerId]
    );

    if (!prayerResult.rowCount) {
      throw new AppError('PRAYER_NOT_FOUND', 'Prayer was not found.', 404);
    }

    const prayer = prayerResult.rows[0] as AccessiblePrayer;

    if (prayer.owner_user_id === userId) {
      return prayer;
    }

    if (prayer.visibility === 'SHARED_ALL') {
      return prayer;
    }

    if (prayer.visibility === 'SHARED_GROUP') {
      const membership = await pool.query(
        `SELECT 1
         FROM prayer_group_targets pgt
         JOIN group_memberships gm ON gm.group_id = pgt.group_id
         WHERE pgt.prayer_id = $1
           AND gm.user_id = $2
           AND gm.status = 'APPROVED'
         LIMIT 1`,
        [prayerId, userId]
      );

      if (membership.rowCount) {
        return prayer;
      }
    }

    throw new AppError('PRAYER_NOT_ACCESSIBLE', 'Prayer is not visible to this user.', 403);
  }

  private async ensurePrayerManageAccess(userId: string, prayerId: string) {
    const prayer = await pool.query(
      `SELECT owner_user_id
       FROM prayers
       WHERE id = $1`,
      [prayerId]
    );

    if (!prayer.rowCount) {
      throw new AppError('PRAYER_NOT_FOUND', 'Prayer was not found.', 404);
    }

    if (prayer.rows[0].owner_user_id === userId) {
      return;
    }

    const admin = await pool.query('SELECT is_admin FROM users WHERE id = $1', [userId]);
    if (!admin.rowCount || !(admin.rows[0].is_admin as boolean)) {
      throw new AppError('FORBIDDEN', 'Only prayer owner or admin can manage attachments.', 403);
    }
  }

  private async ensureAttachmentSlotsAvailable(prayerId: string) {
    const count = await pool.query(
      `SELECT count(*)::int AS count
       FROM prayer_attachments
       WHERE prayer_id = $1`,
      [prayerId]
    );

    if ((count.rows[0].count as number) >= 3) {
      throw new AppError('ATTACHMENT_LIMIT_REACHED', 'Maximum of 3 attachments per prayer.', 409);
    }
  }

  private ensureAttachmentStorageKeyOwnership(prayerId: string, storageKey: string) {
    const expectedPrefix = `prayers/${prayerId}/`;
    if (!storageKey.startsWith(expectedPrefix)) {
      throw new AppError(
        'ATTACHMENT_INVALID_STORAGE_KEY',
        'Attachment storage key is not valid for this prayer.',
        400
      );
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

export const prayersService = new PrayersService();
