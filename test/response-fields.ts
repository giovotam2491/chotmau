interface Version {
  id: string;
  image_path: string;
  is_locked: boolean;
  pages: {id: string; image_path: string}[];
  annotations: {replies: unknown[]}[];
}
interface Project {
  id: string;
  share_token: string;
  workspace_id: string;
  versions: Version[];
  approval: {verification_code: string; signature_data: string; total_amount: number; deposit_amount: number};
  total_amount: number;
  deposit_amount: number;
  deposit_status: string;
  payment_status: string;
  status: string;
  has_pin: boolean;
  hide_price: boolean;
  lockedByPin: boolean;
  internal_note?: string;
  spec_quantity: string;
  spec_size: string;
  spec_finishing: string;
  install_address: string;
}
interface Workspace {
  id: string;
  name: string;
  owner_email: string;
  plan: string;
  plan_expires_at?: string;
  days_remaining: number;
  bank_bin: string;
  pending_upgrade: unknown;
  is_suspended: boolean;
  storage_bytes?: number;
  storage_limit_bytes?: number | null;
  current_member: {
    role: string;
    email?: string;
    totp_enabled?: boolean;
    recovery_remaining?: number;
    has_deliverable_email?: boolean;
  };
}
export interface ResponseFields {
  secret: string;
  token: string;
  setupToken: string;
  otpauthUrl: string;
  recovery: string[];
  recoveryCodes: string[];
  requiresOtp: boolean;
  emailOtpEnabled: boolean;
  sessions: {id: string}[];
  current: string;
  ok: boolean;
  code: string;
  error: string;
  imagePath: string;
  orderCode: number;
  checkoutUrl: string;
  status: string;
  orders: { order_code: number; term: string; amount: number; status: string }[];
  sitekey: string;
  project: Project;
  projects: Project[];
  workspace: Workspace;
  workspaces: Workspace[];
  member: {id: string; role: string};
  annotation: {id: string; page_id: string; pin_number: number; x_percent: number; y_percent: number};
  billing: {
    support_phone: string;
    price_1m: number;
    billing_bank_account: string;
    payosEnabled?: boolean;
    legal_entity_name?: string;
    legal_tax_id?: string;
    legal_address?: string;
    legal_email?: string;
    legal_representative?: string;
  };
  billingTransactions: unknown[];
  payosOrders: {order_code: number; status: string}[];
  revenueByMonth: {month: string; label: string; gross: number; refunded: number; net: number; txCount: number}[];
  backup: {sizeBytes: number};
  stats: {totalRevenue: number; conversionRatePct: number; estimatedMrr: number};
  systemHealth: {disk: {freeBytes: number}};
  upgradeRequests: {status: string}[];
  settings: { telegram_bot_token: string; billing_bank_account: string; legal_entity_name: string };
  term: string;
  transferCode: string;
}
