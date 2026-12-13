import { HttpError } from './http-error.js';
import type { Database } from './postgres/database.js';
import type * as Rows from './postgres/rows.js';
import fs from 'node:fs';
import path from 'node:path';
import {
  FREE_PLAN_LIMIT, FREE_STORAGE_LIMIT_BYTES, forbiddenError, nowIso, uid,
} from './store-helpers.js';
import { isDeliverableEmail } from './otp.js';

export type Workspace = NonNullable<ReturnType<StoreBase['_sanitizeWorkspace']>>;

export class StoreBase {
  readonly db: Database;
  readonly uploadsDir: string;
  readonly freeStorageLimitBytes: number;
  private _txDepth = 0;

  constructor(db: Database, uploadsDir = '', freeStorageLimitBytes = FREE_STORAGE_LIMIT_BYTES) {
    this.db = db;
    this.uploadsDir = uploadsDir;
    this.freeStorageLimitBytes = freeStorageLimitBytes;
    this._backfillUploadSizes();
  }

  _backfillUploadSizes() {
    if (!this.uploadsDir || !fs.existsSync(this.uploadsDir)) return;
    const rows = this.db
      .prepare<{ image_path: string }>("SELECT image_path FROM workspace_uploads WHERE size_bytes = 0 AND image_path NOT LIKE '/uploads/demo-%'")
      .all();
    if (!rows.length) return;
    const stmt = this.db.prepare('UPDATE workspace_uploads SET size_bytes = ? WHERE image_path = ?');
    for (const row of rows) {
      const fname = path.posix.basename(row.image_path || '');
      if (!fname || fname.startsWith('demo-')) continue;
      try {
        const st = fs.statSync(path.join(this.uploadsDir, fname));
        if (st.isFile() && st.size > 0) stmt.run(st.size, row.image_path);
      } catch {}
    }
  }

