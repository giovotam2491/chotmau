import type { Database } from './postgres/database.js';
import type * as Rows from './postgres/rows.js';
import fs from 'node:fs';
import path from 'node:path';
import {
  FREE_PLAN_LIMIT, FREE_STORAGE_LIMIT_BYTES, nowIso, uid,
} from './store-helpers.js';

export type Workspace = NonNullable<ReturnType<StoreBase['_sanitizeWorkspace']>>;

export class StoreBase {
  readonly db: Database;
  readonly uploadsDir: string;

  constructor(db: Database, uploadsDir = '') {
    this.db = db;
    this.uploadsDir = uploadsDir;
  }

  _tx<T>(fn: () => T) {
    this.db.beginWrite();
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }
  }

  _effectivePlan(ws: Pick<Rows.WorkspacesRow, 'id' | 'plan' | 'plan_expires_at'> | undefined) {
    if (!ws) return { plan: 'free', isPro: false, expired: false, daysRemaining: null };
    if (ws.id === 'ws_default') return { plan: 'pro', isPro: true, expired: false, daysRemaining: null };
    if ((ws.plan || 'free') !== 'pro') return { plan: 'free', isPro: false, expired: false, daysRemaining: null };
    if (!ws.plan_expires_at) return { plan: 'pro', isPro: true, expired: false, daysRemaining: null };
    const expMs = Date.parse(ws.plan_expires_at);
    if (!Number.isFinite(expMs)) return { plan: 'pro', isPro: true, expired: false, daysRemaining: null };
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
      storage_limit_bytes: eff.isPro || isDemo ? null : FREE_STORAGE_LIMIT_BYTES,
      plan_limit: eff.isPro || isDemo ? null : FREE_PLAN_LIMIT,
      pending_upgrade: pendingUpgrade,
      current_member: member
        ? {
            id: member.id,
            name: member.name,
            email: member.email,
            role: member.role,
          }
        : {
            id: '',
            name: ws.name,
            email: ws.owner_email,
            role: 'owner',
          },
    };
  }

  _getWorkspaceStorageBytes(workspaceId: string) {
    if (!this.uploadsDir || !fs.existsSync(this.uploadsDir)) return 0;
    const files = this.db.prepare<{ image_path: string }>(`
      SELECT DISTINCT image_path FROM (
        SELECT v.image_path FROM versions v
        JOIN projects p ON p.id = v.project_id
        WHERE p.workspace_id = ?
        UNION
        SELECT vp.image_path FROM version_pages vp
        JOIN versions v ON v.id = vp.version_id
        JOIN projects p ON p.id = v.project_id
        WHERE p.workspace_id = ?
      )
    `).all(workspaceId, workspaceId);

    let total = 0;
    for (const row of files) {
      const fname = path.posix.basename(row.image_path || '');
      if (!fname || fname.startsWith('demo-')) continue;
      try {
        const st = fs.statSync(path.join(this.uploadsDir, fname));
        if (st.isFile()) total += st.size;
      } catch {}
    }
    return total;
  }

  _assertStorageQuota(ws: Pick<Rows.WorkspacesRow, 'id' | 'plan' | 'plan_expires_at'>) {
    const eff = this._effectivePlan(ws);
    if (ws.id === 'ws_default' || eff.isPro) return;
    if (this._getWorkspaceStorageBytes(ws.id) >= FREE_STORAGE_LIMIT_BYTES) {
      const err: Error & { code?: string; statusCode?: number } = new Error('Gói Dùng Thử đã đạt trần 100 MB dung lượng lưu trữ ảnh. Vui lòng nâng cấp Gói Pro để tải thêm.');
      err.code = 'PLAN_LIMIT_REACHED';
      err.statusCode = 402;
      throw err;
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
