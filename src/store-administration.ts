import { HttpError } from './http-error.js';
import type * as Rows from './postgres/rows.js';
import fs from 'node:fs';
import path from 'node:path';
import { listBackups } from './backup.js';
import { isEmailOtpConfigured } from './otp.js';
import { StoreBase } from './store-base.js';
import {
  nowIso, uid,
} from './store-helpers.js';

interface SubscriptionUpdate {
  action?: unknown;
  days?: unknown;
  term?: string;
  amount?: unknown;
  note?: string;
  requestId?: string;
  bankReference?: string;
  actor?: string;
}

export class AdministrationStore extends StoreBase {
  _getSettingMap() {
    const rows = this.db.prepare<{ key: string; value: string }>('SELECT key, value FROM app_settings').all();
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  getPublicBillingConfig() {
    const map = this._getSettingMap();
    return {
      billing_bank_bin: map.billing_bank_bin ?? process.env.BILLING_BANK_BIN ?? '',
      billing_bank_account: map.billing_bank_account ?? process.env.BILLING_BANK_ACCOUNT ?? '',
      billing_bank_owner: map.billing_bank_owner ?? process.env.BILLING_BANK_OWNER ?? '',
      support_phone: map.support_phone || process.env.SUPPORT_PHONE || '0909 123 456',
      price_1m: Math.max(0, Math.round(Number(map.price_1m || process.env.PRO_PRICE_1M || 99000))),
      price_6m: Math.max(0, Math.round(Number(map.price_6m || process.env.PRO_PRICE_6M || 499000))),
      price_1y: Math.max(0, Math.round(Number(map.price_1y || process.env.PRO_PRICE_1Y || 890000))),
      legal_entity_name: map.legal_entity_name ?? process.env.LEGAL_ENTITY_NAME ?? '',
      legal_tax_id: map.legal_tax_id ?? process.env.LEGAL_TAX_ID ?? '',
      legal_address: map.legal_address ?? process.env.LEGAL_ADDRESS ?? '',
      legal_email: map.legal_email ?? process.env.LEGAL_EMAIL ?? '',
      legal_representative: map.legal_representative ?? process.env.LEGAL_REPRESENTATIVE ?? '',
    };
  }

  getAdminSettings() {
    const map = this._getSettingMap();
    return {
      ...this.getPublicBillingConfig(),
      telegram_bot_token: map.telegram_bot_token ?? process.env.TELEGRAM_BOT_TOKEN ?? '',
      telegram_chat_id: map.telegram_chat_id ?? process.env.TELEGRAM_CHAT_ID ?? '',
    };
  }

  updateAdminSettings(data: Record<string, unknown>) {
    const ts = nowIso();
    const has = (key: string) => Object.prototype.hasOwnProperty.call(data, key) && data[key] !== undefined;
    const optStr = (key: string) => {
      const raw = data[key];
      if (raw !== null && typeof raw !== 'string' && typeof raw !== 'number') {
        throw new HttpError(400, `Giá trị cấu hình ${key} không hợp lệ`);
      }
      const val = String(raw ?? '').trim();
      if (val.length > 250) {
        throw new HttpError(400, `Trường ${key} không được vượt quá 250 ký tự`);
      }
      return val;
    };
    const optPrice = (key: string, fallback: number) => {
      const raw = data[key];
      return String(Math.max(1000, Math.round(Number(raw) || fallback)));
    };

    const pairs: Array<[string, string]> = [];
    if (has('billing_bank_bin')) pairs.push(['billing_bank_bin', optStr('billing_bank_bin')]);
    if (has('billing_bank_account')) pairs.push(['billing_bank_account', optStr('billing_bank_account').replace(/\s+/g, '')]);
    if (has('billing_bank_owner')) pairs.push(['billing_bank_owner', optStr('billing_bank_owner').toUpperCase()]);
    if (has('support_phone')) pairs.push(['support_phone', optStr('support_phone')]);
    if (has('price_1m')) pairs.push(['price_1m', optPrice('price_1m', 99000)]);
    if (has('price_6m')) pairs.push(['price_6m', optPrice('price_6m', 499000)]);
    if (has('price_1y')) pairs.push(['price_1y', optPrice('price_1y', 890000)]);
    if (has('telegram_bot_token')) pairs.push(['telegram_bot_token', optStr('telegram_bot_token')]);
    if (has('telegram_chat_id')) pairs.push(['telegram_chat_id', optStr('telegram_chat_id')]);
    if (has('legal_entity_name')) pairs.push(['legal_entity_name', optStr('legal_entity_name')]);
    if (has('legal_tax_id')) pairs.push(['legal_tax_id', optStr('legal_tax_id')]);
    if (has('legal_address')) pairs.push(['legal_address', optStr('legal_address')]);
    if (has('legal_email')) {
      const legalEmail = optStr('legal_email');
      if (legalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(legalEmail)) {
        throw new HttpError(400, 'Email pháp lý không đúng định dạng');
      }
      pairs.push(['legal_email', legalEmail]);
    }
    if (has('legal_representative')) pairs.push(['legal_representative', optStr('legal_representative')]);

    if (pairs.length > 0) {
      this._tx(() => {
        const stmt = this.db.prepare(`
          INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        `);
        for (const [k, v] of pairs) {
          stmt.run(k, v, ts);
        }
      });
    }
    return this.getAdminSettings();
  }

  listAllBillingTransactions() {
    return this.db.prepare<Rows.BillingTransactionsRow & { workspace_name: string; workspace_slug: string; owner_email: string }>(`
      SELECT bt.*, w.name AS workspace_name, w.slug AS workspace_slug, w.owner_email
      FROM billing_transactions bt
      JOIN workspaces w ON w.id = bt.workspace_id
      ORDER BY bt.created_at DESC
    `).all();
  }

  async _sendTelegramMessage(chatId: string, text: unknown) {
    const cfg = this.getAdminSettings();
    const token = String(cfg.telegram_bot_token || '').trim();
    const target = String(chatId || '').trim();
    if (!token || !target) {
      return { sent: false, reason: 'Chưa cấu hình Telegram Bot Token hoặc Chat ID' };
    }
    try {
      const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: target, text }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        return { sent: false, reason: `Telegram HTTP ${res.status}: ${body.slice(0, 120)}` };
      }
      return { sent: true };
    } catch (err) {
      return { sent: false, reason: err instanceof Error ? err.message : 'Lỗi kết nối Telegram' };
    }
  }

  async sendTelegramNotification(text: unknown) {
    const cfg = this.getAdminSettings();
    return this._sendTelegramMessage(cfg.telegram_chat_id, text);
  }

  async notifyWorkspaceTelegramByToken(shareToken: string, text: unknown) {
    const row = this.db.prepare<{ telegram_chat_id: string }>(`
      SELECT w.telegram_chat_id
      FROM projects p
      JOIN workspaces w ON w.id = p.workspace_id
      WHERE p.share_token = ?
    `).get(shareToken);
    if (!row?.telegram_chat_id) return { sent: false, reason: 'Xưởng chưa cài Telegram Chat ID' };
    return this._sendTelegramMessage(row.telegram_chat_id, text);
  }

  _scanOrphanUploads(minAgeMs = 24 * 3600 * 1000) {
    if (!this.uploadsDir || !fs.existsSync(this.uploadsDir)) {
      return { orphanFiles: [], orphanBytes: 0, totalFiles: 0, totalBytes: 0 };
    }
    const referenced = new Set();
    for (const r of this.db.prepare<{ image_path: string }>('SELECT image_path FROM versions').all()) {
      const b = path.posix.basename(r.image_path || '');
      if (b) referenced.add(b);
    }
    for (const r of this.db.prepare<{ image_path: string }>('SELECT image_path FROM version_pages').all()) {
      const b = path.posix.basename(r.image_path || '');
      if (b) referenced.add(b);
    }

    const now = Date.now();
    const orphanFiles = [];
    let orphanBytes = 0;
    let totalFiles = 0;
    let totalBytes = 0;

    for (const fname of fs.readdirSync(this.uploadsDir)) {
      const full = path.join(this.uploadsDir, fname);
      try {
        const st = fs.statSync(full);
        if (!st.isFile()) continue;
        totalFiles += 1;
        totalBytes += st.size;
        if (!fname.startsWith('demo-') && !referenced.has(fname) && (now - st.mtimeMs) >= minAgeMs) {
          orphanFiles.push({ fname, full, size: st.size });
          orphanBytes += st.size;
        }
      } catch {}
    }
    return { orphanFiles, orphanBytes, totalFiles, totalBytes };
  }

  cleanupOrphanUploads(minAgeMs = 24 * 3600 * 1000) {
    const scan = this._scanOrphanUploads(minAgeMs);
    let removedCount = 0;
    let freedBytes = 0;
    for (const item of scan.orphanFiles) {
      try {
        fs.rmSync(item.full, { force: true });
        this.db.prepare('DELETE FROM workspace_uploads WHERE image_path = ?').run(`/uploads/${item.fname}`);
        removedCount += 1;
        freedBytes += item.size;
      } catch {}
    }
    return { removedCount, freedBytes };
  }

  getAdminDashboard() {
    const rawWorkspaces = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces ORDER BY created_at DESC').all();
    const workspaces = rawWorkspaces.map((ws) => {
      const prjRow = this.db
        .prepare<{ active_count: number; total_count: number }>("SELECT COUNT(*) AS active_count, (SELECT COUNT(*) FROM projects WHERE workspace_id = ?) AS total_count FROM projects WHERE workspace_id = ? AND status <> 'cancelled'")
        .get(ws.id, ws.id);
      const memRow = this.db
        .prepare<{ count: number }>('SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ? AND is_active = 1')
        .get(ws.id);
      const eff = this._effectivePlan(ws);
      const storageBytes = this._getWorkspaceStorageBytes(ws.id);
      return {
        id: ws.id,
        name: ws.name,
        slug: ws.slug || ws.id,
        phone: ws.phone,
        owner_email: ws.owner_email,
        is_demo: ws.id === 'ws_default',
        is_suspended: Boolean(ws.is_suspended),
        plan: eff.plan,
        raw_plan: ws.plan || 'free',
        plan_expires_at: ws.plan_expires_at || '',
        plan_expired: eff.expired,
        expiring_soon: Boolean(!ws.is_suspended && eff.isPro && eff.daysRemaining !== null && eff.daysRemaining <= 7),
        days_remaining: eff.daysRemaining,
        active_projects: prjRow?.active_count || 0,
        total_projects: prjRow?.total_count || 0,
        active_members: memRow?.count || 0,
        storage_bytes: storageBytes,
        bank_configured: Boolean(ws.bank_bin && ws.bank_account),
        created_at: ws.created_at,
      };
    });

    const upgradeRequests = this.db.prepare<Rows.UpgradeRequestsRow & { workspace_name: string; workspace_slug: string; owner_email: string; workspace_phone: string; workspace_plan: string; plan_expires_at: string }>(`
      SELECT u.*, w.name AS workspace_name, w.slug AS workspace_slug, w.owner_email, w.phone AS workspace_phone, w.plan AS workspace_plan, w.plan_expires_at
      FROM upgrade_requests u
      JOIN workspaces w ON w.id = u.workspace_id
      ORDER BY CASE WHEN u.status = 'pending' THEN 0 ELSE 1 END, COALESCE(NULLIF(u.updated_at, ''), u.created_at) DESC
      LIMIT 100
    `).all();

    const billingTransactions = this.db.prepare<Rows.BillingTransactionsRow & { workspace_name: string; workspace_slug: string; owner_email: string }>(`
      SELECT bt.*, w.name AS workspace_name, w.slug AS workspace_slug, w.owner_email
      FROM billing_transactions bt
      JOIN workspaces w ON w.id = bt.workspace_id
      ORDER BY bt.created_at DESC
      LIMIT 120
    `).all();

    const settings = this.getAdminSettings();
    const nowDate = new Date();
    const monthBuckets = Array.from({ length: 6 }, (_, index) => {
      const dt = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() - (5 - index), 1));
      const month = dt.toISOString().slice(0, 7);
      return { month, label: `T${dt.getUTCMonth() + 1}` };
    });
    const curMonthPrefix = monthBuckets[5].month;
    const totalRevenueRow = this.db.prepare<{ total: number }>('SELECT COALESCE(SUM(amount), 0) AS total FROM billing_transactions').get();
    const monthRevenueRow = this.db
      .prepare<{ total: number }>('SELECT COALESCE(SUM(amount), 0) AS total FROM billing_transactions WHERE substr(created_at, 1, 7) = ?')
      .get(curMonthPrefix);
    const monthlyRows = this.db
      .prepare<{ ym: string; gross: number; refunded: number; net: number; tx_count: number }>(`
        SELECT substr(created_at, 1, 7) AS ym,
               COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) AS gross,
               COALESCE(SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END), 0) AS refunded,
               COALESCE(SUM(amount), 0) AS net,
               COUNT(*) FILTER (WHERE amount > 0) AS tx_count
        FROM billing_transactions
        WHERE substr(created_at, 1, 7) >= ?
        GROUP BY substr(created_at, 1, 7)
      `)
      .all(monthBuckets[0].month);
    const monthlyMap = new Map(monthlyRows.map((row) => [row.ym, row]));
    const revenueByMonth = monthBuckets.map(({ month, label }) => {
      const row = monthlyMap.get(month);
      return {
        month,
        label,
        gross: Number(row?.gross || 0),
        refunded: Number(row?.refunded || 0),
        net: Number(row?.net || 0),
        txCount: Number(row?.tx_count || 0),
      };
    });
    const previousMonthRevenue = revenueByMonth[4]?.net || 0;

    const projectStatusRow = this.db
      .prepare<{ approved_count: number; pending_count: number; changes_count: number }>(`
        SELECT
          COUNT(*) FILTER (WHERE status IN ('approved', 'completed')) AS approved_count,
          COUNT(*) FILTER (WHERE status = 'pending_review') AS pending_count,
          COUNT(*) FILTER (WHERE status = 'changes_requested') AS changes_count
        FROM projects
        WHERE status <> 'cancelled'
      `)
      .get();

    const latestProTxRows = this.db
      .prepare<{ workspace_id: string; amount: number; days: number }>(`
        SELECT DISTINCT ON (workspace_id) workspace_id, amount, days
        FROM billing_transactions
        WHERE amount > 0
        ORDER BY workspace_id, created_at DESC
      `)
      .all();
    const latestProTxMap = new Map(latestProTxRows.map((row) => [row.workspace_id, row]));

    const payosOrders = this.db
      .prepare<{
        order_code: number;
        workspace_id: string;
        term: string;
        days: number;
        amount: number;
        status: string;
        created_at: string;
        paid_at: string;
        workspace_name: string;
        workspace_slug: string;
        owner_email: string;
        workspace_phone: string;
      }>(`
        SELECT po.order_code, po.workspace_id, po.term, po.days, po.amount, po.status,
               po.created_at::text AS created_at, COALESCE(po.paid_at::text, '') AS paid_at,
               w.name AS workspace_name, w.slug AS workspace_slug, w.owner_email, w.phone AS workspace_phone
        FROM payos_orders po
        JOIN workspaces w ON w.id = po.workspace_id
        ORDER BY po.created_at DESC, po.order_code DESC
        LIMIT 50
      `)
      .all();
    const pendingPayosRow = this.db
      .prepare<{ count: number }>("SELECT COUNT(*) AS count FROM payos_orders WHERE status = 'PENDING'")
      .get();

    const uploadScan = this._scanOrphanUploads(60_000);
    const dataDir = this.uploadsDir ? path.dirname(this.uploadsDir) : '';
    const dbBytes = this.db.prepare<{ bytes: number }>('SELECT pg_database_size(current_database()) AS bytes').get()?.bytes ?? 0;
    const backups = dataDir ? listBackups(dataDir) : [];
    const disk = this._getDiskStats(dataDir);

    const realWorkspaces = workspaces.filter((w) => !w.is_demo);
    const activeProList = realWorkspaces.filter((w) => w.plan === 'pro' && !w.is_suspended);
    const proWorkspaces = activeProList.length;
    const freeWorkspaces = realWorkspaces.filter((w) => w.plan === 'free' && !w.plan_expired && !w.is_suspended).length;
    const expiredProWorkspaces = realWorkspaces.filter((w) => w.plan_expired && !w.is_suspended).length;
    const conversionRatePct = realWorkspaces.length > 0 ? Math.round((proWorkspaces / realWorkspaces.length) * 1000) / 10 : 0;
    const estimatedMrr = activeProList.reduce((sum, ws) => {
      const tx = latestProTxMap.get(ws.id);
      if (tx && tx.amount > 0) {
        return sum + Math.round(Number(tx.amount) / Math.max(1, Number(tx.days || 30) / 30));
      }
      return sum + (settings.price_1m || 99000);
    }, 0);

    return {
      stats: {
        totalWorkspaces: realWorkspaces.length,
        proWorkspaces,
        freeWorkspaces,
        expiredProWorkspaces,
        expiringPro: realWorkspaces.filter((w) => w.expiring_soon).length,
        suspendedWorkspaces: realWorkspaces.filter((w) => w.is_suspended).length,
        conversionRatePct,
        estimatedMrr,
        previousMonthRevenue,
        pendingUpgrades: upgradeRequests.filter((r) => r.status === 'pending').length,
        pendingPayosOrders: Number(pendingPayosRow?.count || 0),
        totalProjects: workspaces.reduce((sum, w) => sum + w.total_projects, 0),
        approvedProjects: Number(projectStatusRow?.approved_count || 0),
        pendingReviewProjects: Number(projectStatusRow?.pending_count || 0),
        changesRequestedProjects: Number(projectStatusRow?.changes_count || 0),
        storageBytes: uploadScan.totalBytes,
        fileCount: uploadScan.totalFiles,
        orphanCount: uploadScan.orphanFiles.length,
        orphanBytes: uploadScan.orphanBytes,
        dbBytes,
        monthlyRevenue: monthRevenueRow?.total || 0,
        totalRevenue: totalRevenueRow?.total || 0,
      },
      workspaces,
      upgradeRequests,
      billingTransactions,
      payosOrders,
      revenueByMonth,
      systemHealth: {
        dbBytes,
        uploadsBytes: uploadScan.totalBytes,
        fileCount: uploadScan.totalFiles,
        orphanCount: uploadScan.orphanFiles.length,
        orphanBytes: uploadScan.orphanBytes,
        backups,
        disk,
        trustProxyEnabled: process.env.TRUST_PROXY === '1',
        payosLiveEnabled: process.env.PAYOS_LIVE_ENABLED === '1',
        turnstileEnabled: Boolean(process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET && process.env.TURNSTILE_HOSTNAME),
        emailOtpEnabled: isEmailOtpConfigured(),
        telegramConfigured: Boolean(settings.telegram_bot_token && settings.telegram_chat_id),
      },
      settings,
    };
  }

  _getDiskStats(dataDir: string) {
    try {
      const st = fs.statfsSync(dataDir || '.');
      const totalBytes = Number(st.bsize || 0) * Number(st.blocks || 0);
      const freeBytes = Number(st.bsize || 0) * Number(st.bavail ?? st.bfree ?? 0);
      const freePct = totalBytes > 0 ? Math.round((freeBytes / totalBytes) * 1000) / 10 : 100;
      return { freeBytes, totalBytes, freePct };
    } catch {
      return { freeBytes: 0, totalBytes: 0, freePct: null };
    }
  }

  getExpiringProWorkspaces(withinDays = 5) {
    const rows = this.db.prepare<Rows.WorkspacesRow>("SELECT * FROM workspaces WHERE id <> 'ws_default' AND is_suspended = 0").all();
    return rows
      .map((ws) => {
        const eff = this._effectivePlan(ws);
        return {
          id: ws.id,
          name: ws.name,
          phone: ws.phone,
          owner_email: ws.owner_email,
          days_remaining: eff.daysRemaining,
          isPro: eff.isPro,
          plan_expires_at: ws.plan_expires_at,
        };
      })
      .filter((w) => w.isPro && w.days_remaining !== null && w.days_remaining <= withinDays);
  }

  getWorkspaceOrderCount(workspaceId: string) {
    const row = this.db
      .prepare<{ c: number }>("SELECT COUNT(*) AS c FROM projects WHERE workspace_id = ? AND status <> 'cancelled'")
      .get(workspaceId);
    return row?.c || 0;
  }

  suspendWorkspace(workspaceId: string, suspended = true) {
    if (workspaceId === 'ws_default') {
      throw new HttpError(400, 'Không thể tạm khóa Xưởng Demo dùng chung');
    }
    const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspaceId);
    if (!ws) throw new HttpError(404, 'Không tìm thấy xưởng');
    const next = suspended ? 1 : 0;
    this.db.prepare('UPDATE workspaces SET is_suspended = ? WHERE id = ?').run(next, workspaceId);
    if (next) {
      this.db.prepare('DELETE FROM sessions WHERE workspace_id = ?').run(workspaceId);
    }
    return this._sanitizeWorkspace(this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspaceId), null);
  }

  updateWorkspaceSubscription(workspaceId: string, { action = 'activate_pro', days = 30, term = '', amount = null, note = '', requestId, bankReference, actor = 'CEO / Admin' }: SubscriptionUpdate) {
    if (workspaceId === 'ws_default') {
      throw new HttpError(400, 'Không chỉnh sửa gói cho Xưởng Demo dùng chung');
    }
    return this._tx(() => {
      const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspaceId);
      if (!ws) throw new HttpError(404, 'Không tìm thấy xưởng');

      const cfg = this.getPublicBillingConfig();
      const pendingReq = this.db
        .prepare<Rows.UpgradeRequestsRow>("SELECT * FROM upgrade_requests WHERE workspace_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1")
        .get(workspaceId);
      if (action !== 'activate_pro' && action !== 'set_free') {
        throw Object.assign(new Error('Thao tác điều chỉnh gói không hợp lệ.'), { statusCode: 400 });
      }
      if (action === 'activate_pro' && term !== undefined && term !== '' && !['1m', '6m', '1y'].includes(term)) {
        throw Object.assign(new Error('Kỳ hạn gói không hợp lệ.'), { statusCode: 400 });
      }
      const reference = String(bankReference ?? '').trim().toUpperCase();
      if (action !== 'set_free' && (typeof bankReference !== 'string' || !reference || reference.length > 100)) {
        throw new HttpError(400, 'Nhập mã giao dịch ngân hàng, tối đa 100 ký tự.');
      }
      if (reference && this.db.prepare('SELECT 1 FROM billing_transactions WHERE bank_reference = ?').get(reference)) {
        throw Object.assign(new Error('Giao dịch ngân hàng này đã được ghi sổ.'), { statusCode: 409 });
      }
      if (requestId !== undefined && (requestId !== (pendingReq?.id ?? null)
          || (pendingReq && (term !== pendingReq.term || amount !== pendingReq.amount)))) {
        throw Object.assign(new Error('Yêu cầu đã thay đổi hoặc đã xử lý. Hãy tải lại danh sách.'), { statusCode: 409 });
      }
      const ts = nowIso();
      if (action === 'set_free') {
        this.db.prepare("UPDATE workspaces SET plan = 'free', plan_expires_at = '' WHERE id = ?").run(workspaceId);
        this.db.prepare(`
          INSERT INTO billing_transactions (id, workspace_id, term, amount, days, transfer_code, note, actor, created_at)
          VALUES (?, ?, 'set_free', 0, 0, '', ?, ?, ?)
        `).run(uid('tx_'), workspaceId, String(note || 'Hạ về gói Free').trim(), actor, ts);
      } else {
        if ((typeof days !== 'number' && typeof days !== 'string') || String(days).trim() === ''
            || !Number.isSafeInteger(Number(days)) || Number(days) < 0) {
          throw Object.assign(new Error('Số ngày sử dụng phải là số nguyên không âm.'), { statusCode: 400 });
        }
        const cleanDays = Number(days);
        const resolvedTerm = term
          || (cleanDays >= 360 ? '1y' : cleanDays >= 170 ? '6m' : '1m');
        const defaultAmt = resolvedTerm === '1y'
          ? (cfg.price_1y || 890000)
          : resolvedTerm === '6m'
            ? (cfg.price_6m || 499000)
            : (cfg.price_1m || 99000);
        const txAmount = amount !== null && amount !== undefined && Number.isFinite(Number(amount))
          ? Math.max(0, Math.round(Number(amount)))
          : pendingReq && pendingReq.term === resolvedTerm && pendingReq.amount > 0
            ? pendingReq.amount
            : defaultAmt;

        let nextExp = '';
        if (cleanDays > 0) {
          const curExpMs = ws.plan === 'pro' && ws.plan_expires_at ? Date.parse(ws.plan_expires_at) : 0;
          const baseMs = Number.isFinite(curExpMs) && curExpMs > Date.now() ? curExpMs : Date.now();
          nextExp = new Date(baseMs + cleanDays * 24 * 3600 * 1000).toISOString();
        }
        this.db
          .prepare("UPDATE workspaces SET plan = 'pro', plan_expires_at = ? WHERE id = ?")
          .run(nextExp, workspaceId);
        this.db
          .prepare("UPDATE upgrade_requests SET status = 'approved', updated_at = ? WHERE workspace_id = ? AND status = 'pending'")
          .run(ts, workspaceId);

        const transferCode = pendingReq?.transfer_code || `CHOTMAU ${(ws.slug || ws.id).toUpperCase()} ${resolvedTerm.toUpperCase()}`;
        this.db.prepare(`
          INSERT INTO billing_transactions (id, workspace_id, term, amount, days, transfer_code, note, actor, created_at, bank_reference)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(uid('tx_'), workspaceId, resolvedTerm, txAmount, cleanDays, transferCode, String(note || pendingReq?.note || '').trim(), actor, ts, reference);
      }
      const updated = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspaceId);
      return this._sanitizeWorkspace(updated, null);
    });
  }

  rejectUpgradeRequest(requestId: string) {
    const info = this.db
      .prepare("UPDATE upgrade_requests SET status = 'rejected', updated_at = ? WHERE id = ? AND status = 'pending'")
      .run(nowIso(), requestId);
    if (info.changes === 0) throw new HttpError(404, 'Không tìm thấy yêu cầu đang chờ duyệt');
    return true;
  }

  refundBillingTransaction(
    txId: string,
    { bankReference, note = '', actor = 'CEO / Admin' }: { bankReference?: unknown; note?: unknown; actor?: string }
  ) {
    const cleanRef = String(bankReference ?? '').trim().toUpperCase();
    if (typeof bankReference !== 'string' || !cleanRef || cleanRef.length > 100) {
      throw Object.assign(new Error('Nhập mã giao dịch hoàn tiền trên sao kê, tối đa 100 ký tự.'), { statusCode: 400 });
    }
    return this._tx(() => {
      const orig = this.db.prepare<Rows.BillingTransactionsRow>('SELECT * FROM billing_transactions WHERE id = ?').get(txId);
      if (!orig) {
        throw Object.assign(new Error('Không tìm thấy giao dịch gốc.'), { statusCode: 404 });
      }
      if (orig.amount <= 0 || orig.term === 'set_free' || orig.term === 'refund') {
        throw Object.assign(new Error('Chỉ có thể hoàn tiền cho giao dịch thu phí hợp lệ.'), { statusCode: 400 });
      }
      const refundCode = `REFUND ${orig.id}`;
      if (this.db.prepare("SELECT 1 FROM billing_transactions WHERE term = 'refund' AND transfer_code = ?").get(refundCode)) {
        throw Object.assign(new Error('Giao dịch này đã được hoàn tiền trước đó.'), { statusCode: 409 });
      }
      if (this.db.prepare('SELECT 1 FROM billing_transactions WHERE bank_reference = ?').get(cleanRef)) {
        throw Object.assign(new Error('Giao dịch ngân hàng này đã được ghi sổ.'), { statusCode: 409 });
      }

      const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(orig.workspace_id);
      if (ws && ws.id !== 'ws_default' && ws.plan === 'pro') {
        const curMs = ws.plan_expires_at ? Date.parse(ws.plan_expires_at) : NaN;
        const nextMs = Number.isFinite(curMs) ? curMs - Number(orig.days || 0) * 86400000 : 0;
        if (nextMs > Date.now()) {
          this.db.prepare('UPDATE workspaces SET plan_expires_at = ? WHERE id = ?').run(new Date(nextMs).toISOString(), ws.id);
        } else {
          this.db.prepare("UPDATE workspaces SET plan = 'free', plan_expires_at = '' WHERE id = ?").run(ws.id);
        }
      }

      if (orig.actor === 'payOS' && /^\d+$/.test(orig.transfer_code)) {
        this.db
          .prepare("UPDATE payos_orders SET status = 'REFUNDED' WHERE order_code = ? AND workspace_id = ?")
          .run(Number(orig.transfer_code), orig.workspace_id);
      }

      const cleanNote = String(note || `Hoàn tiền GD ${orig.bank_reference || orig.transfer_code}`).trim();
      this.db
        .prepare(`
          INSERT INTO billing_transactions (id, workspace_id, term, amount, days, transfer_code, note, actor, created_at, bank_reference)
          VALUES (?, ?, 'refund', ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(uid('tx_'), orig.workspace_id, -Math.abs(orig.amount), -Math.abs(orig.days), refundCode, cleanNote, actor, nowIso(), cleanRef);

      const updated = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(orig.workspace_id);
      return { ok: true, workspace: this._sanitizeWorkspace(updated, null) };
    });
  }
}
