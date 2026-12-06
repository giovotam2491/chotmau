import { apiFetch } from './common.ts';

export type Term = '1m' | '6m' | '1y';
export const daysByTerm: Record<Term, number> = { '1m': 30, '6m': 180, '1y': 365 };
export interface Settings {
  billing_bank_bin: string;
  billing_bank_account: string;
  billing_bank_owner: string;
  support_phone: string;
  price_1m: number;
  price_6m: number;
  price_1y: number;
  telegram_bot_token: string;
  telegram_chat_id: string;
}
export interface Workspace {
  id: string;
  name: string;
  slug: string;
  phone: string;
  owner_email: string;
  is_demo: boolean;
  is_suspended: boolean;
  plan: string;
  raw_plan: string;
  plan_expires_at: string;
  plan_expired: boolean;
  expiring_soon: boolean;
  days_remaining: number | null;
  active_projects: number;
  total_projects: number;
  active_members: number;
  storage_bytes: number;
  bank_configured: boolean;
}
export interface Upgrade {
  id: string;
  workspace_id: string;
  workspace_name: string;
  workspace_slug: string;
  term: Term;
  amount: number;
  transfer_code: string;
  contact_phone: string;
  workspace_phone: string;
  owner_email: string;
  created_at: string;
  updated_at: string;
  note: string;
  status: string;
}
export interface Transaction {
  id: string;
  workspace_name: string;
  owner_email: string;
  term: string;
  days: number;
  bank_reference: string;
  transfer_code: string;
  actor: string;
  created_at: string;
  note: string;
  amount: number;
}
export interface SystemHealth {
  dbBytes: number;
  fileCount: number;
  uploadsBytes: number;
  orphanCount: number;
  orphanBytes: number;
  disk: { freePct: number | null; freeBytes: number } | null;
  trustProxyEnabled: boolean;
  backups: { name: string; created_at: string; sizeBytes: number }[];
}
export interface Dashboard {
  stats: {
    totalWorkspaces: number;
    pendingUpgrades: number;
    proWorkspaces: number;
    expiringPro: number;
    monthlyRevenue: number;
    totalRevenue: number;
    totalProjects: number;
    storageBytes: number;
    orphanCount: number;
    orphanBytes: number;
  };
  settings: Settings;
  workspaces: Workspace[];
  upgradeRequests: Upgrade[];
  billingTransactions: Transaction[];
  systemHealth: SystemHealth;
}
export interface Sessions {
  sessions: { id: string; device: string; created: string }[];
  current: string;
}
export interface Action {
  title: string;
  description: string;
  payment?: boolean;
  referenceLabel?: string;
  submitLabel?: string;
  run: (reference: string) => Promise<void>;
}

export function request<T = unknown>(url: string, method = 'GET', body?: unknown): Promise<T> {
  return apiFetch(url, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'Không thực hiện được thao tác.';
}
