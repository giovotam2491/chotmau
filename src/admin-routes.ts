import { checkChallenge } from './turnstile.js';
import {
  sendJson,
  sendError,
  readJsonBody,
  verifySecretConstantTime,
  sendCsv,
} from './http.js';
import type http from 'node:http';
import type { Database } from './postgres/database.js';
import type { ChotMauStore } from './store.js';
import { createAdminAuth } from './admin-auth.js';
import { buildCookie, createRateLimiter } from './auth.js';
import { runBackupSnapshot } from './backup.js';

interface Dependencies {
  db: Database;
  store: ChotMauStore;
  dataDir: string;
  resolvedAdminKey: string;
}
interface RequestContext {
  pathname: string;
  method: string;
  clientIp: string;
  isHttps: boolean;
}

export function createAdminRoutes({ db, store, dataDir, resolvedAdminKey }: Dependencies) {
  const adminAuth = createAdminAuth(db);
  const adminAuthLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 12 });
  function requireAdmin(req: http.IncomingMessage, res: http.ServerResponse) {
    if (!adminAuth.session(req)) {
      sendError(res, 401, 'Vui lòng đăng nhập tài khoản quản trị', 'ADMIN_UNAUTHORIZED');
      return false;
    }
    return true;
  }

  return async function handleAdmin(req: http.IncomingMessage, res: http.ServerResponse,
    { pathname, method, clientIp, isHttps }: RequestContext) {
    if (pathname === '/api/admin/me' && method === 'GET') {
      const sess = adminAuth.session(req);
      return sendJson(res, 200, {
        authenticated: Boolean(sess),
        configured: adminAuth.configured(),
        username: sess?.username || null,
      });
    }
    if (['/api/admin/setup', '/api/admin/enroll', '/api/admin/login'].includes(pathname) && method === 'POST') {
      if (!adminAuthLimiter(`admin:${clientIp}`)) return sendError(res, 429, 'Vui lòng đợi ít phút rồi thử lại.');
      const body = await readJsonBody(req);
      await checkChallenge(body, 'admin_' + pathname.split('/').pop());
      if (pathname.endsWith('/setup')) {
        if (!verifySecretConstantTime(String(body.key || '').trim(), resolvedAdminKey)) return sendError(res, 403, 'Khóa thiết lập chưa đúng.');
        return sendJson(res, 200, adminAuth.begin());
      }
      if (pathname.endsWith('/enroll')) {
        const { cookie, recovery } = adminAuth.enroll(body, req, isHttps);
        return sendJson(res, 200, { recovery }, { 'Set-Cookie': cookie });
      }
      const cookie = adminAuth.login(body, req, isHttps);
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookie });
    }
    if (pathname === '/api/admin/logout' && method === 'POST') {
      db.prepare('DELETE FROM admin_sessions WHERE id=?').run(adminAuth.session(req)?.id || '');
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildCookie('chotmau_admin', '', 0, isHttps) });
    }
    if (pathname === '/api/admin/sessions') {
      const session = adminAuth.session(req);
      if (!session) return sendError(res, 401, 'Vui lòng đăng nhập tài khoản quản trị', 'ADMIN_UNAUTHORIZED');
      const current = session.id;
      if (method === 'GET') {
        const sessions = db.prepare('SELECT id, device, created, expires FROM admin_sessions WHERE expires>? ORDER BY created DESC').all(Date.now());
        const recRow = db.prepare<{ count: number }>('SELECT COUNT(*) AS count FROM admin_recovery WHERE account_id=1').get();
        return sendJson(res, 200, { sessions, current, recoveryRemaining: Number(recRow?.count ?? 0) });
      }
      if (method === 'DELETE') {
        const { id } = await readJsonBody(req);
        db.prepare('DELETE FROM admin_sessions WHERE id=?').run(String(id));
        return sendJson(res, 200, { ok: true });
      }
    }

    if (pathname === '/api/admin/dashboard' && method === 'GET') {
      if (!requireAdmin(req, res)) return;
      return sendJson(res, 200, store.getAdminDashboard());
    }

    if (pathname === '/api/admin/settings' && method === 'PUT') {
      if (!requireAdmin(req, res)) return;
      const body = await readJsonBody(req);
      return sendJson(res, 200, { settings: store.updateAdminSettings(body) });
    }

    if (pathname === '/api/admin/telegram/test' && method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const result = await store.sendTelegramNotification('[ChốtMẫu] Kết nối Bot Telegram quản trị công ty thành công!');
      return sendJson(res, 200, result);
    }

    const adminSubMatch = pathname.match(/^\/api\/admin\/workspaces\/([^/]+)\/subscription$/);
    if (adminSubMatch && method === 'POST') {
      const session = adminAuth.session(req);
      if (!session) return sendError(res, 401, 'Vui lòng đăng nhập tài khoản quản trị', 'ADMIN_UNAUTHORIZED');
      const workspaceId = decodeURIComponent(adminSubMatch[1]);
      const body = await readJsonBody(req);
      const workspace = store.updateWorkspaceSubscription(workspaceId, { ...body, actor: session.username });
      return sendJson(res, 200, { workspace });
    }

    const adminSuspendMatch = pathname.match(/^\/api\/admin\/workspaces\/([^/]+)\/suspend$/);
    if (adminSuspendMatch && method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const workspaceId = decodeURIComponent(adminSuspendMatch[1]);
      const body = await readJsonBody(req);
      const workspace = store.suspendWorkspace(workspaceId, Boolean(body.suspended));
      return sendJson(res, 200, { workspace });
    }

    if (pathname === '/api/admin/backup' && method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const result = await runBackupSnapshot(dataDir, { maxKeep: Number(process.env.BACKUP_RETENTION || 5) });
      return sendJson(res, 200, { backup: result });
    }

    if (pathname === '/api/admin/cleanup-orphans' && method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const result = store.cleanupOrphanUploads(60_000);
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/admin/export/workspaces.csv' && method === 'GET') {
      if (!requireAdmin(req, res)) return;
      const dash = store.getAdminDashboard();
      return sendCsv(
        res,
        `chotmau-workspaces-${new Date().toISOString().slice(0, 10)}.csv`,
        ['ID', 'Tên xưởng', 'Slug', 'Email', 'SĐT', 'Gói', 'Trạng thái', 'Hạn Pro', 'Đơn hiệu lực', 'Tổng đơn', 'Nhân sự', 'Dung lượng (Bytes)', 'VietQR', 'Ngày tạo'],
        dash.workspaces.map((w) => [
          w.id, w.name, w.slug, w.owner_email, w.phone, w.plan,
          w.is_suspended ? 'Tạm khóa' : w.plan_expired ? 'Pro hết hạn' : 'Hoạt động',
          w.plan_expires_at, w.active_projects, w.total_projects, w.active_members, w.storage_bytes,
          w.bank_configured ? 'Có' : 'Chưa', w.created_at,
        ])
      );
    }

    if (pathname === '/api/admin/export/transactions.csv' && method === 'GET') {
      if (!requireAdmin(req, res)) return;
      const transactions = store.listAllBillingTransactions();
      return sendCsv(
        res,
        `chotmau-transactions-${new Date().toISOString().slice(0, 10)}.csv`,
        ['Mã GD', 'Xưởng', 'Email', 'Kỳ hạn', 'Số tiền (VND)', 'Số ngày', 'Mã CK', 'Mã giao dịch ngân hàng', 'Người duyệt', 'Ghi chú', 'Thời gian'],
        transactions.map((t) => [
          t.id, t.workspace_name, t.owner_email, t.term, t.amount, t.days, t.transfer_code, t.bank_reference, t.actor, t.note, t.created_at,
        ])
      );
    }

    const adminRejectMatch = pathname.match(/^\/api\/admin\/upgrade-requests\/([^/]+)\/reject$/);
    if (adminRejectMatch && method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const reqId = decodeURIComponent(adminRejectMatch[1]);
      store.rejectUpgradeRequest(reqId);
      return sendJson(res, 200, { ok: true });
    }

    const adminRefundMatch = pathname.match(/^\/api\/admin\/transactions\/([^/]+)\/refund$/);
    if (adminRefundMatch && method === 'POST') {
      const session = adminAuth.session(req);
      if (!session) return sendError(res, 401, 'Vui lòng đăng nhập tài khoản quản trị', 'ADMIN_UNAUTHORIZED');
      const txId = decodeURIComponent(adminRefundMatch[1]);
      const body = await readJsonBody(req);
      return sendJson(res, 200, store.refundBillingTransaction(txId, { ...body, actor: session.username }));
    }

    sendError(res, 404, 'Không tìm thấy tài nguyên');
  };
}
