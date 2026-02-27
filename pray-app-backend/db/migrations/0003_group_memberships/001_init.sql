-- Pray! App group membership schema
-- PostgreSQL 15+

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'group_member_role') THEN
    CREATE TYPE group_member_role AS ENUM ('MEMBER', 'COORDINATOR', 'ADMIN');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'group_member_status') THEN
    CREATE TYPE group_member_status AS ENUM ('PENDING', 'APPROVED', 'DENIED', 'REMOVED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS group_memberships (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  role group_member_role NOT NULL DEFAULT 'MEMBER',
  status group_member_status NOT NULL DEFAULT 'PENDING',
  approved_by_user_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, group_id)
);

CREATE INDEX IF NOT EXISTS group_memberships_group_status_role_idx
  ON group_memberships(group_id, status, role);

CREATE INDEX IF NOT EXISTS group_memberships_user_status_idx
  ON group_memberships(user_id, status);
