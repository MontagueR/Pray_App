-- Pray! App Phase 1 prayer core schema
-- PostgreSQL 15+

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'prayer_visibility') THEN
    CREATE TYPE prayer_visibility AS ENUM ('PRIVATE', 'SHARED_GROUP', 'SHARED_ALL');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'prayer_status') THEN
    CREATE TYPE prayer_status AS ENUM ('ACTIVE', 'ANSWERED', 'REMOVED', 'ARCHIVED_BY_ADMIN');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'prayer_event_type') THEN
    CREATE TYPE prayer_event_type AS ENUM ('PRAYED', 'HIDDEN_FOR_USER', 'STATUS_CHANGED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'pray_identity') THEN
    CREATE TYPE pray_identity AS ENUM ('NAMED', 'ANONYMOUS');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'group_visibility') THEN
    CREATE TYPE group_visibility AS ENUM ('DIRECTORY_LISTED', 'HIDDEN');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'group_status') THEN
    CREATE TYPE group_status AS ENUM ('ACTIVE', 'INACTIVE');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(140) NOT NULL UNIQUE,
  description text,
  visibility group_visibility NOT NULL DEFAULT 'DIRECTORY_LISTED',
  status group_status NOT NULL DEFAULT 'ACTIVE',
  created_by_user_id uuid REFERENCES users(id),
  approved_by_user_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS prayers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title varchar(160) NOT NULL,
  note text,
  visibility prayer_visibility NOT NULL,
  share_anonymous boolean NOT NULL DEFAULT false,
  status prayer_status NOT NULL DEFAULT 'ACTIVE',
  status_changed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS prayers_owner_created_idx
  ON prayers(owner_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS prayers_status_visibility_created_idx
  ON prayers(status, visibility, created_at DESC);

CREATE TABLE IF NOT EXISTS prayer_group_targets (
  prayer_id uuid NOT NULL REFERENCES prayers(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  PRIMARY KEY (prayer_id, group_id)
);

CREATE TABLE IF NOT EXISTS hidden_prayers (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prayer_id uuid NOT NULL REFERENCES prayers(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, prayer_id)
);

CREATE TABLE IF NOT EXISTS prayer_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prayer_id uuid NOT NULL REFERENCES prayers(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type prayer_event_type NOT NULL,
  pray_identity pray_identity,
  metadata_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS prayer_events_prayer_created_idx
  ON prayer_events(prayer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS prayer_events_actor_created_idx
  ON prayer_events(actor_user_id, created_at DESC);
