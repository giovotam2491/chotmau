import { createAdminAuth } from './admin-auth.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.js';
import { ChotMauStore } from './store.js';
import { runBackupSnapshot } from './backup.js';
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
};

const MEDIA_SEC_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'private, no-store',
};

const HTML_SEC_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://img.vietqr.io",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function sendJson(res, status, data, extraHeaders = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
}

function sendError(res, status, message, code) {
  sendJson(res, status, { error: message, ...(code ? { code } : {}) });
}

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Dữ liệu tải lên vượt quá giới hạn cho phép'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function streamUploadToFile(req, destPath, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const ws = fs.createWriteStream(destPath);

    const fail = (err) => {
      if (settled) return;
      settled = true;
      ws.destroy();
      fs.rmSync(destPath, { force: true });
      reject(err);
    };

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        fail(new Error('File tải lên vượt quá giới hạn 25MB'));
        return;
      }
      ws.write(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      ws.end(() => {
        if (settled) return;
        settled = true;
        resolve(size);
      });
    });

    req.on('error', fail);
    ws.on('error', fail);
  });
}

async function readJsonBody(req) {
  const buf = await readRawBody(req, 1_000_000);
  if (buf.length === 0) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new Error('Dữ liệu JSON không hợp lệ');
  }
}

function validateUploadedFile(ext, filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    if (stat.size === 0) throw new Error('File ảnh rỗng');

    if (ext === '.svg') {
      if (stat.size > 2 * 1024 * 1024) throw new Error('File SVG tối đa 2MB');
      const text = fs.readFileSync(filePath, 'utf8');
      if (!/<svg[\s>]/i.test(text)) throw new Error('File SVG không hợp lệ');
      if (/<script[\s>/]|<foreignObject[\s>/]|javascript\s*:|(?:^|[\s/"'>])on[a-z]+\s*=/i.test(text)) {
        throw new Error('File SVG chứa mã nhúng không được phép');
      }
      return;
    }

    const head = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, head, 0, 16, 0);
    if (ext === '.png') {
      const ok = stat.size >= 24
        && bytesRead >= 12
        && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47
        && head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a;
      if (!ok) throw new Error('File PNG không hợp lệ');
      return;
    }
    if (ext === '.jpg') {
      const ok = bytesRead >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      if (!ok) throw new Error('File JPG không hợp lệ');
      return;
    }
    if (ext === '.gif') {
      if (bytesRead < 4 || head.subarray(0, 4).toString('ascii') !== 'GIF8') throw new Error('File GIF không hợp lệ');
      return;
    }
    if (ext === '.webp') {
      const riff = head.subarray(0, 4).toString('ascii');
      const webp = head.subarray(8, 12).toString('ascii');
      if (bytesRead < 12 || riff !== 'RIFF' || webp !== 'WEBP') throw new Error('File WebP không hợp lệ');
    }
  } finally {
    fs.closeSync(fd);
  }
}

function serveFile(res, filePath, extraHeaders = {}, method = 'GET') {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    });
    res.end(method === 'HEAD' ? undefined : content);
  });
}

function safeResolve(baseDir, reqPath) {
  const clean = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const resolved = path.resolve(baseDir, '.' + path.sep + clean);
  if (!resolved.startsWith(path.resolve(baseDir))) return null;
  return resolved;
}

function loadOrCreateSecret(dataDir) {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const secretPath = path.join(dataDir, '.secret');
  if (fs.existsSync(secretPath)) {
    return fs.readFileSync(secretPath, 'utf8').trim();
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath, secret, { encoding: 'utf8', mode: 0o600 });
  return secret;
}

