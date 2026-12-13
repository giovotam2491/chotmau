import { apiFetch, showToast } from './common.ts';

export type AdminTab = 'overview' | 'upgrades' | 'workspaces' | 'ops' | 'settings';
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
  legal_entity_name?: string;
  legal_tax_id?: string;
  legal_address?: string;
  legal_email?: string;
  legal_representative?: string;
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
  created_at: string;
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
  workspace_slug?: string;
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

export interface PayosOrder {
  order_code: number;
  workspace_id: string;
  term: Term | string;
  days: number;
  amount: number;
  status: string;
  created_at: string;
  paid_at: string;
  workspace_name: string;
  workspace_slug: string;
  owner_email: string;
  workspace_phone: string;
}

export interface RevenueMonth {
  month: string;
  label: string;
  gross: number;
  refunded: number;
  net: number;
  txCount: number;
}

export interface SystemHealth {
  dbBytes: number;
  fileCount: number;
  uploadsBytes: number;
  orphanCount: number;
  orphanBytes: number;
  disk: { freePct: number | null; freeBytes: number; totalBytes?: number } | null;
  trustProxyEnabled: boolean;
  payosLiveEnabled?: boolean;
  turnstileEnabled?: boolean;
  telegramConfigured?: boolean;
  backups: { name: string; created_at: string; sizeBytes: number }[];
}

export interface Dashboard {
  stats: {
    totalWorkspaces: number;
    pendingUpgrades: number;
    pendingPayosOrders?: number;
    proWorkspaces: number;
    freeWorkspaces?: number;
    expiredProWorkspaces?: number;
    suspendedWorkspaces?: number;
    expiringPro: number;
    conversionRatePct?: number;
    estimatedMrr?: number;
    previousMonthRevenue?: number;
    monthlyRevenue: number;
    totalRevenue: number;
    totalProjects: number;
    approvedProjects?: number;
    pendingReviewProjects?: number;
    changesRequestedProjects?: number;
    storageBytes: number;
    orphanCount: number;
    orphanBytes: number;
    dbBytes?: number;
    fileCount?: number;
  };
  settings: Settings;
  workspaces: Workspace[];
  upgradeRequests: Upgrade[];
  billingTransactions: Transaction[];
  payosOrders?: PayosOrder[];
  revenueByMonth?: RevenueMonth[];
  systemHealth: SystemHealth;
}

export interface Sessions {
  sessions: { id: string; device: string; created: number | string; expires?: number | string }[];
  current: string;
  recoveryRemaining?: number;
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
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatCompactVnd(amount: number) {
  const n = Number(amount || 0);
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 1).replace('.', ',');
    return `${sign}${val}tr`;
  }
  if (abs >= 1_000) {
    return `${sign}${Math.round(abs / 1_000)}k`;
  }
  return `${sign}${abs}đ`;
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'Không thực hiện được thao tác.';
}

export function zaloUrl(phone?: string): string | null {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const normalized = digits.startsWith('84') && digits.length >= 11 ? `0${digits.slice(2)}` : digits;
  if (normalized.length < 9 || normalized.length > 12) return null;
  return `https://zalo.me/${normalized}`;
}

export async function copyToClipboard(text: string, label = 'nội dung') {
  const clean = String(text || '').trim();
  if (!clean) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(clean);
    } else {
      throw new Error('no-clipboard');
    }
    showToast(`Đã sao chép ${label}`, 'success');
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = clean;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(`Đã sao chép ${label}`, 'success');
    } catch {
      showToast('Không thể sao chép tự động', 'error');
    }
  }
}

export function describeDevice(ua: string): string {
  const raw = String(ua || '').trim();
  if (!raw) return 'Thiết bị không xác định';
  if (/playwright|headless|curl|node|undici/i.test(raw)) return 'Trình duyệt tự động / API';
  const os = /android/i.test(raw)
    ? 'Android'
    : /iphone|ipad|ios/i.test(raw)
      ? 'iOS'
      : /macintosh|mac os/i.test(raw)
        ? 'macOS'
        : /windows/i.test(raw)
          ? 'Windows'
          : /linux/i.test(raw)
            ? 'Linux'
            : 'Thiết bị';
  const browser = /edg\//i.test(raw)
    ? 'Edge'
    : /chrome|crios/i.test(raw)
      ? 'Chrome'
      : /firefox|fxios/i.test(raw)
        ? 'Firefox'
        : /safari/i.test(raw)
          ? 'Safari'
          : 'Trình duyệt';
  return `${browser} · ${os}`;
}
