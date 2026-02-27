-- Pray! App notification retry tracking
-- PostgreSQL 15+

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS retry_count int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_error text;

CREATE INDEX IF NOT EXISTS notifications_pending_retry_idx
  ON notifications(status, retry_count, scheduled_at);
