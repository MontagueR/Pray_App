-- Pray! App Phase 1 core schema
-- PostgreSQL 15+

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'account_status') THEN
    CREATE TYPE account_status AS ENUM ('ACTIVE', 'SUSPENDED', 'DELETED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'default_pray_identity') THEN
    CREATE TYPE default_pray_identity AS ENUM ('NAMED', 'ANONYMOUS');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notice_frequency') THEN
    CREATE TYPE notice_frequency AS ENUM ('IMMEDIATE', 'DAILY_DIGEST', 'NEVER');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'otp_purpose') THEN
    CREATE TYPE otp_purpose AS ENUM ('SIGNUP_VERIFY', 'LOGIN_2FA', 'PASSWORD_RESET');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'otp_status') THEN
    CREATE TYPE otp_status AS ENUM ('SENT', 'VERIFIED', 'FAILED', 'EXPIRED', 'RATE_LIMITED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'audit_actor_role') THEN
    CREATE TYPE audit_actor_role AS ENUM ('USER', 'COORDINATOR', 'ADMIN');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name varchar(120) NOT NULL,
  phone_e164 varchar(20) NOT NULL UNIQUE,
  password_hash text NOT NULL,
  is_phone_verified boolean NOT NULL DEFAULT false,
  is_admin boolean NOT NULL DEFAULT false,
  account_status account_status NOT NULL DEFAULT 'ACTIVE',
  default_pray_identity default_pray_identity NOT NULL DEFAULT 'NAMED',
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  request_notice_frequency notice_frequency NOT NULL DEFAULT 'IMMEDIATE',
  request_notice_time_local time,
  request_notice_channels text[] NOT NULL DEFAULT ARRAY['PUSH'],
  activity_notice_frequency notice_frequency NOT NULL DEFAULT 'IMMEDIATE',
  activity_notice_time_local time,
  activity_notice_channels text[] NOT NULL DEFAULT ARRAY['PUSH'],
  timezone varchar(64) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT request_digest_time_required CHECK (
    request_notice_frequency <> 'DAILY_DIGEST' OR request_notice_time_local IS NOT NULL
  ),
  CONSTRAINT activity_digest_time_required CHECK (
    activity_notice_frequency <> 'DAILY_DIGEST' OR activity_notice_time_local IS NOT NULL
  )
);

CREATE TABLE IF NOT EXISTS trusted_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_fingerprint text NOT NULL,
  device_name varchar(120),
  refresh_token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS trusted_devices_user_fingerprint_uq
  ON trusted_devices(user_id, device_fingerprint);

CREATE TABLE IF NOT EXISTS otp_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 varchar(20) NOT NULL,
  purpose otp_purpose NOT NULL,
  challenge_id uuid,
  provider_ref varchar(120),
  code_hash text,
  status otp_status NOT NULL DEFAULT 'SENT',
  attempt_count int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS otp_events_phone_purpose_idx
  ON otp_events(phone_e164, purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS auth_login_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone_e164 varchar(20) NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS auth_login_challenges_phone_idx
  ON auth_login_challenges(phone_e164, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users(id),
  actor_role audit_actor_role NOT NULL,
  action varchar(120) NOT NULL,
  target_type varchar(60) NOT NULL,
  target_id uuid,
  group_id uuid,
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx
  ON admin_audit_log(created_at DESC);

CREATE INDEX IF NOT EXISTS admin_audit_log_action_idx
  ON admin_audit_log(action);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;
