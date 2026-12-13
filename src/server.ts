import { HttpError } from './http-error.js';
import { checkChallenge, turnstileConfig } from './turnstile.js';
import {
  EXT_BY_MIME,
  MEDIA_SEC_HEADERS,
  HTML_SEC_HEADERS,
  sendJson,
  sendError,
  streamUploadToFile,
  readJsonBody,
  validateUploadedFile,
  serveFile,
  safeResolve,
  loadOrCreateSecret,
  getClientIp,
  loadOrCreateAdminKey,
} from './http.js';
import { createPaymentService, livePaymentConfig, paymentHistory, type PaymentProvider } from './payos.js';
import { liveOtpMailer, type OtpMailer } from './otp.js';
import { createAdminRoutes } from './admin-routes.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.js';
import { ChotMauStore } from './store.js';
import { listBackups, runBackupSnapshot } from './backup.js';
import { createSentryReporter } from './sentry.js';
import {
  SESSION_COOKIE,
  buildClearSessionCookie,
  buildCookie,
  buildSessionCookie,
  createRateLimiter,
  parseCookies,
  signHmacValue,
  verifyHmacValue,
} from './auth.js';

import { rootDir } from './paths.js';

const __filename = fileURLToPath(import.meta.url);

export function createApp({
  dataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(rootDir, 'data'),
  publicDir = path.resolve(rootDir, 'public'),
  adminKey = '',
  paymentConfig: overridePaymentConfig,
  otpMailer: overrideOtpMailer,
  freeStorageLimitBytes,
}: {
  dataDir?: string;
  publicDir?: string;
  adminKey?: string;
  paymentConfig?: { provider: PaymentProvider; origin: string } | null;
  otpMailer?: OtpMailer | null;
  freeStorageLimitBytes?: number;
} = {}) {
  const { db, uploadsDir } = createDatabase(dataDir);
  const store = new ChotMauStore(db, uploadsDir, freeStorageLimitBytes);
  const pinSecret = loadOrCreateSecret(dataDir);
  const resolvedAdminKey = loadOrCreateAdminKey(dataDir, adminKey);
  const sentry = createSentryReporter();

  const authLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 40 });
  const pinIpLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 8 });
  const pinTokenLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });
  const shareLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 120 });
  const shareWriteLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30 });
  const uploadLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 60 });

  const paymentConfig = overridePaymentConfig !== undefined ? overridePaymentConfig : livePaymentConfig();
  const payments = paymentConfig && createPaymentService(store, paymentConfig.provider, paymentConfig.origin);
  const mailer = overrideOtpMailer !== undefined ? overrideOtpMailer : liveOtpMailer();
  const otpRequestLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 6 });
  const otpVerifyLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });
  const paymentLimiter = createRateLimiter({ windowMs: 60000, max: 10 });

  const handleAdmin = createAdminRoutes({ db, store, dataDir, resolvedAdminKey });

  function getSessionContext(req: http.IncomingMessage) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE] || '';
    const workspace = store.getWorkspaceBySession(token);
    return { token, workspace, cookies };
  }

  function requireWorkspace(req: http.IncomingMessage, res: http.ServerResponse) {
    const { workspace } = getSessionContext(req);
    if (!workspace) {
      sendError(res, 401, 'Vui lòng đăng nhập tài khoản xưởng để tiếp tục', 'UNAUTHORIZED');
      return null;
    }
    return workspace;
  }

  function getUnlockedProjectId(req: http.IncomingMessage, shareToken: string) {
    const cookies = parseCookies(req.headers.cookie);
    const raw = cookies[`chotmau_pin_${shareToken}`];
    if (!raw) return null;
    return verifyHmacValue(raw, pinSecret);
  }

  function isRequestHttps(req: http.IncomingMessage) {
    if ('encrypted' in req.socket && req.socket.encrypted) return true;
    if (process.env.TRUST_PROXY === '1') {
      const protos = String(req.headers['x-forwarded-proto'] || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      return protos[protos.length - 1] === 'https';
    }
    return false;
  }

  let databaseDown = false;
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;
      const method = req.method || 'GET';
      const clientIp = getClientIp(req);
      const isHttps = isRequestHttps(req);

      if (pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(method) && pathname !== '/api/billing/payos/webhook') {
        const origin = req.headers.origin;
        const expectedOrigin = `${isHttps ? 'https' : 'http'}://${req.headers.host}`;
        if (req.headers['sec-fetch-site'] === 'cross-site' || (origin !== undefined && origin !== expectedOrigin)) {
          return sendError(res, 403, 'Yêu cầu phải xuất phát từ trang ChốtMẫu.', 'ORIGIN_DENIED');
        }
      }

      if (pathname === '/api/health' && method === 'GET') {
        try {
          db.ping();
        } catch {
          if (!databaseDown) console.error('[ChốtMẫu health] PostgreSQL unavailable');
          databaseDown = true;
          return sendJson(res, 503, { ok: false, db: 'down' });
        }
        if (databaseDown) console.info('[ChốtMẫu health] PostgreSQL recovered');
        databaseDown = false;
        return sendJson(res, 200, { ok: true, service: 'chotmau-mvp' });
      }

      if (pathname === '/api/auth/challenge' && method === 'GET') {
        return sendJson(res, 200, { sitekey: turnstileConfig().sitekey, emailOtpEnabled: Boolean(mailer) });
      }

      if (pathname === '/api/auth/me' && method === 'GET') {
        const { workspace } = getSessionContext(req);
        return sendJson(res, 200, { workspace });
      }

      if (pathname === '/api/auth/register' && method === 'POST') {
        if (!authLimiter(`reg:${clientIp}`)) return sendError(res, 429, 'Thao tác quá nhanh, vui lòng thử lại sau ít phút');
        const body = await readJsonBody(req);
        await checkChallenge(body, 'register');
        const { workspace, sessionToken } = store.registerWorkspace(body);
        if (!workspace) throw new HttpError(404, 'Không tìm thấy xưởng');
        store.sendTelegramNotification(
          `[ChốtMẫu] Xưởng mới đăng ký:\n• Tên: ${workspace.name}\n• SĐT: ${workspace.phone || 'Chưa nhập'}\n• Email: ${workspace.owner_email}`
        ).catch(() => {});
        return sendJson(res, 201, { workspace, billing: store.getPublicBillingConfig() }, { 'Set-Cookie': buildSessionCookie(sessionToken, 7 * 24 * 3600, isHttps) });
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        if (!authLimiter(`login:${clientIp}`)) return sendError(res, 429, 'Thử đăng nhập quá nhiều lần, vui lòng đợi ít phút');
        const body = await readJsonBody(req);
        await checkChallenge(body, 'login');
        if (body.otpCode !== undefined && String(body.otpCode).trim() !== '') {
          if (!otpVerifyLimiter(`login2fa:${clientIp}`)) {
            return sendError(res, 429, 'Thử mã OTP quá nhiều lần, vui lòng đợi ít phút');
          }
        }
        const loginResult = store.loginWorkspace(body);
        if (loginResult.requiresOtp) {
          return sendJson(res, 200, { requiresOtp: true });
        }
        return sendJson(res, 200, { workspace: loginResult.workspace }, { 'Set-Cookie': buildSessionCookie(loginResult.sessionToken, 7 * 24 * 3600, isHttps) });
      }

      if (pathname === '/api/auth/otp/request-reset' && method === 'POST') {
        if (!otpRequestLimiter(`otpreq:${clientIp}`)) {
          return sendError(res, 429, 'Gửi yêu cầu OTP quá nhanh, vui lòng đợi ít phút rồi thử lại');
        }
        const body = await readJsonBody(req);
        await checkChallenge(body, 'otp_request');
        if (!mailer) {
          return sendError(
            res,
            503,
            'Máy chủ chưa bật gửi OTP qua Email. Bạn có thể đặt lại mật khẩu bằng mã Authenticator 2 lớp (nếu đã bật) hoặc liên hệ Zalo hỗ trợ.',
            'EMAIL_OTP_DISABLED'
          );
        }
        const prep = store.preparePasswordResetEmailOtp(body.identifier);
        if (prep.shouldSend) {
          try {
            await mailer.sendOtpEmail({
              to: prep.to,
              workspaceName: prep.workspaceName,
              code: prep.code,
              expiresMinutes: 10,
              idempotencyKey: `otp-reset/${prep.otpId}`,
            });
          } catch (err) {
            try { store.markOtpSendFailed(prep.otpId); } catch {}
            console.error('[ChốtMẫu OTP Mailer Error]', err);
            return sendError(res, 503, 'Dịch vụ gửi mã OTP tạm gián đoạn, vui lòng thử lại sau');
          }
        }
        return sendJson(res, 200, {
          ok: true,
          message: 'Nếu tài khoản đã gắn email hợp lệ, mã OTP 6 số (hiệu lực 10 phút) đã được gửi tới hộp thư.',
        });
      }

      if (pathname === '/api/auth/otp/reset-password' && method === 'POST') {
        if (!otpVerifyLimiter(`otprst:${clientIp}`)) {
          return sendError(res, 429, 'Thử xác thực OTP quá nhiều lần, vui lòng đợi ít phút');
        }
        const body = await readJsonBody(req);
        await checkChallenge(body, 'otp_reset');
        store.resetPasswordWithOtp(body);
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/api/auth/recovery-email' && method === 'POST') {
        if (!otpVerifyLimiter(`recemail:${clientIp}`)) {
          return sendError(res, 429, 'Thao tác quá nhanh, vui lòng đợi ít phút rồi thử lại');
        }
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const body = await readJsonBody(req);
        const workspace = store.updateRecoveryEmail(ws, body);
        return sendJson(res, 200, { workspace });
      }

      if (pathname === '/api/auth/totp/setup' && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        return sendJson(res, 200, store.beginMemberTotpSetup(ws));
      }

      if (pathname === '/api/auth/totp/enable' && method === 'POST') {
        if (!otpVerifyLimiter(`totpen:${clientIp}`)) {
          return sendError(res, 429, 'Thử mã OTP quá nhiều lần, vui lòng đợi ít phút');
        }
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const body = await readJsonBody(req);
        return sendJson(res, 200, store.enableMemberTotp(ws, body));
      }

      if (pathname === '/api/auth/totp/disable' && method === 'POST') {
        if (!otpVerifyLimiter(`totpdis:${clientIp}`)) {
          return sendError(res, 429, 'Thử mã OTP quá nhiều lần, vui lòng đợi ít phút');
        }
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const body = await readJsonBody(req);
        return sendJson(res, 200, store.disableMemberTotp(ws, body));
      }

      if (pathname === '/api/auth/demo' && method === 'POST') {
        if (!authLimiter(`demo:${clientIp}`)) return sendError(res, 429, 'Vui lòng thử lại sau ít phút.');
        const { workspace, sessionToken } = store.loginDemo();
        return sendJson(res, 200, { workspace }, { 'Set-Cookie': buildSessionCookie(sessionToken, 7 * 24 * 3600, isHttps) });
      }

      if (pathname === '/api/auth/demo/reset' && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        if (!ws.is_demo) return sendError(res, 403, 'Chỉ áp dụng cho Xưởng Demo');
        return sendJson(res, 200, { workspace: store.resetDemo() });
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        const { token } = getSessionContext(req);
        store.logoutSession(token);
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie(isHttps) });
      }

      if (pathname === '/api/auth/change-password' && method === 'POST') {
        if (!authLimiter(`cp:${clientIp}`)) return sendError(res, 429, 'Thao tác quá nhanh, vui lòng thử lại sau ít phút');
        const { token, workspace } = getSessionContext(req);
        if (!workspace) return sendError(res, 401, 'Vui lòng đăng nhập tài khoản xưởng để tiếp tục', 'UNAUTHORIZED');
        const body = await readJsonBody(req);
        const { sessionToken } = store.changePassword(workspace, token, body);
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildSessionCookie(sessionToken, 7 * 24 * 3600, isHttps) });
      }

      if (pathname === '/api/auth/account' && method === 'DELETE') {
        if (!authLimiter(`delacc:${clientIp}`)) return sendError(res, 429, 'Thao tác quá nhanh, vui lòng thử lại sau ít phút');
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const body = await readJsonBody(req);
        store.deleteWorkspaceAccount(ws, body);
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie(isHttps) });
      }

      if (pathname.startsWith('/api/share/')) {
        if (!shareLimiter(`share:${clientIp}`)) {
          return sendError(res, 429, 'Quá nhiều yêu cầu, vui lòng thử lại sau');
        }
      }

      const unlockMatch = pathname.match(/^\/api\/share\/([^/]+)\/unlock$/);
      if (unlockMatch && method === 'POST') {
        const token = decodeURIComponent(unlockMatch[1]);
        if (!pinIpLimiter(`pin-ip:${clientIp}`) || !pinTokenLimiter(`pin-tok:${token}`)) {
          return sendError(res, 429, 'Nhập sai PIN quá nhiều lần, vui lòng thử lại sau');
        }
        const body = await readJsonBody(req);
        const { cookiePayload } = store.verifySharePin(token, body.pin);
        const signed = signHmacValue(cookiePayload, pinSecret);
        const cookie = buildCookie(`chotmau_pin_${token}`, signed, 24 * 3600, isHttps);
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookie });
      }

      const shareMatch = pathname.match(/^\/api\/share\/([^/]+)$/);
      if (shareMatch && method === 'GET') {
        const token = decodeURIComponent(shareMatch[1]);
        const project = store.getProjectDetailByToken(token, getUnlockedProjectId(req, token));
        if (!project) return sendError(res, 404, 'Link duyệt mẫu không tồn tại hoặc đã bị xóa');
        return sendJson(res, 200, { project });
      }

      const shareAnnMatch = pathname.match(/^\/api\/share\/([^/]+)\/annotations$/);
      if (shareAnnMatch && method === 'POST') {
        if (!shareWriteLimiter(`sharew:${clientIp}`)) {
          return sendError(res, 429, 'Thao tác quá nhanh, vui lòng đợi ít giây rồi thử lại');
        }
        const token = decodeURIComponent(shareAnnMatch[1]);
        const body = await readJsonBody(req);
        const annotation = store.addClientAnnotationByToken(
          token,
          String(body.versionId ?? ''),
          body,
          getUnlockedProjectId(req, token)
        );
        return sendJson(res, 201, { annotation });
      }

      const approveMatch = pathname.match(/^\/api\/share\/([^/]+)\/approve$/);
      if (approveMatch && method === 'POST') {
        if (!shareWriteLimiter(`sharew:${clientIp}`)) {
          return sendError(res, 429, 'Thao tác quá nhanh, vui lòng đợi ít giây rồi thử lại');
        }
        const token = decodeURIComponent(approveMatch[1]);
        const body = await readJsonBody(req);
        const project = store.approveByToken(token, body, getUnlockedProjectId(req, token));
        if (!project || project.lockedByPin) throw new HttpError(404, 'Không tìm thấy đơn hàng');
        store.notifyWorkspaceTelegramByToken(
          token,
          `[ChốtMẫu] Khách ĐÃ KÝ CHỐT IN!\n• Đơn: ${project.title}\n• Khách: ${project.client_name}\n• Mã xác thực: ${project.approval?.verification_code || ''}`
        ).catch(() => {});
        return sendJson(res, 200, { project });
      }

      const reportDepMatch = pathname.match(/^\/api\/share\/([^/]+)\/report-deposit$/);
      if (reportDepMatch && method === 'POST') {
        if (!shareWriteLimiter(`sharew:${clientIp}`)) {
          return sendError(res, 429, 'Thao tác quá nhanh, vui lòng đợi ít giây rồi thử lại');
        }
        const token = decodeURIComponent(reportDepMatch[1]);
        const body = await readJsonBody(req);
        const project = store.reportDepositByToken(token, body, getUnlockedProjectId(req, token));
        if (!project || project.lockedByPin) throw new HttpError(404, 'Không tìm thấy đơn hàng');
        store.notifyWorkspaceTelegramByToken(
          token,
          `[ChốtMẫu] Khách báo ĐÃ CHUYỂN KHOẢN CỌC!\n• Đơn: ${project.title}\n• Số tiền: ${Number(project.deposit_amount || 0).toLocaleString('vi-VN')}đ\n• Ghi chú: ${body.note || '(Không)'}`
        ).catch(() => {});
        return sendJson(res, 200, { project });
      }

      const isMediaMethod = method === 'GET' || method === 'HEAD';
      const studioMediaMatch = pathname.match(/^\/api\/media\/studio\/([^/]+)\/([^/]+)$/);
      if (studioMediaMatch && isMediaMethod) {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const projectId = decodeURIComponent(studioMediaMatch[1]);
        const filename = decodeURIComponent(studioMediaMatch[2]);
        const safeName = store.resolveStudioMedia(ws.id, projectId, filename);
        if (!safeName) return sendError(res, 404, 'Không tìm thấy ảnh');
        const target = safeResolve(uploadsDir, safeName);
        if (!target) return sendError(res, 403, 'Forbidden');
        return serveFile(res, target, MEDIA_SEC_HEADERS, method);
      }

      const shareMediaMatch = pathname.match(/^\/api\/media\/share\/([^/]+)\/([^/]+)$/);
      if (shareMediaMatch && isMediaMethod) {
        const token = decodeURIComponent(shareMediaMatch[1]);
        const filename = decodeURIComponent(shareMediaMatch[2]);
        const safeName = store.resolveShareMedia(token, filename, getUnlockedProjectId(req, token));
        if (!safeName) return sendError(res, 404, 'Không tìm thấy ảnh');
        const target = safeResolve(uploadsDir, safeName);
        if (!target) return sendError(res, 403, 'Forbidden');
        return serveFile(res, target, MEDIA_SEC_HEADERS, method);
      }

      if (pathname === '/api/workspace') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        if (method === 'GET') {
          return sendJson(res, 200, { workspace: ws });
        }
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, { workspace: store.updateWorkspace(ws, body) });
        }
      }

      if (pathname === '/api/members') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        if (method === 'GET') {
          return sendJson(res, 200, { members: store.listMembers(ws) });
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          return sendJson(res, 201, { member: store.createMember(ws, body) });
        }
      }

      const memberMatch = pathname.match(/^\/api\/members\/([^/]+)$/);
      if (memberMatch) {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const memberId = decodeURIComponent(memberMatch[1]);
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, { member: store.toggleMemberActive(ws, memberId, body.is_active) });
        }
        if (method === 'DELETE') {
          store.deleteMember(ws, memberId);
          return sendJson(res, 200, { ok: true });
        }
      }

      if (pathname === '/api/billing/info' && method === 'GET') {
        return sendJson(res, 200, { billing: { ...store.getPublicBillingConfig(), payosEnabled: Boolean(payments) } });
      }

      if (pathname.startsWith('/api/billing/payos/')) {
        if (!payments) return sendError(res, 503, 'Thanh toán payOS chưa được bật.');
        if (pathname === '/api/billing/payos/webhook' && method === 'POST') {
          await payments.webhook(await readJsonBody(req));
          return sendJson(res, 200, { ok: true });
        }
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        if (pathname === '/api/billing/payos/orders' && method === 'GET') {
          return sendJson(res, 200, { orders: paymentHistory(store, ws, Number(url.searchParams.get('offset') || 0)) });
        }
        if (!paymentLimiter(ws.id)) return sendError(res, 429, 'Vui lòng đợi một phút trước khi tiếp tục.');
        if (pathname === '/api/billing/payos/checkout' && method === 'POST') {
          return sendJson(res, 200, await payments.checkout(ws, await readJsonBody(req)));
        }
        if (pathname === '/api/billing/payos/reconcile' && method === 'POST') {
          return sendJson(res, 200, await payments.reconcile(ws, (await readJsonBody(req)).orderCode));
        }
        return sendError(res, 404, 'Không tìm thấy thao tác thanh toán.');
      }

      if (pathname === '/api/billing/request-upgrade' && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const body = await readJsonBody(req);
        const resData = store.requestUpgrade(ws, body);
        if (!resData.workspace) throw new HttpError(404, 'Không tìm thấy xưởng');
        store.sendTelegramNotification(
          `[ChốtMẫu] Yêu cầu nâng cấp Pro (${resData.term.toUpperCase()} — ${Number(resData.amount || 0).toLocaleString('vi-VN')}đ)!\n• Xưởng: ${resData.workspace.name}\n• Zalo: ${body.contactPhone || resData.workspace.phone || 'Chưa nhập'}\n• Nội dung CK: ${resData.transferCode}\n• Ghi chú: ${body.note || '(Không)'}`
        ).catch(() => {});
        return sendJson(res, 200, resData);
      }

      if (pathname.startsWith('/api/admin/')) {
        return await handleAdmin(req, res, { pathname, method, clientIp, isHttps });
      }

      if (pathname === '/api/upload' && method === 'POST') {
        if (!uploadLimiter(`up:${clientIp}`)) {
          return sendError(res, 429, 'Tải file quá nhanh, vui lòng đợi một chút');
        }
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        const ext = EXT_BY_MIME[contentType];
        if (!ext) {
          return sendError(res, 400, 'Chỉ hỗ trợ ảnh PNG, JPG, WebP, GIF hoặc SVG (file PDF được tự tách sang ảnh trước khi tải lên)');
        }
        const { maxBytes, quotaError } = store.prepareUploadQuota(ws.id, req.headers['content-length']);
        const filename = `art-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
        const destPath = path.join(uploadsDir, filename);
        const imagePath = `/uploads/${filename}`;
        try {
          const writtenBytes = await streamUploadToFile(req, destPath, maxBytes, quotaError);
          validateUploadedFile(ext, destPath);
          store.recordUpload(ws.id, imagePath, writtenBytes);
          return sendJson(res, 201, { imagePath });
        } catch (uploadErr) {
          fs.rmSync(destPath, { force: true });
          if (!req.complete && !res.headersSent) {
            res.setHeader('Connection', 'close');
          }
          throw uploadErr;
        }
      }

      if (pathname === '/api/projects') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        if (method === 'GET') {
          return sendJson(res, 200, { projects: store.listProjects(ws.id, ws.current_member?.role) });
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const project = store.createProject(ws, body);
          if (project && !ws.is_demo) {
            const count = store.getWorkspaceOrderCount(ws.id);
            if (count === 1 || (ws.plan !== 'pro' && count === 4)) {
              const tag = count === 1 ? 'Đơn thật ĐẦU TIÊN (#1)' : 'Cảnh báo sắp chạm trần Free (#4/5)';
              store.sendTelegramNotification(
                `[ChốtMẫu Growth] ${tag}!\n• Xưởng: ${ws.name}\n• SĐT/Zalo: ${ws.phone || ws.owner_email}\n• Đơn: ${project.title}`
              ).catch(() => {});
            }
          }
          return sendJson(res, 201, { project });
        }
      }

      const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
      if (projectMatch) {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const projectId = decodeURIComponent(projectMatch[1]);
        if (method === 'GET') {
          const project = store.getProjectDetailById(ws.id, projectId, ws.current_member?.role);
          if (!project) return sendError(res, 404, 'Không tìm thấy dự án');
          return sendJson(res, 200, { project });
        }
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          const project = store.updateProject(ws, projectId, body);
          return sendJson(res, 200, { project });
        }
        if (method === 'DELETE') {
          const deleted = store.deleteProject(ws, projectId);
          if (!deleted) return sendError(res, 404, 'Không tìm thấy dự án');
          return sendJson(res, 200, { ok: true });
        }
      }

      const versionsMatch = pathname.match(/^\/api\/projects\/([^/]+)\/versions$/);
      if (versionsMatch && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const projectId = decodeURIComponent(versionsMatch[1]);
        const body = await readJsonBody(req);
        const project = store.addVersion(ws, projectId, body);
        return sendJson(res, 201, { project });
      }

      const duplicateMatch = pathname.match(/^\/api\/projects\/([^/]+)\/duplicate$/);
      if (duplicateMatch && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const projectId = decodeURIComponent(duplicateMatch[1]);
        const project = store.duplicateProject(ws, projectId);
        return sendJson(res, 201, { project });
      }

      const cancelMatch = pathname.match(/^\/api\/projects\/([^/]+)\/cancel$/);
      if (cancelMatch && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const projectId = decodeURIComponent(cancelMatch[1]);
        const body = await readJsonBody(req);
        const project = store.cancelProject(ws, projectId, body);
        return sendJson(res, 200, { project });
      }

      const rotateMatch = pathname.match(/^\/api\/projects\/([^/]+)\/rotate-token$/);
      if (rotateMatch && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const projectId = decodeURIComponent(rotateMatch[1]);
        const project = store.rotateShareToken(ws, projectId);
        return sendJson(res, 200, { project });
      }

      const confirmDepMatch = pathname.match(/^\/api\/projects\/([^/]+)\/confirm-deposit$/);
      if (confirmDepMatch && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const projectId = decodeURIComponent(confirmDepMatch[1]);
        const project = store.confirmDeposit(ws, projectId);
        return sendJson(res, 200, { project });
      }

      const unconfirmDepMatch = pathname.match(/^\/api\/projects\/([^/]+)\/unconfirm-deposit$/);
      if (unconfirmDepMatch && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const projectId = decodeURIComponent(unconfirmDepMatch[1]);
        const project = store.unconfirmDeposit(ws, projectId);
        return sendJson(res, 200, { project });
      }

      const completeMatch = pathname.match(/^\/api\/projects\/([^/]+)\/complete$/);
      if (completeMatch && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const projectId = decodeURIComponent(completeMatch[1]);
        const body = await readJsonBody(req);
        const project = store.completeProject(ws, projectId, body);
        return sendJson(res, 200, { project });
      }

      const annCreateMatch = pathname.match(/^\/api\/versions\/([^/]+)\/annotations$/);
      if (annCreateMatch && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const versionId = decodeURIComponent(annCreateMatch[1]);
        const body = await readJsonBody(req);
        const annotation = store.addStudioAnnotation(ws, versionId, body);
        return sendJson(res, 201, { annotation });
      }

      const annReplyMatch = pathname.match(/^\/api\/annotations\/([^/]+)\/replies$/);
      if (annReplyMatch && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const annotationId = decodeURIComponent(annReplyMatch[1]);
        const body = await readJsonBody(req);
        const reply = store.addAnnotationReply(ws, annotationId, body);
        return sendJson(res, 201, { reply });
      }

      const annPatchMatch = pathname.match(/^\/api\/annotations\/([^/]+)$/);
      if (annPatchMatch && method === 'PATCH') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const annotationId = decodeURIComponent(annPatchMatch[1]);
        const body = await readJsonBody(req);
        const annotation = store.toggleAnnotationStatus(ws, annotationId, body.status);
        return sendJson(res, 200, { annotation });
      }

      const isStaticRead = method === 'GET' || method === 'HEAD';
      const htmlHeaders = isHttps
        ? { ...HTML_SEC_HEADERS, 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' }
        : HTML_SEC_HEADERS;
      const noindexHeaders = { ...htmlHeaders, 'X-Robots-Tag': 'noindex, nofollow, noarchive' };
      if ((pathname === '/' || pathname === '/index.html') && isStaticRead) {
        return serveFile(res, path.join(publicDir, 'index.html'), htmlHeaders, method);
      }

      if (['/chinh-sach', '/chinh-sach/', '/dieu-khoan', '/bao-mat'].includes(pathname) && isStaticRead) {
        return serveFile(res, path.join(publicDir, 'legal.html'), htmlHeaders, method);
      }

      if (pathname.startsWith('/p/') && isStaticRead) {
        return serveFile(res, path.join(publicDir, 'review.html'), noindexHeaders, method);
      }

      if ((pathname === '/admin' || pathname === '/admin/') && isStaticRead) {
        return serveFile(res, path.join(publicDir, 'admin.html'), noindexHeaders, method);
      }

      if (isStaticRead) {
        const target = safeResolve(publicDir, pathname.slice(1));
        if (target && fs.existsSync(target) && fs.statSync(target).isFile()) {
          let headers: http.OutgoingHttpHeaders = path.extname(target) === '.html'
            ? htmlHeaders : { 'X-Content-Type-Options': 'nosniff' };
          if (pathname === '/admin.html' || pathname === '/review.html') {
            headers = noindexHeaders;
          }
          if (/^\/dist\/shared-[A-Za-z0-9_-]{8}\.js$/.test(pathname)) {
            headers['Cache-Control'] = 'public, max-age=31536000, immutable';
          }
          return serveFile(res, target, headers, method);
        }
      }

      sendError(res, 404, 'Không tìm thấy tài nguyên');
    } catch (err) {
      const explicit = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number'
        && Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode <= 599;
      const status = explicit ? Number(err.statusCode) : 500;
      if (status >= 500) {
        const safeError = new Error('HTTP request failed');
        if (err instanceof Error && err.stack) {
          safeError.stack = [safeError.message, ...err.stack.split('\n').filter(line => /^\s+at /.test(line))].join('\n');
        }
        console.error('[ChốtMẫu HTTP]', status, req.method, safeError.stack);
        sentry.captureException(safeError, { method: req.method, statusCode: status }).catch(() => {});
      }
      const clientMessage = explicit ? err.message : 'Đã xảy ra lỗi hệ thống, vui lòng thử lại sau';
      const code = !explicit ? 'INTERNAL_ERROR'
        : ('code' in err && typeof err.code === 'string' ? err.code : undefined);
      sendError(res, status, clientMessage, code);
    }
  });

  return { server, db, store, uploadsDir, adminKey: resolvedAdminKey };
}

if (process.argv[1] === __filename) {
  const rootEnvPath = path.resolve(rootDir, '.env');
  if (fs.existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(rootEnvPath);
  }
  const bootSentry = createSentryReporter();
  process.on('uncaughtException', (err) => {
    bootSentry.captureException(err, { pathname: 'uncaughtException', statusCode: 500 }).catch(() => {});
  });
  process.on('unhandledRejection', (reason) => {
    bootSentry.captureException(reason, { pathname: 'unhandledRejection', statusCode: 500 }).catch(() => {});
  });
  const port = Number(process.env.PORT || 3456);
  const resolvedDataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(rootDir, 'data');
  const { server, db, store } = createApp({ dataDir: resolvedDataDir });
  server.listen(port, process.env.HOST || '0.0.0.0', () => {
    console.log(`ChốtMẫu server đang chạy tại http://localhost:${port}`);
    console.log(`Cổng Admin công ty: http://localhost:${port}/admin (Admin Key đọc từ biến môi trường ADMIN_KEY hoặc data/.admin_key)`);
  });
  const orphanTimer = setInterval(() => {
    try { store.cleanupOrphanUploads(24 * 3600 * 1000); } catch {}
  }, 12 * 3600 * 1000);
  orphanTimer.unref();

  let maintenanceRunning = false;
  let lastDailyAlertAt = 0;
  const runScheduledMaintenance = async () => {
    if (maintenanceRunning) return;
    maintenanceRunning = true;
    try {
      try { store.pruneExpiredSessions(); } catch {}
      try {
        const latestBackup = listBackups(resolvedDataDir)[0];
        const latestMs = latestBackup ? Date.parse(latestBackup.created_at) : 0;
        if (!latestBackup || !Number.isFinite(latestMs) || (Date.now() - latestMs) >= 24 * 3600 * 1000) {
          await runBackupSnapshot(resolvedDataDir, { maxKeep: Number(process.env.BACKUP_RETENTION || 5) });
        }
      } catch (err) {
        console.error('[ChốtMẫu Backup Error]', err);
        store.sendTelegramNotification(`[ChốtMẫu Ops CẢNH BÁO] Tự động backup thất bại: ${err instanceof Error ? err.message : String(err)}`).catch(() => {});
      }
      if (Date.now() - lastDailyAlertAt >= 24 * 3600 * 1000) {
        lastDailyAlertAt = Date.now();
        try {
          const disk = store._getDiskStats(resolvedDataDir);
          if (disk.freePct !== null && disk.freePct < 15) {
            store.sendTelegramNotification(`[ChốtMẫu Ops CẢNH BÁO] Ổ đĩa dữ liệu chỉ còn ${disk.freePct}% trống!`).catch(() => {});
          }
          const expiring = store.getExpiringProWorkspaces(5);
          if (expiring.length > 0) {
            const listText = expiring.map((w) => `• ${w.name} (${w.phone || w.owner_email}) — còn ${w.days_remaining} ngày`).join('\n');
            store.sendTelegramNotification(`[ChốtMẫu CS] Xưởng Pro sắp hết hạn (≤5 ngày):\n${listText}`).catch(() => {});
          }
        } catch {}
      }
    } finally {
      maintenanceRunning = false;
    }
  };
  const bootMaintenanceTimer = setTimeout(() => { void runScheduledMaintenance(); }, 3_000);
  bootMaintenanceTimer.unref();
  const maintenanceTimer = setInterval(() => { void runScheduledMaintenance(); }, 3600 * 1000);
  maintenanceTimer.unref();

  const shutdown = () => {
    clearInterval(orphanTimer);
    clearTimeout(bootMaintenanceTimer);
    clearInterval(maintenanceTimer);
    server.close(() => {
      try { db.close(); } catch {}
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
