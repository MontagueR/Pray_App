-- Pray! App moderation schema
-- PostgreSQL 15+

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'prayer_report_status') THEN
    CREATE TYPE prayer_report_status AS ENUM ('OPEN', 'RESOLVED', 'DISMISSED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS prayer_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prayer_id uuid NOT NULL REFERENCES prayers(id) ON DELETE CASCADE,
  reported_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason text,
  status prayer_report_status NOT NULL DEFAULT 'OPEN',
  reviewed_by_user_id uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS prayer_reports_prayer_status_idx
  ON prayer_reports(prayer_id, status, created_at DESC);