function getClientIp(req) {
  if (process.env.TRUST_PROXY === '1') {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return req.socket?.remoteAddress || 'unknown';
}

function loadOrCreateAdminKey(dataDir, overrideKey = '') {
  if (overrideKey) return String(overrideKey).trim();
  if (process.env.ADMIN_KEY) return String(process.env.ADMIN_KEY).trim();
  const keyPath = path.join(dataDir, '.admin_key');
  if (fs.existsSync(keyPath)) {
    return fs.readFileSync(keyPath, 'utf8').trim();
  }
  const key = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(keyPath, key, { encoding: 'utf8', mode: 0o600 });
  return key;
}

function verifySecretConstantTime(candidate, expected) {
  const a = Buffer.from(String(candidate || ''), 'utf8');
  const b = Buffer.from(String(expected || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sendCsv(res, filename, headers, rows) {
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const buf = Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
  });
  res.end(buf);
}

export function createApp({
  dataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(__dirname, '..', 'data'),
  publicDir = path.resolve(__dirname, '..', 'public'),
  adminKey = '',
} = {}) {
  const { db, uploadsDir } = createDatabase(dataDir);
  const store = new ChotMauStore(db, uploadsDir);
  const pinSecret = loadOrCreateSecret(dataDir);
  const resolvedAdminKey = loadOrCreateAdminKey(dataDir, adminKey);
  const sentry = createSentryReporter();

  const authLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 40 });
  const shareLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 120 });
  const shareWriteLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30 });
  const uploadLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 60 });

  const adminAuth = createAdminAuth(db);

  function requireAdmin(req, res) {
    if (!adminAuth.session(req)) {
      sendError(res, 401, 'Vui lòng đăng nhập tài khoản quản trị', 'ADMIN_UNAUTHORIZED');
      return false;
    }
    return true;
  }

  function getSessionContext(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE] || '';
    const workspace = store.getWorkspaceBySession(token);
    return { token, workspace, cookies };
  }

  function requireWorkspace(req, res) {
    const { workspace } = getSessionContext(req);
    if (!workspace) {
      sendError(res, 401, 'Vui lòng đăng nhập tài khoản xưởng để tiếp tục', 'UNAUTHORIZED');
      return null;
    }
    return workspace;
  }

  function getUnlockedProjectId(req, shareToken) {
    const cookies = parseCookies(req.headers.cookie);
    const raw = cookies[`chotmau_pin_${shareToken}`];
    if (!raw) return null;
    return verifyHmacValue(raw, pinSecret);
  }

  function isRequestHttps(req) {
    if (req.socket?.encrypted) return true;
    if (process.env.TRUST_PROXY === '1') {
      return String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
    }
    return false;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;
      const method = req.method || 'GET';
      const clientIp = getClientIp(req);
      const isHttps = isRequestHttps(req);

      // --- Health ---
      if (pathname === '/api/health' && method === 'GET') {
        db.prepare('SELECT 1').get();
        return sendJson(res, 200, { ok: true, service: 'chotmau-mvp' });
      }

      // --- Auth Routes ---
      if (pathname === '/api/auth/me' && method === 'GET') {
        const { workspace } = getSessionContext(req);
        return sendJson(res, 200, { workspace });
      }

      if (pathname === '/api/auth/register' && method === 'POST') {
        if (!authLimiter(`reg:${clientIp}`)) return sendError(res, 429, 'Thao tác quá nhanh, vui lòng thử lại sau ít phút');
        const body = await readJsonBody(req);
        const { workspace, sessionToken } = store.registerWorkspace(body);
        store.sendTelegramNotification(
          `[ChốtMẫu] Xưởng mới đăng ký:\n• Tên: ${workspace.name}\n• SĐT: ${workspace.phone || 'Chưa nhập'}\n• Email: ${workspace.owner_email}`
        ).catch(() => {});
        return sendJson(res, 201, { workspace, billing: store.getPublicBillingConfig() }, { 'Set-Cookie': buildSessionCookie(sessionToken, 7 * 24 * 3600, isHttps) });
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        if (!authLimiter(`login:${clientIp}`)) return sendError(res, 429, 'Thử đăng nhập quá nhiều lần, vui lòng đợi ít phút');
        const body = await readJsonBody(req);
        const { workspace, sessionToken } = store.loginWorkspace(body);
        return sendJson(res, 200, { workspace }, { 'Set-Cookie': buildSessionCookie(sessionToken, 7 * 24 * 3600, isHttps) });
      }

      if (pathname === '/api/auth/demo' && method === 'POST') {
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
        const { imagePaths } = store.deleteWorkspaceAccount(ws, body);
        for (const p of imagePaths) {
          const fname = path.posix.basename(p || '');
          if (fname && !fname.startsWith('demo-')) {
            const target = safeResolve(uploadsDir, fname);
            if (target && fs.existsSync(target)) {
              fs.unlinkSync(target);
            }
          }
        }
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie(isHttps) });
      }

      // --- Public Client Share Routes ---
      if (pathname.startsWith('/api/share/')) {
        if (!shareLimiter(`share:${clientIp}`)) {
          return sendError(res, 429, 'Quá nhiều yêu cầu, vui lòng thử lại sau');
        }
      }

      const unlockMatch = pathname.match(/^\/api\/share\/([^/]+)\/unlock$/);
      if (unlockMatch && method === 'POST') {
        const token = decodeURIComponent(unlockMatch[1]);
        if (!authLimiter(`pin:${clientIp}:${token}`)) {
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
          body.versionId,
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
        store.notifyWorkspaceTelegramByToken(
          token,
          `[ChốtMẫu] Khách báo ĐÃ CHUYỂN KHOẢN CỌC!\n• Đơn: ${project.title}\n• Số tiền: ${Number(project.deposit_amount || 0).toLocaleString('vi-VN')}đ\n• Ghi chú: ${body.note || '(Không)'}`
        ).catch(() => {});
        return sendJson(res, 200, { project });
      }

      // --- Authenticated & Token-Protected Media Routes (GET + HEAD) ---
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

      // --- Protected Studio & Members Routes ---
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
        return sendJson(res, 200, { billing: store.getPublicBillingConfig() });
      }

      if (pathname === '/api/billing/request-upgrade' && method === 'POST') {
        const ws = requireWorkspace(req, res);
        if (!ws) return;
        const body = await readJsonBody(req);
        const resData = store.requestUpgrade(ws, body);
        store.sendTelegramNotification(
          `[ChốtMẫu] Yêu cầu nâng cấp Pro (${resData.term.toUpperCase()} — ${Number(resData.amount || 0).toLocaleString('vi-VN')}đ)!\n• Xưởng: ${resData.workspace.name}\n• Zalo: ${body.contactPhone || resData.workspace.phone || 'Chưa nhập'}\n• Nội dung CK: ${resData.transferCode}\n• Ghi chú: ${body.note || '(Không)'}`
        ).catch(() => {});
        return sendJson(res, 200, resData);
      }

      // --- Company Super Admin Routes ---
      if (pathname === '/api/admin/me' && method === 'GET') {
        return sendJson(res, 200, { authenticated: Boolean(adminAuth.session(req)), configured: adminAuth.configured() });
      }
      if (['/api/admin/setup', '/api/admin/enroll', '/api/admin/login'].includes(pathname) && method === 'POST') {
        if (!authLimiter(`admin:${clientIp}`)) return sendError(res, 429, 'Vui lòng đợi ít phút rồi thử lại.');
        const body = await readJsonBody(req);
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
        if (!requireAdmin(req, res)) return;
        const current = adminAuth.session(req).id;
        if (method === 'GET') {
          const sessions = db.prepare('SELECT id, device, created, expires FROM admin_sessions WHERE expires>? ORDER BY created DESC').all(Date.now());
          return sendJson(res, 200, { sessions, current });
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
        if (!requireAdmin(req, res)) return;
        const workspaceId = decodeURIComponent(adminSubMatch[1]);
        const body = await readJsonBody(req);
        const workspace = store.updateWorkspaceSubscription(workspaceId, { ...body, actor: adminAuth.session(req).username });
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
        const dash = store.getAdminDashboard();
        return sendCsv(
          res,
          `chotmau-transactions-${new Date().toISOString().slice(0, 10)}.csv`,
          ['Mã GD', 'Xưởng', 'Email', 'Kỳ hạn', 'Số tiền (VND)', 'Số ngày', 'Mã CK', 'Mã giao dịch ngân hàng', 'Người duyệt', 'Ghi chú', 'Thời gian'],
          dash.billingTransactions.map((t) => [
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
        const filename = `art-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
        const destPath = path.join(uploadsDir, filename);
        try {
          await streamUploadToFile(req, destPath, 25 * 1024 * 1024);
          validateUploadedFile(ext, destPath);
          return sendJson(res, 201, { imagePath: `/uploads/${filename}` });
        } catch (uploadErr) {
          fs.rmSync(destPath, { force: true });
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
          if (!ws.is_demo) {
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

      // --- Public Static Pages (Note: /uploads/ is intentionally NOT public!) ---
      const isStaticRead = method === 'GET' || method === 'HEAD';
      const htmlHeaders = isHttps
        ? { ...HTML_SEC_HEADERS, 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' }
        : HTML_SEC_HEADERS;
      if ((pathname === '/' || pathname === '/index.html') && isStaticRead) {
        return serveFile(res, path.join(publicDir, 'index.html'), htmlHeaders, method);
      }

      if (pathname.startsWith('/p/') && isStaticRead) {
        return serveFile(res, path.join(publicDir, 'review.html'), htmlHeaders, method);
      }

      if ((pathname === '/admin' || pathname === '/admin/') && isStaticRead) {
        return serveFile(res, path.join(publicDir, 'admin.html'), htmlHeaders, method);
      }

      if (isStaticRead) {
        const target = safeResolve(publicDir, pathname.slice(1));
        if (target && fs.existsSync(target) && fs.statSync(target).isFile()) {
          return serveFile(res, target, { 'X-Content-Type-Options': 'nosniff' }, method);
        }
      }

      sendError(res, 404, 'Không tìm thấy tài nguyên');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Lỗi hệ thống';
      const status = err?.statusCode
        || (message.includes('không tìm thấy') || message.includes('Không tìm thấy') ? 404 : 400);
      if (status >= 500) {
        sentry.captureException(err, { method, pathname, statusCode: status }).catch(() => {});
      }
      sendError(res, status, message, err?.code);
    }
  });

  return { server, db, store, uploadsDir, adminKey: resolvedAdminKey };
}

if (process.argv[1] === __filename) {
  const rootEnvPath = path.resolve(__dirname, '..', '.env');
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
    : path.resolve(__dirname, '..', 'data');
  const { server, db, store } = createApp({ dataDir: resolvedDataDir });
  server.listen(port, process.env.HOST || '0.0.0.0', () => {
    console.log(`ChốtMẫu server đang chạy tại http://localhost:${port}`);
    console.log(`Cổng Admin công ty: http://localhost:${port}/admin (Admin Key đọc từ biến môi trường ADMIN_KEY hoặc data/.admin_key)`);
  });
  const orphanTimer = setInterval(() => {
    try { store.cleanupOrphanUploads(24 * 3600 * 1000); } catch {}
  }, 12 * 3600 * 1000);
  orphanTimer.unref();

  const dailyOpsTimer = setInterval(async () => {
    try {
      await runBackupSnapshot(resolvedDataDir, { maxKeep: Number(process.env.BACKUP_RETENTION || 5) });
    } catch (err) {
      store.sendTelegramNotification(`[ChốtMẫu Ops CẢNH BÁO] Tự động backup thất bại: ${err instanceof Error ? err.message : String(err)}`).catch(() => {});
    }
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
  }, 24 * 3600 * 1000);
  dailyOpsTimer.unref();

  const shutdown = () => {
    clearInterval(orphanTimer);
    clearInterval(dailyOpsTimer);
    server.close(() => {
      try { db.close(); } catch {}
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
