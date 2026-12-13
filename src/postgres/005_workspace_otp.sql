CREATE TABLE IF NOT EXISTS auth_otp_codes (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL DEFAULT '',
  target_email TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('password_reset', 'email_verify')),
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 10),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_auth_otp_workspace ON auth_otp_codes(workspace_id, member_id, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_otp_expires ON auth_otp_codes(expires_at) WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS member_totp (
  member_id TEXT PRIMARY KEY REFERENCES workspace_members(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  secret BYTEA NOT NULL,
  last_step BIGINT NOT NULL DEFAULT -1,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until TIMESTAMPTZ,
  enabled_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'member_totp' AND column_name = 'failed_attempts'
  ) THEN
    ALTER TABLE member_totp ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'member_totp' AND column_name = 'locked_until'
  ) THEN
    ALTER TABLE member_totp ADD COLUMN locked_until TIMESTAMPTZ;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_member_totp_workspace ON member_totp(workspace_id);

CREATE TABLE IF NOT EXISTS member_recovery_codes (
  code_hash TEXT NOT NULL,
  member_id TEXT NOT NULL REFERENCES workspace_members(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, code_hash)
);
CREATE INDEX IF NOT EXISTS idx_member_recovery_workspace ON member_recovery_codes(workspace_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON auth_otp_codes, member_totp, member_recovery_codes TO cm_app;
    REVOKE TRUNCATE, TRIGGER, REFERENCES ON auth_otp_codes, member_totp, member_recovery_codes FROM cm_app;
  END IF;
END $$;
