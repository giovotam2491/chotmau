declare module '*/js/common.js?v=15' {
  export const VIETQR_BANKS: { bin: string; name: string }[];
  export function apiFetch(url: string, options?: RequestInit): Promise<any>;
  export function formatVnd(amount: number): string;
  export function formatDateTime(value: string): string;
  export function bankNameByBin(bin: string): string;
  export function buildVietQrUrl(params: {
    bankBin: string;
    accountNo: string;
    accountName: string;
    amount: number;
    info: string;
  }): string;
  export function showToast(text: string, type?: string): void;
}
