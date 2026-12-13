CREATE INDEX IF NOT EXISTS idx_workspace_members_workspace_id ON workspace_members(workspace_id);
CREATE INDEX IF NOT EXISTS idx_workspace_members_ws_active ON workspace_members(workspace_id) WHERE is_active = 1;

CREATE INDEX IF NOT EXISTS idx_sessions_workspace_id ON sessions(workspace_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_sessions_member_id ON sessions(member_id) WHERE member_id <> '';

CREATE INDEX IF NOT EXISTS idx_upgrade_requests_workspace_id ON upgrade_requests(workspace_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_billing_transactions_workspace_id ON billing_transactions(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_billing_transactions_created_at ON billing_transactions(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_projects_workspace_id ON projects(workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_projects_ws_not_cancelled ON projects(workspace_id) WHERE status <> 'cancelled';

CREATE INDEX IF NOT EXISTS idx_versions_project_id ON versions(project_id, version_number DESC);
CREATE INDEX IF NOT EXISTS idx_versions_image_path ON versions(image_path);

CREATE INDEX IF NOT EXISTS idx_version_pages_version_id ON version_pages(version_id, page_number ASC);
CREATE INDEX IF NOT EXISTS idx_version_pages_image_path ON version_pages(image_path);

CREATE INDEX IF NOT EXISTS idx_annotations_version_id ON annotations(version_id, pin_number ASC);
CREATE INDEX IF NOT EXISTS idx_annotation_replies_annotation_id ON annotation_replies(annotation_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_approvals_project_id ON approvals(project_id, approved_at DESC);
CREATE INDEX IF NOT EXISTS idx_approvals_version_id ON approvals(version_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_project_id ON audit_logs(project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_account_id ON admin_sessions(account_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions(expires);
CREATE INDEX IF NOT EXISTS idx_admin_recovery_account_id ON admin_recovery(account_id);

CREATE INDEX IF NOT EXISTS idx_payos_orders_status_created ON payos_orders(status, created_at DESC);

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT * FROM (VALUES
      ('chk_workspaces_plan', 'workspaces', 'plan IN (''free'', ''pro'')'),
      ('chk_workspaces_is_suspended', 'workspaces', 'is_suspended IN (0, 1)'),
      ('chk_workspace_members_role', 'workspace_members', 'role IN (''owner'', ''staff'', ''accountant'')'),
      ('chk_workspace_members_is_active', 'workspace_members', 'is_active IN (0, 1)'),
      ('chk_upgrade_requests_plan', 'upgrade_requests', 'plan IN (''free'', ''pro'')'),
      ('chk_upgrade_requests_term', 'upgrade_requests', 'term IN (''1m'', ''6m'', ''1y'')'),
      ('chk_upgrade_requests_status', 'upgrade_requests', 'status IN (''pending'', ''approved'', ''rejected'')'),
      ('chk_upgrade_requests_amount', 'upgrade_requests', 'amount >= 0'),
      ('chk_billing_transactions_term', 'billing_transactions', 'term IN (''1m'', ''6m'', ''1y'', ''set_free'', ''refund'')'),
      ('chk_projects_status', 'projects', 'status IN (''pending_review'', ''changes_requested'', ''approved'', ''completed'', ''cancelled'')'),
      ('chk_projects_deposit_status', 'projects', 'deposit_status IN (''none'', ''pending'', ''reported_paid'', ''confirmed'')'),
      ('chk_projects_payment_status', 'projects', 'payment_status IN (''unpaid'', ''settled'')'),
      ('chk_projects_amounts', 'projects', 'deposit_amount >= 0 AND total_amount >= 0'),
      ('chk_projects_flags', 'projects', 'hide_price IN (0, 1) AND watermark_enabled IN (0, 1)'),
      ('chk_versions_valid', 'versions', 'version_number >= 1 AND is_locked IN (0, 1)'),
      ('chk_version_pages_page_number', 'version_pages', 'page_number >= 1'),
      ('chk_annotations_valid', 'annotations', 'pin_number >= 1 AND x_percent >= 0 AND x_percent <= 100 AND y_percent >= 0 AND y_percent <= 100'),
      ('chk_annotations_role_status', 'annotations', 'author_role IN (''client'', ''studio'') AND status IN (''open'', ''resolved'')'),
      ('chk_annotation_replies_author_role', 'annotation_replies', 'author_role IN (''studio'', ''client'')')
    ) AS t(conname, tbl, expr)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = format('public.%I', c.tbl)::regclass
        AND conname = c.conname
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s) NOT VALID', c.tbl, c.conname, c.expr);
      EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', c.tbl, c.conname);
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cm_app') THEN
    REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM cm_app;
  END IF;
END $$;