  _tx<T>(fn: () => T): T {
    if (this._txDepth > 0) {
      const sp = `sp_${this._txDepth}`;
      let entered = false;
      try {
        this.db.exec(`SAVEPOINT ${sp};`);
        entered = true;
        this._txDepth += 1;
        const result = fn();
        this.db.exec(`RELEASE SAVEPOINT ${sp};`);
        return result;
      } catch (err) {
        if (entered) {
          try { this.db.exec(`ROLLBACK TO SAVEPOINT ${sp};`); } catch {}
        }
        throw err;
      } finally {
        if (entered) this._txDepth -= 1;
      }
    }
    try {
      this._txDepth = 1;
      this.db.beginWrite();
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
      }
      throw err;
    } finally {
      this._txDepth = 0;
    }
  }

  _effectivePlan(ws: Pick<Rows.WorkspacesRow, 'id' | 'plan' | 'plan_expires_at'> | undefined) {
    if (!ws) return { plan: 'free', isPro: false, expired: false, daysRemaining: null };
    if (ws.id === 'ws_default') return { plan: 'pro', isPro: true, expired: false, daysRemaining: null };
    if ((ws.plan || 'free') !== 'pro') return { plan: 'free', isPro: false, expired: false, daysRemaining: null };
    if (!ws.plan_expires_at) return { plan: 'pro', isPro: true, expired: false, daysRemaining: null };
    const expMs = Date.parse(ws.plan_expires_at);
    if (!Number.isFinite(expMs)) return { plan: 'free', isPro: false, expired: true, daysRemaining: 0 };
    const diff = expMs - Date.now();
    if (diff <= 0) return { plan: 'free', isPro: false, expired: true, daysRemaining: 0 };
    return {
      plan: 'pro',
      isPro: true,
      expired: false,
      daysRemaining: Math.max(1, Math.ceil(diff / (24 * 3600 * 1000))),
    };
  }

  _sanitizeWorkspace(ws: Rows.WorkspacesRow | undefined, member: Pick<Rows.WorkspaceMembersRow, 'id' | 'role' | 'name' | 'email'> | null = null) {
    if (!ws) return null;
    const countRow = this.db
      .prepare<{ count: number }>("SELECT COUNT(*) AS count FROM projects WHERE workspace_id = ? AND status <> 'cancelled'")
      .get(ws.id);
    const pendingUpgrade = this.db
      .prepare<Rows.UpgradeRequestsRow>("SELECT * FROM upgrade_requests WHERE workspace_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1")
      .get(ws.id) || null;
    const isDemo = ws.id === 'ws_default';
    const eff = this._effectivePlan(ws);
    const storageBytes = this._getWorkspaceStorageBytes(ws.id);
    const totpEnabled = member?.id
      ? Boolean(this.db.prepare('SELECT 1 FROM member_totp WHERE member_id = ?').get(member.id))
      : false;
    const recRow = member?.id
      ? this.db.prepare<{ count: number }>('SELECT COUNT(*) AS count FROM member_recovery_codes WHERE member_id = ?').get(member.id)
      : undefined;
    const memberEmail = member ? member.email : ws.owner_email;

    return {
      id: ws.id,
      name: ws.name,
      phone: ws.phone,
      tagline: ws.tagline,
      owner_email: ws.owner_email,
      plan: eff.plan,
      plan_expires_at: ws.plan_expires_at || '',
      plan_expired: eff.expired,
      days_remaining: eff.daysRemaining,
      slug: ws.slug || ws.id,
      bank_bin: ws.bank_bin || '',
      bank_account: ws.bank_account || '',
      bank_owner: ws.bank_owner || '',
      telegram_chat_id: ws.telegram_chat_id || '',
      is_suspended: Boolean(ws.is_suspended),
      is_demo: isDemo,
      created_at: ws.created_at,
      project_count: countRow?.count || 0,
      storage_bytes: storageBytes,
      storage_limit_bytes: eff.isPro || isDemo ? null : this.freeStorageLimitBytes,
      plan_limit: eff.isPro || isDemo ? null : FREE_PLAN_LIMIT,
      pending_upgrade: pendingUpgrade,
      current_member: member
        ? {
            id: member.id,
            name: member.name,
            email: member.email,
            role: member.role,
            totp_enabled: totpEnabled,
            recovery_remaining: Number(recRow?.count || 0),
            has_deliverable_email: isDeliverableEmail(memberEmail),
          }
        : {
            id: '',
            name: ws.name,
            email: ws.owner_email,
            role: 'owner',
            totp_enabled: false,
            recovery_remaining: 0,
            has_deliverable_email: isDeliverableEmail(memberEmail),
          },
    };
  }

  _getWorkspaceStorageBytes(workspaceId: string) {
    const row = this.db
      .prepare<{ total: number }>("SELECT COALESCE(SUM(size_bytes), 0) AS total FROM workspace_uploads WHERE workspace_id = ? AND image_path NOT LIKE '/uploads/demo-%'")
      .get(workspaceId);
    return Number(row?.total || 0);
  }

  _storageQuotaError() {
    const err: Error & { code?: string; statusCode?: number } = new Error(
      'Gói Dùng Thử đã đạt trần dung lượng lưu trữ ảnh. Vui lòng nâng cấp Gói Pro để tải thêm.'
    );
    err.code = 'PLAN_LIMIT_REACHED';
    err.statusCode = 402;
    return err;
  }

  _assertStorageQuota(ws: Pick<Rows.WorkspacesRow, 'id' | 'plan' | 'plan_expires_at'>) {
    const eff = this._effectivePlan(ws);
    if (ws.id === 'ws_default' || eff.isPro) return;
    if (this._getWorkspaceStorageBytes(ws.id) >= this.freeStorageLimitBytes) {
      throw this._storageQuotaError();
    }
  }

  prepareUploadQuota(workspaceId: string, contentLengthHeader?: string | string[]) {
    const FILE_MAX = 25 * 1024 * 1024;
    const declared = Number(Array.isArray(contentLengthHeader) ? contentLengthHeader[0] : contentLengthHeader || 0);
    if (Number.isFinite(declared) && declared > FILE_MAX) {
      throw new HttpError(400, 'File tải lên vượt quá giới hạn 25MB');
    }
    const ws = this.db
      .prepare<Pick<Rows.WorkspacesRow, 'id' | 'plan' | 'plan_expires_at'>>('SELECT id, plan, plan_expires_at FROM workspaces WHERE id = ?')
      .get(workspaceId);
    if (!ws) throw new HttpError(404, 'Không tìm thấy xưởng');
    const eff = this._effectivePlan(ws);
    if (ws.id === 'ws_default' || eff.isPro) {
      return { maxBytes: FILE_MAX, quotaError: undefined };
    }
    const remaining = this.freeStorageLimitBytes - this._getWorkspaceStorageBytes(ws.id);
    if (remaining <= 0 || (Number.isFinite(declared) && declared > 0 && declared > remaining)) {
      throw this._storageQuotaError();
    }
    if (remaining < FILE_MAX) {
      return { maxBytes: remaining, quotaError: () => this._storageQuotaError() };
    }
    return { maxBytes: FILE_MAX, quotaError: undefined };
  }

  recordUpload(workspaceId: string, imagePath: string, sizeBytes: number) {
    this.db
      .prepare(`
        INSERT INTO workspace_uploads (image_path, workspace_id, size_bytes)
        VALUES (?, ?, ?)
        ON CONFLICT (image_path) DO UPDATE SET size_bytes = excluded.size_bytes
      `)
      .run(imagePath, workspaceId, Math.max(0, Math.round(sizeBytes)));
  }

  _assertOwnedUploads(workspaceId: string, pages: { imagePath: string }[]) {
    for (const { imagePath } of pages) {
      const fname = path.posix.basename(imagePath);
      if (fname.startsWith('demo-')) {
        if (workspaceId !== 'ws_default') {
          throw forbiddenError('Không có quyền sử dụng tệp mẫu của xưởng khác');
        }
        continue;
      }
      if (this.uploadsDir && !fs.existsSync(path.join(this.uploadsDir, fname))) {
        throw new HttpError(404, 'Không tìm thấy tệp ảnh mẫu đã tải lên');
      }
      const owner = this.db
        .prepare<{ workspace_id: string }>('SELECT workspace_id FROM workspace_uploads WHERE image_path = ?')
        .get(imagePath);
      if (!owner || owner.workspace_id !== workspaceId) {
        throw forbiddenError('Không có quyền sử dụng tệp mẫu của xưởng khác');
      }
      const crossRef = this.db
        .prepare<{ id: string }>(`
          SELECT p.id FROM versions v
          JOIN projects p ON p.id = v.project_id
          WHERE v.image_path = ? AND p.workspace_id <> ?
          UNION
          SELECT p.id FROM version_pages vp
          JOIN versions v ON v.id = vp.version_id
          JOIN projects p ON p.id = v.project_id
          WHERE vp.image_path = ? AND p.workspace_id <> ?
          LIMIT 1
        `)
        .get(imagePath, workspaceId, imagePath, workspaceId);
      if (crossRef) {
        throw forbiddenError('Không có quyền sử dụng tệp mẫu của xưởng khác');
      }
    }
  }

  _unlinkUnreferencedFiles(imagePaths: string[]) {
    if (!this.uploadsDir) return;
    for (const p of new Set(imagePaths)) {
      const fname = path.posix.basename(p || '');
      if (!fname || fname.startsWith('demo-')) continue;
      const ref = this.db
        .prepare(`
          SELECT 1 FROM workspace_uploads WHERE image_path = ?
          UNION SELECT 1 FROM versions WHERE image_path = ?
          UNION SELECT 1 FROM version_pages WHERE image_path = ?
          LIMIT 1
        `)
        .get(p, p, p);
      if (!ref) {
        fs.rmSync(path.join(this.uploadsDir, fname), { force: true });
      }
    }
  }

  _assertQuotaAvailable(ws: Pick<Rows.WorkspacesRow, 'id' | 'plan' | 'plan_expires_at'>) {
    const eff = this._effectivePlan(ws);
    if (ws.id === 'ws_default' || eff.isPro) return;
    const countRow = this.db
      .prepare<{ count: number }>("SELECT COUNT(*) AS count FROM projects WHERE workspace_id = ? AND status <> 'cancelled'")
      .get(ws.id);
    if ((countRow?.count || 0) >= FREE_PLAN_LIMIT) {
      const msg = eff.expired
        ? 'Gói Xưởng Pro đã hết hạn. Vui lòng gia hạn để tiếp tục tạo thêm đơn (các đơn cũ vẫn được bảo toàn).'
        : `Gói Dùng Thử chỉ hỗ trợ tối đa ${FREE_PLAN_LIMIT} đơn duyệt. Vui lòng nâng cấp Gói Pro để tạo thêm.`;
      const err: Error & { code?: string; statusCode?: number } = new Error(msg);
      err.code = 'PLAN_LIMIT_REACHED';
      err.statusCode = 402;
      throw err;
    }
    this._assertStorageQuota(ws);
  }

  _addLog(projectId: string, action: string, actor: string, detail: string) {
    this.db
      .prepare('INSERT INTO audit_logs (id, project_id, action, actor, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uid('log_'), projectId, action, actor, detail, nowIso());
  }
}
