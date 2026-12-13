export interface ProjectDetail {
  id: string;
  title: string;
  client_name: string;
  client_phone: string;
  category: string;
  due_date: string;
  spec_size: string;
  spec_quantity: string;
  spec_material: string;
  spec_finishing: string;
  install_address: string;
  internal_note: string;
  total_amount: number;
  deposit_amount: number;
  has_pin: boolean;
  hide_price: boolean;
  watermark_enabled: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  phone: string;
  tagline: string;
  bank_bin: string;
  bank_account: string;
  bank_owner: string;
  telegram_chat_id: string;
  is_demo: boolean;
  pending_upgrade?: { created_at: string };
}

export interface Member {
  id: string;
  role: string;
  name: string;
  email: string;
  is_active: boolean;
  totp_enabled?: boolean;
  recovery_remaining?: number;
  has_deliverable_email?: boolean;
}

export interface StudioWorkspace extends Workspace {
  current_member?: Member;
  plan: string;
  plan_expired: boolean;
  project_count: number;
  plan_limit: number;
  days_remaining: number | null;
  slug: string;
}

export interface BillingConfig {
  price_1m?: number;
  price_6m?: number;
  price_1y?: number;
  billing_bank_bin?: string;
  billing_bank_account?: string;
  billing_bank_owner?: string;
  support_phone?: string;
  payosEnabled?: boolean;
}

export interface PayosOrder {
  order_code: number;
  term: string;
  amount: number;
  currency: string;
  status: string;
  created_at: string;
  paid_at: string | null;
}
