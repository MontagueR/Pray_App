-- Pray! App group proposals schema
-- PostgreSQL 15+

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'group_proposal_status') THEN
    CREATE TYPE group_proposal_status AS ENUM ('PENDING', 'APPROVED', 'DENIED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS group_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposed_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  proposed_name varchar(140) NOT NULL,
  description text,
  status group_proposal_status NOT NULL DEFAULT 'PENDING',
  reviewed_by_user_id uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS group_proposals_status_created_idx
  ON group_proposals(status, created_at DESC);

CREATE INDEX IF NOT EXISTS group_proposals_proposed_by_idx
  ON group_proposals(proposed_by_user_id, created_at DESC);
