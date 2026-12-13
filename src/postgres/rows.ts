export interface WorkspacesRow {
  id: string;
  name: string;
  phone: string;
  tagline: string;
  owner_email: string;
  password_hash: string;
  plan: string;
  plan_expires_at: string;
  slug: string;
  bank_bin: string;
  bank_account: string;
  bank_owner: string;
  telegram_chat_id: string;
  is_suspended: number;
  created_at: string;
}

export interface WorkspaceMembersRow {
  id: string;
  workspace_id: string;
  name: string;
  email: string;
  password_hash: string;
  role: string;
  is_active: number;
  created_at: string;
}

export interface SessionsRow {
  token: string;
  workspace_id: string;
  member_id: string;
  created_at: string;
  expires_at: string;
}

export interface UpgradeRequestsRow {
  id: string;
  workspace_id: string;
  plan: string;
  term: string;
  amount: number;
  transfer_code: string;
  contact_phone: string;
  note: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface BillingTransactionsRow {
  id: string;
  workspace_id: string;
  term: string;
  amount: number;
  days: number;
  transfer_code: string;
  note: string;
  actor: string;
  created_at: string;
  bank_reference: string;
}

export interface AppSettingsRow {
  key: string;
  value: string;
  updated_at: string;
}

export interface ProjectsRow {
  id: string;
  workspace_id: string;
  share_token: string;
  title: string;
  client_name: string;
  client_phone: string;
  category: string;
  status: string;
  approved_version_id: string | null;
  deposit_amount: number;
  deposit_status: string;
  deposit_reported_at: string;
  spec_size: string;
  spec_material: string;
  spec_quantity: string;
  spec_finishing: string;
  install_address: string;
  total_amount: number;
  hide_price: number;
  internal_note: string;
  due_date: string;
  watermark_enabled: number;
  pin_hash: string;
  completed_at: string;
  payment_status: string;
  created_at: string;
  updated_at: string;
}

export interface VersionsRow {
  id: string;
  project_id: string;
  version_number: number;
  image_path: string;
  note: string;
  is_locked: number;
  created_at: string;
}

export interface VersionPagesRow {
  id: string;
  version_id: string;
  page_number: number;
  label: string;
  image_path: string;
}

export interface AnnotationsRow {
  id: string;
  version_id: string;
  page_id: string;
  pin_number: number;
  x_percent: number;
  y_percent: number;
  author_name: string;
  author_role: string;
  content: string;
  status: string;
  created_at: string;
}

export interface AnnotationRepliesRow {
  id: string;
  annotation_id: string;
  author_name: string;
  author_role: string;
  content: string;
  created_at: string;
}

export interface ApprovalsRow {
  id: string;
  project_id: string;
  version_id: string;
  approver_name: string;
  approver_phone: string;
  note: string;
  signature_data: string;
  total_amount: number;
  deposit_amount: number;
  verification_code: string;
  approved_at: string;
}

export interface AuditLogsRow {
  id: string;
  project_id: string;
  action: string;
  actor: string;
  detail: string;
  created_at: string;
}

export interface AdminAccountsRow {
  id: number;
  username: string;
  password_hash: string;
  secret: Buffer;
  last_step: number;
}

export interface AdminSessionsRow {
  id: string;
  token_hash: string;
  account_id: number;
  device: string;
  created: number;
  expires: number;
}

export interface AdminRecoveryRow {
  code_hash: string;
  account_id: number;
}

export interface AuthOtpCodesRow {
  id: string;
  workspace_id: string;
  member_id: string;
  target_email: string;
  purpose: string;
  code_hash: string;
  attempts: number;
  created_at: string;
  expires_at: string;
  consumed_at: string | null;
}

export interface MemberTotpRow {
  member_id: string;
  workspace_id: string;
  secret: Buffer;
  last_step: number;
  failed_attempts: number;
  locked_until: string | null;
  enabled_at: string;
}

export interface MemberRecoveryCodesRow {
  code_hash: string;
  member_id: string;
  workspace_id: string;
  created_at: string;
}
