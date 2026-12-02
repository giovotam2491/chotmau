-- Baseline schema for importing existing ChotMau workspaces.
CREATE TABLE workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      tagline TEXT NOT NULL DEFAULT 'Xưởng In Ấn & Thiết Kế Chuyên Nghiệp',
      owner_email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL DEFAULT '',
      plan TEXT NOT NULL DEFAULT 'free',
      plan_expires_at TEXT NOT NULL DEFAULT '',
      slug TEXT NOT NULL DEFAULT '',
      bank_bin TEXT NOT NULL DEFAULT '',
      bank_account TEXT NOT NULL DEFAULT '',
      bank_owner TEXT NOT NULL DEFAULT '',
      telegram_chat_id TEXT NOT NULL DEFAULT '',
      is_suspended BIGINT NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

CREATE TABLE workspace_members (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'staff',
      is_active BIGINT NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

CREATE TABLE sessions (
      token TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      member_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

CREATE TABLE upgrade_requests (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      plan TEXT NOT NULL DEFAULT 'pro',
      term TEXT NOT NULL DEFAULT '1m',
      amount BIGINT NOT NULL DEFAULT 0,
      transfer_code TEXT NOT NULL DEFAULT '',
      contact_phone TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

CREATE TABLE billing_transactions (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      term TEXT NOT NULL DEFAULT '1m',
      amount BIGINT NOT NULL DEFAULT 0,
      days BIGINT NOT NULL DEFAULT 0,
      transfer_code TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT 'Admin',
      created_at TEXT NOT NULL, bank_reference TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

CREATE TABLE app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      share_token TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      client_name TEXT NOT NULL,
      client_phone TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'In ấn',
      status TEXT NOT NULL DEFAULT 'pending_review',
      approved_version_id TEXT,
      deposit_amount BIGINT NOT NULL DEFAULT 0,
      deposit_status TEXT NOT NULL DEFAULT 'none',
      deposit_reported_at TEXT NOT NULL DEFAULT '',
      spec_size TEXT NOT NULL DEFAULT '',
      spec_material TEXT NOT NULL DEFAULT '',
      spec_quantity TEXT NOT NULL DEFAULT '',
      spec_finishing TEXT NOT NULL DEFAULT '',
      install_address TEXT NOT NULL DEFAULT '',
      total_amount BIGINT NOT NULL DEFAULT 0,
      hide_price BIGINT NOT NULL DEFAULT 0,
      internal_note TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL DEFAULT '',
      watermark_enabled BIGINT NOT NULL DEFAULT 1,
      pin_hash TEXT NOT NULL DEFAULT '',
      completed_at TEXT NOT NULL DEFAULT '',
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

CREATE TABLE versions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      version_number BIGINT NOT NULL,
      image_path TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      is_locked BIGINT NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

CREATE TABLE version_pages (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL,
      page_number BIGINT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      image_path TEXT NOT NULL,
      FOREIGN KEY (version_id) REFERENCES versions(id) ON DELETE CASCADE
    );

CREATE TABLE annotations (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL,
      page_id TEXT NOT NULL DEFAULT '',
      pin_number BIGINT NOT NULL,
      x_percent DOUBLE PRECISION NOT NULL,
      y_percent DOUBLE PRECISION NOT NULL,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL DEFAULT 'client',
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      FOREIGN KEY (version_id) REFERENCES versions(id) ON DELETE CASCADE
    );

CREATE TABLE annotation_replies (
      id TEXT PRIMARY KEY,
      annotation_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL DEFAULT 'studio',
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (annotation_id) REFERENCES annotations(id) ON DELETE CASCADE
    );

CREATE TABLE approvals (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      approver_name TEXT NOT NULL,
      approver_phone TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      signature_data TEXT NOT NULL DEFAULT '',
      total_amount BIGINT NOT NULL DEFAULT 0,
      deposit_amount BIGINT NOT NULL DEFAULT 0,
      verification_code TEXT NOT NULL,
      approved_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (version_id) REFERENCES versions(id) ON DELETE CASCADE
    );

CREATE TABLE audit_logs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      action TEXT NOT NULL,
      actor TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

CREATE TABLE admin_accounts (
      id BIGINT PRIMARY KEY CHECK(id = 1), username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, secret BYTEA NOT NULL, last_step BIGINT NOT NULL
    );

CREATE TABLE admin_sessions (
      id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, account_id BIGINT NOT NULL REFERENCES admin_accounts(id),
      device TEXT NOT NULL, created BIGINT NOT NULL, expires BIGINT NOT NULL
    );

CREATE TABLE admin_recovery (
      code_hash TEXT PRIMARY KEY, account_id BIGINT NOT NULL REFERENCES admin_accounts(id)
    );

CREATE UNIQUE INDEX idx_billing_bank_reference ON billing_transactions(bank_reference) WHERE bank_reference <> '';

CREATE UNIQUE INDEX idx_workspaces_email ON workspaces(owner_email) WHERE owner_email <> '';
