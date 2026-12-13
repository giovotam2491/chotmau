import { HttpError } from './http-error.js';
import type * as Rows from './postgres/rows.js';
import path from 'node:path';
import crypto from 'node:crypto';
import { hashPassword } from './auth.js';

export const FREE_PLAN_LIMIT = 5;
export const FREE_STORAGE_LIMIT_BYTES = 100 * 1024 * 1024;
export const MAX_PAGES_PER_VERSION = 20;
export const MAX_ACTIVE_MEMBERS = 20;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function validateSignaturePng(signatureData: unknown) {
  if (typeof signatureData !== 'string' || !signatureData.startsWith('data:image/png;base64,')) {
    throw new HttpError(400, 'Vui lòng ký tay xác nhận vào khung chữ ký trước khi chốt duyệt in');
  }
  const b64 = signatureData.slice('data:image/png;base64,'.length);
  if (!b64 || b64.length > 350_000) {
    throw new HttpError(400, 'Dữ liệu chữ ký không hợp lệ hoặc quá lớn');
  }
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 60 || buf.length >= 250_000) {
    throw new HttpError(400, 'Chữ ký xác nhận không hợp lệ hoặc bị trống');
  }
  if (!buf.subarray(0, 8).equals(PNG_MAGIC) || buf.subarray(12, 16).toString('ascii') !== 'IHDR') {
    throw new HttpError(400, 'Ảnh chữ ký không đúng định dạng PNG hợp lệ');
  }
}

export function pinCookiePayload(project: Pick<Rows.ProjectsRow, 'id' | 'pin_hash'>) {
  if (!project?.pin_hash) return project?.id || '';
  const digest = crypto.createHash('sha256').update(project.pin_hash).digest('hex').slice(0, 16);
  return `${project.id}:${digest}`;
}

export function isPinUnlocked(project: Pick<Rows.ProjectsRow, 'id' | 'pin_hash'>, unlockedValue: string | null) {
  if (!project?.pin_hash) return true;
  return Boolean(unlockedValue && unlockedValue === pinCookiePayload(project));
}

export function nowIso() {
  return new Date().toISOString();
}

export function uid(prefix = '') {
  return `${prefix}${crypto.randomBytes(6).toString('hex')}`;
}

export function generateShareToken() {
  return crypto.randomBytes(6).toString('hex');
}

export function generateVerificationCode() {
  return `CM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export function slugify(text: unknown) {
  return String(text || 'xuong')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24) || 'xuong';
}

export function normalizePhone(phone: unknown) {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('84') && digits.length >= 11) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

function assertValidImagePath(imagePath: unknown) {
  const clean = String(imagePath || '').trim();
  if (!/^\/uploads\/[a-zA-Z0-9._-]+$/.test(clean)) {
    throw new HttpError(400, 'Đường dẫn ảnh mẫu không hợp lệ');
  }
  return clean;
}

export function normalizePages({ pages, imagePath }: { pages?: unknown; imagePath?: unknown }) {
  const list = Array.isArray(pages) && pages.length > 0
    ? pages
    : imagePath
      ? [{ imagePath, label: 'Trang 1' }]
      : [];

  if (list.length === 0) {
    throw new HttpError(400, 'Vui lòng tải lên ít nhất 1 ảnh hoặc trang PDF mẫu');
  }
  if (list.length > MAX_PAGES_PER_VERSION) {
    throw new HttpError(400, `Mỗi phiên bản chỉ hỗ trợ tối đa ${MAX_PAGES_PER_VERSION} trang / mặt in`);
  }

  return list.map((p, idx) => ({
    imagePath: assertValidImagePath(p.imagePath),
    label: String(p.label || `Trang ${idx + 1}`).trim().slice(0, 60) || `Trang ${idx + 1}`,
    pageNumber: idx + 1,
  }));
}

export function validatePinOrEmpty(pin: unknown) {
  const clean = String(pin || '').trim();
  if (!clean) return '';
  if (!/^\d{4}$/.test(clean)) {
    throw new HttpError(400, 'Mã PIN bảo vệ link phải gồm đúng 4 chữ số');
  }
  return hashPassword(clean);
}

export function mediaUrlFor(mode: string, key: string, imagePath: string | null) {
  const filename = path.posix.basename(imagePath || '');
  if (!filename) return '';
  return mode === 'studio'
    ? `/api/media/studio/${encodeURIComponent(key)}/${encodeURIComponent(filename)}`
    : `/api/media/share/${encodeURIComponent(key)}/${encodeURIComponent(filename)}`;
}

export function forbiddenError(msg = 'Chỉ chủ xưởng mới có quyền thực hiện thao tác này') {
  const err: Error & { code?: string; statusCode?: number } = new Error(msg);
  err.statusCode = 403;
  err.code = 'FORBIDDEN';
  return err;
}

export function canViewFinanceRole(role: string | undefined) {
  return role === 'owner' || role === 'accountant';
}

export function isClosedProjectStatus(status: string) {
  return status === 'approved' || status === 'completed' || status === 'cancelled';
}
