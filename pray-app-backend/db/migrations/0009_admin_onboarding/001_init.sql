CREATE TABLE IF NOT EXISTS admin_bootstrap_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_bootstrap_tokens_active_idx
  ON admin_bootstrap_tokens(expires_at DESC)
  WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS admin_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invited_phone_e164 varchar(20) NOT NULL,
  token_hash text NOT NULL UNIQUE,
  invited_by_admin_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accepted_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_invites_phone_active_idx
  ON admin_invites(invited_phone_e164, created_at DESC)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;
