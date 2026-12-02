import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { hashPassword, needsPasswordRehash, verifyPassword } from './auth.js';
import { listBackups } from './backup.js';
import { resetDemoWorkspace } from './db.js';

export const FREE_PLAN_LIMIT = 5;
export const FREE_STORAGE_LIMIT_BYTES = 100 * 1024 * 1024;
export const MAX_PAGES_PER_VERSION = 20;
export const MAX_ACTIVE_MEMBERS = 20;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function validateSignaturePng(signatureData) {
  if (typeof signatureData !== 'string' || !signatureData.startsWith('data:image/png;base64,')) {
    throw new Error('Vui lòng ký tay xác nhận vào khung chữ ký trước khi chốt duyệt in');
  }
  const b64 = signatureData.slice('data:image/png;base64,'.length);
  if (!b64 || b64.length > 350_000) {
    throw new Error('Dữ liệu chữ ký không hợp lệ hoặc quá lớn');
  }
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 60 || buf.length >= 250_000) {
    throw new Error('Chữ ký xác nhận không hợp lệ hoặc bị trống');
  }
  if (!buf.subarray(0, 8).equals(PNG_MAGIC) || buf.subarray(12, 16).toString('ascii') !== 'IHDR') {
    throw new Error('Ảnh chữ ký không đúng định dạng PNG hợp lệ');
  }
}

function pinCookiePayload(project) {
  if (!project?.pin_hash) return project?.id || '';
  const digest = crypto.createHash('sha256').update(project.pin_hash).digest('hex').slice(0, 16);
  return `${project.id}:${digest}`;
}

function isPinUnlocked(project, unlockedValue) {
  if (!project?.pin_hash) return true;
  return Boolean(unlockedValue && unlockedValue === pinCookiePayload(project));
}

function nowIso() {
  return new Date().toISOString();
}

function uid(prefix = '') {
  return `${prefix}${crypto.randomBytes(6).toString('hex')}`;
}

function generateShareToken() {
  return crypto.randomBytes(6).toString('hex');
}

function generateVerificationCode() {
  return `CM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function slugify(text) {
  return String(text || 'xuong')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24) || 'xuong';
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('84') && digits.length >= 11) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

function assertValidImagePath(imagePath) {
  const clean = String(imagePath || '').trim();
  if (!/^\/uploads\/[a-zA-Z0-9._-]+$/.test(clean)) {
    throw new Error('Đường dẫn ảnh mẫu không hợp lệ');
  }
  return clean;
}

function normalizePages({ pages, imagePath }) {
  const list = Array.isArray(pages) && pages.length > 0
    ? pages
    : imagePath
      ? [{ imagePath, label: 'Trang 1' }]
      : [];

  if (list.length === 0) {
    throw new Error('Vui lòng tải lên ít nhất 1 ảnh hoặc trang PDF mẫu');
  }
  if (list.length > MAX_PAGES_PER_VERSION) {
    throw new Error(`Mỗi phiên bản chỉ hỗ trợ tối đa ${MAX_PAGES_PER_VERSION} trang / mặt in`);
  }

  return list.map((p, idx) => ({
    imagePath: assertValidImagePath(p.imagePath),
    label: String(p.label || `Trang ${idx + 1}`).trim().slice(0, 60) || `Trang ${idx + 1}`,
    pageNumber: idx + 1,
  }));
}

function validatePinOrEmpty(pin) {
  const clean = String(pin || '').trim();
  if (!clean) return '';
  if (!/^\d{4}$/.test(clean)) {
    throw new Error('Mã PIN bảo vệ link phải gồm đúng 4 chữ số');
  }
  return hashPassword(clean);
}

function mediaUrlFor(mode, key, imagePath) {
  const filename = path.posix.basename(imagePath || '');
  if (!filename) return '';
  return mode === 'studio'
    ? `/api/media/studio/${encodeURIComponent(key)}/${encodeURIComponent(filename)}`
    : `/api/media/share/${encodeURIComponent(key)}/${encodeURIComponent(filename)}`;
}

function forbiddenError(msg = 'Chỉ chủ xưởng mới có quyền thực hiện thao tác này') {
  const err = new Error(msg);
  err.statusCode = 403;
  err.code = 'FORBIDDEN';
  return err;
}

function canViewFinanceRole(role) {
  return role === 'owner' || role === 'accountant';
}

function isClosedProjectStatus(status) {
  return status === 'approved' || status === 'completed' || status === 'cancelled';
}

export class ChotMauStore {
  constructor(db, uploadsDir = '') {
    this.db = db;
    this.uploadsDir = uploadsDir;
  }

  _tx(fn) {
    this.db.exec('BEGIN IMMEDIATE;');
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

  _effectivePlan(ws) {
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

  _sanitizeWorkspace(ws, member = null) {
    if (!ws) return null;
    const countRow = this.db
      .prepare("SELECT COUNT(*) AS count FROM projects WHERE workspace_id = ? AND status <> 'cancelled'")
      .get(ws.id);
    const pendingUpgrade = this.db
      .prepare("SELECT * FROM upgrade_requests WHERE workspace_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1")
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

  _createSession(workspaceId, memberId = '') {
    const token = crypto.randomBytes(24).toString('hex');
    const created = nowIso();
    const expires = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    this.db
      .prepare('INSERT INTO sessions (token, workspace_id, member_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(token, workspaceId, memberId, created, expires);
    return token;
  }

  registerWorkspace({ name, phone = '', email = '', password }) {
    const cleanName = String(name || '').trim();
    const rawPhone = String(phone || '').trim();
    const normPhone = normalizePhone(rawPhone);
    let cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');

    if (!cleanName) throw new Error('Vui lòng nhập tên xưởng / đơn vị');
    if (!cleanEmail && normPhone.length >= 9) {
      cleanEmail = `${normPhone}@zalo.chotmau.local`;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Vui lòng nhập Số Zalo / SĐT (≥9 số) hoặc Email hợp lệ');
    }
    if (cleanPassword.length < 6) throw new Error('Mật khẩu phải có ít nhất 6 ký tự');

    const existsWs = this.db.prepare('SELECT id FROM workspaces WHERE owner_email = ?').get(cleanEmail);
    const existsMem = this.db.prepare('SELECT id FROM workspace_members WHERE email = ?').get(cleanEmail);
    if (existsWs || existsMem) throw new Error('Số Zalo hoặc Email này đã được đăng ký trước đó');

    const wsId = uid('ws_');
    const memId = uid('mem_');
    const slug = `${slugify(cleanName)}-${crypto.randomBytes(2).toString('hex')}`;
    const ts = nowIso();
    const pwHash = hashPassword(cleanPassword);
    const storedPhone = rawPhone || normPhone;

    return this._tx(() => {
      this.db
        .prepare(`
          INSERT INTO workspaces (id, name, phone, tagline, owner_email, password_hash, plan, slug, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 'free', ?, ?)
        `)
        .run(
          wsId,
          cleanName,
          storedPhone,
          'Thiết kế • In ấn • Thi công chuyên nghiệp',
          cleanEmail,
          pwHash,
          slug,
          ts
        );

      this.db
        .prepare(`
          INSERT INTO workspace_members (id, workspace_id, name, email, password_hash, role, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, 'owner', 1, ?)
        `)
        .run(memId, wsId, `${cleanName} (Chủ xưởng)`, cleanEmail, pwHash, ts);

      const sessionToken = this._createSession(wsId, memId);
      const ws = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(wsId);
      const member = this.db.prepare('SELECT * FROM workspace_members WHERE id = ?').get(memId);
      return { workspace: this._sanitizeWorkspace(ws, member), sessionToken };
    });
  }

  loginWorkspace({ identifier = '', email = '', password }) {
    const rawIdent = String(identifier || email || '').trim();
    const cleanIdent = rawIdent.toLowerCase();
    const normPhone = normalizePhone(rawIdent);
    const syntheticEmail = normPhone.length >= 9 ? `${normPhone}@zalo.chotmau.local` : '';
    const cleanPassword = String(password || '');

    let member = this.db.prepare('SELECT * FROM workspace_members WHERE email = ?').get(cleanIdent);
    if (!member && syntheticEmail) {
      member = this.db.prepare('SELECT * FROM workspace_members WHERE email = ?').get(syntheticEmail);
    }
    if (!member && normPhone.length >= 9) {
      const matchedWs = this.db
        .prepare("SELECT id FROM workspaces WHERE REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '.', '') = ? ORDER BY created_at DESC LIMIT 1")
        .get(normPhone);
      if (matchedWs) {
        member = this.db
          .prepare("SELECT * FROM workspace_members WHERE workspace_id = ? AND role = 'owner' LIMIT 1")
          .get(matchedWs.id);
      }
    }

    if (member) {
      if (!member.is_active) {
        throw new Error('Tài khoản nhân viên này đã bị tạm khóa');
      }
      if (!verifyPassword(cleanPassword, member.password_hash)) {
        throw new Error('Số Zalo / Email hoặc mật khẩu không đúng');
      }
      if (needsPasswordRehash(member.password_hash)) {
        try {
          this.db.prepare('UPDATE workspace_members SET password_hash = ? WHERE id = ?').run(hashPassword(cleanPassword), member.id);
        } catch {}
      }
      const ws = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(member.workspace_id);
      if (!ws) throw new Error('Không tìm thấy xưởng');
      if (ws.is_suspended && ws.id !== 'ws_default') {
        throw forbiddenError('Tài khoản xưởng đang bị tạm khóa vận hành. Vui lòng liên hệ hỗ trợ.');
      }
      const sessionToken = this._createSession(ws.id, member.id);
      return { workspace: this._sanitizeWorkspace(ws, member), sessionToken };
    }

    const ws = this.db.prepare('SELECT * FROM workspaces WHERE owner_email = ?').get(cleanIdent);
    if (!ws || !verifyPassword(cleanPassword, ws.password_hash)) {
      throw new Error('Số Zalo / Email hoặc mật khẩu không đúng');
    }
    if (needsPasswordRehash(ws.password_hash)) {
      try {
        this.db.prepare('UPDATE workspaces SET password_hash = ? WHERE id = ?').run(hashPassword(cleanPassword), ws.id);
      } catch {}
    }
    if (ws.is_suspended && ws.id !== 'ws_default') {
      throw forbiddenError('Tài khoản xưởng đang bị tạm khóa vận hành. Vui lòng liên hệ hỗ trợ.');
    }
    const sessionToken = this._createSession(ws.id, '');
    return { workspace: this._sanitizeWorkspace(ws, null), sessionToken };
  }

  loginDemo() {
    const demoP1 = this.db.prepare("SELECT status FROM projects WHERE id = 'prj_demo1'").get();
    const demoP2 = this.db.prepare("SELECT status FROM projects WHERE id = 'prj_demo2'").get();
    const demoCount = this.db.prepare("SELECT COUNT(*) AS c FROM projects WHERE workspace_id = 'ws_default'").get();
    const demoStaff = this.db.prepare("SELECT is_active FROM workspace_members WHERE id = 'mem_demo_staff'").get();
    const demoOwner = this.db.prepare("SELECT is_active FROM workspace_members WHERE id = 'mem_demo_owner'").get();
    const needsReset =
      !demoP1
      || demoP1.status !== 'pending_review'
      || !demoP2
      || (demoCount?.c || 0) !== 2
      || !demoStaff?.is_active
      || !demoOwner?.is_active;
    if (needsReset && this.uploadsDir) {
      resetDemoWorkspace(this.db, this.uploadsDir);
    }
    const ws = this.db.prepare("SELECT * FROM workspaces WHERE id = 'ws_default'").get()
      || this.db.prepare('SELECT * FROM workspaces LIMIT 1').get();
    if (!ws) throw new Error('Không tìm thấy tài khoản demo');
    const ownerMem = this.db
      .prepare("SELECT * FROM workspace_members WHERE workspace_id = ? AND role = 'owner' LIMIT 1")
      .get(ws.id);
    const sessionToken = this._createSession(ws.id, ownerMem?.id || '');
    return { workspace: this._sanitizeWorkspace(ws, ownerMem || null), sessionToken };
  }

  resetDemo() {
    if (!this.uploadsDir) throw new Error('Không hỗ trợ reset');
    resetDemoWorkspace(this.db, this.uploadsDir);
    const ws = this.db.prepare("SELECT * FROM workspaces WHERE id = 'ws_default'").get();
    const ownerMem = this.db
      .prepare("SELECT * FROM workspace_members WHERE workspace_id = ? AND role = 'owner' LIMIT 1")
      .get(ws.id);
    return this._sanitizeWorkspace(ws, ownerMem || null);
  }

  getWorkspaceBySession(token) {
    if (!token) return null;
    const session = this.db
      .prepare('SELECT * FROM sessions WHERE token = ? AND expires_at > ?')
      .get(token, nowIso());
    if (!session) return null;

    const ws = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(session.workspace_id);
    if (!ws) return null;
    if (ws.is_suspended && ws.id !== 'ws_default') return null;

    let member = null;
    if (session.member_id) {
      member = this.db.prepare('SELECT * FROM workspace_members WHERE id = ?').get(session.member_id);
      if (!member || !member.is_active) return null;
    }

    return this._sanitizeWorkspace(ws, member);
  }

  logoutSession(token) {
    if (!token) return;
    this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }

  changePassword(workspace, currentToken, { currentPassword, newPassword }) {
    if (workspace.is_demo) {
      throw new Error('Không thể đổi mật khẩu tài khoản Demo dùng chung');
    }
    const next = String(newPassword || '');
    if (next.length < 6) throw new Error('Mật khẩu mới phải có ít nhất 6 ký tự');

    const memId = workspace.current_member?.id;
    if (memId) {
      const mem = this.db.prepare('SELECT * FROM workspace_members WHERE id = ?').get(memId);
      if (!mem || !verifyPassword(String(currentPassword || ''), mem.password_hash)) {
        throw new Error('Mật khẩu hiện tại không đúng');
      }
      const nextHash = hashPassword(next);
      return this._tx(() => {
        this.db.prepare('UPDATE workspace_members SET password_hash = ? WHERE id = ?').run(nextHash, memId);
        if (mem.role === 'owner') {
          this.db.prepare('UPDATE workspaces SET password_hash = ? WHERE id = ?').run(nextHash, workspace.id);
        }
        // Only invalidate sessions of THIS member (issue a fresh cookie), leaving other staff logged in
        this.db.prepare('DELETE FROM sessions WHERE member_id = ?').run(memId);
        const sessionToken = this._createSession(workspace.id, memId);
        return { sessionToken };
      });
    }

    const ws = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    if (!ws || !verifyPassword(String(currentPassword || ''), ws.password_hash)) {
      throw new Error('Mật khẩu hiện tại không đúng');
    }
    return this._tx(() => {
      this.db.prepare('UPDATE workspaces SET password_hash = ? WHERE id = ?').run(hashPassword(next), workspace.id);
      this.db.prepare("DELETE FROM sessions WHERE workspace_id = ? AND member_id = ''").run(workspace.id);
      const sessionToken = this._createSession(workspace.id, '');
      return { sessionToken };
    });
  }

  deleteWorkspaceAccount(workspace, { password }) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới có quyền xóa tài khoản xưởng');
    }
    if (workspace.is_demo) {
      throw new Error('Không thể xóa tài khoản Demo dùng chung');
    }
    const ws = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    if (!ws || !verifyPassword(String(password || ''), ws.password_hash)) {
      throw new Error('Mật khẩu xác nhận không đúng');
    }

    const files = this.db
      .prepare(`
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
      `)
      .all(workspace.id, workspace.id)
      .map((r) => r.image_path);

    this.db.prepare('DELETE FROM workspaces WHERE id = ?').run(workspace.id);
    return { imagePaths: files };
  }

  listMembers(workspace) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được xem danh sách nhân viên');
    }
    return this.db
      .prepare('SELECT id, name, email, role, is_active, created_at FROM workspace_members WHERE workspace_id = ? ORDER BY created_at ASC')
      .all(workspace.id)
      .map((m) => ({ ...m, is_active: Boolean(m.is_active) }));
  }

  createMember(workspace, { name, email, password, role = 'staff' }) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới có quyền thêm nhân viên');
    }
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    if (!cleanName) throw new Error('Vui lòng nhập tên nhân viên');
    if (!cleanEmail || !cleanEmail.includes('@')) throw new Error('Vui lòng nhập email hợp lệ');
    if (cleanPassword.length < 6) throw new Error('Mật khẩu nhân viên tối thiểu 6 ký tự');

    const existsWs = this.db.prepare('SELECT id FROM workspaces WHERE owner_email = ?').get(cleanEmail);
    const existsMem = this.db.prepare('SELECT id FROM workspace_members WHERE email = ?').get(cleanEmail);
    if (existsWs || existsMem) throw new Error('Email này đã được sử dụng');

    const count = this.db
      .prepare('SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ? AND is_active = 1')
      .get(workspace.id);
    if ((count?.count || 0) >= MAX_ACTIVE_MEMBERS) {
      throw new Error(`Mỗi xưởng hỗ trợ tối đa ${MAX_ACTIVE_MEMBERS} tài khoản đang hoạt động`);
    }

    const memId = uid('mem_');
    const cleanRole = role === 'accountant' ? 'accountant' : 'staff';
    this.db
      .prepare(`
        INSERT INTO workspace_members (id, workspace_id, name, email, password_hash, role, is_active, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?)
      `)
      .run(memId, workspace.id, cleanName, cleanEmail, hashPassword(cleanPassword), cleanRole, nowIso());

    return this.db
      .prepare('SELECT id, name, email, role, is_active, created_at FROM workspace_members WHERE id = ?')
      .get(memId);
  }

  toggleMemberActive(workspace, memberId, isActive) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được khóa/mở tài khoản nhân viên');
    }
    if (workspace.current_member?.id === memberId) {
      throw new Error('Không thể tự khóa tài khoản của chính mình');
    }
    const mem = this.db
      .prepare('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?')
      .get(memberId, workspace.id);
    if (!mem) throw new Error('Không tìm thấy nhân viên');
    if (mem.role === 'owner') {
      throw forbiddenError('Không thể khóa tài khoản chủ xưởng');
    }

    const next = isActive ? 1 : 0;
    this.db.prepare('UPDATE workspace_members SET is_active = ? WHERE id = ?').run(next, memberId);
    if (!next) {
      this.db.prepare('DELETE FROM sessions WHERE member_id = ?').run(memberId);
    }
    return { ...mem, is_active: Boolean(next) };
  }

  deleteMember(workspace, memberId) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được xóa tài khoản nhân viên');
    }
    if (workspace.current_member?.id === memberId) {
      throw new Error('Không thể tự xóa tài khoản của chính mình');
    }
    const mem = this.db
      .prepare('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?')
      .get(memberId, workspace.id);
    if (!mem) throw new Error('Không tìm thấy nhân viên');
    if (mem.role === 'owner') {
      throw forbiddenError('Không thể xóa tài khoản chủ xưởng');
    }
    this.db.prepare('DELETE FROM sessions WHERE member_id = ?').run(memberId);
    this.db.prepare('DELETE FROM workspace_members WHERE id = ? AND workspace_id = ?').run(memberId, workspace.id);
    return true;
  }

  updateWorkspace(workspace, { name, phone, tagline, bank_bin, bank_account, bank_owner, telegram_chat_id }) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được sửa thông tin xưởng & ngân hàng nhận cọc');
    }
    const ws = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    if (!ws) throw new Error('Không tìm thấy xưởng');
    const cleanName = String(name ?? ws.name).trim() || ws.name;
    const cleanPhone = String(phone ?? ws.phone).trim();
    const cleanTagline = String(tagline ?? ws.tagline).trim();
    const cleanBin = String(bank_bin ?? ws.bank_bin ?? '').trim();
    const cleanAccount = String(bank_account ?? ws.bank_account ?? '').replace(/\s+/g, '');
    const cleanOwner = String(bank_owner ?? ws.bank_owner ?? '').trim().toUpperCase();
    const cleanTgChat = String(telegram_chat_id ?? ws.telegram_chat_id ?? '').trim();

    this.db
      .prepare('UPDATE workspaces SET name = ?, phone = ?, tagline = ?, bank_bin = ?, bank_account = ?, bank_owner = ?, telegram_chat_id = ? WHERE id = ?')
      .run(cleanName, cleanPhone, cleanTagline, cleanBin, cleanAccount, cleanOwner, cleanTgChat, workspace.id);

    const updated = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    return this._sanitizeWorkspace(updated, workspace.current_member);
  }

  requestUpgrade(workspace, { contactPhone = '', note = '', term = '1m' }) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được gửi yêu cầu nâng cấp gói');
    }
    const ws = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    if (!ws) throw new Error('Không tìm thấy xưởng');

    const cleanTerm = ['1m', '6m', '1y'].includes(String(term || '').trim().toLowerCase())
      ? String(term).trim().toLowerCase()
      : '1m';
    const cfg = this.getPublicBillingConfig();
    const amount = cfg[`price_${cleanTerm}`] || cfg.price_1m || 99000;
    const transferCode = `CHOTMAU ${(ws.slug || ws.id).toUpperCase()} ${cleanTerm.toUpperCase()}`;
    const cleanPhone = String(contactPhone || ws.phone).trim();
    const cleanNote = String(note || '').trim();
    const ts = nowIso();

    const existingPending = this.db
      .prepare("SELECT id FROM upgrade_requests WHERE workspace_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1")
      .get(workspace.id);

    if (existingPending) {
      this.db
        .prepare(`
          UPDATE upgrade_requests
          SET term = ?, amount = ?, transfer_code = ?, contact_phone = ?, note = ?, updated_at = ?
          WHERE id = ?
        `)
        .run(cleanTerm, amount, transferCode, cleanPhone, cleanNote, ts, existingPending.id);
    } else {
      const reqId = uid('upg_');
      this.db
        .prepare(`
          INSERT INTO upgrade_requests (id, workspace_id, plan, term, amount, transfer_code, contact_phone, note, status, created_at, updated_at)
          VALUES (?, ?, 'pro', ?, ?, ?, ?, ?, 'pending', ?, ?)
        `)
        .run(reqId, workspace.id, cleanTerm, amount, transferCode, cleanPhone, cleanNote, ts, ts);
    }

    const updated = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    return {
      workspace: this._sanitizeWorkspace(updated, workspace.current_member),
      transferCode,
      term: cleanTerm,
      amount,
    };
  }

  listProjects(workspaceId, viewerRole = 'owner') {
    const canSeeFinance = canViewFinanceRole(viewerRole);
    const rows = this.db
      .prepare(`
        SELECT p.*,
          (SELECT COUNT(*) FROM versions v WHERE v.project_id = p.id) AS version_count,
          (SELECT MAX(v.version_number) FROM versions v WHERE v.project_id = p.id) AS latest_version_number,
          (SELECT v.image_path FROM versions v WHERE v.project_id = p.id ORDER BY v.version_number DESC LIMIT 1) AS latest_image_path,
          (SELECT COUNT(*) FROM annotations a
           JOIN versions v ON v.id = a.version_id
           WHERE v.project_id = p.id AND a.status = 'open') AS open_pin_count
        FROM projects p
        WHERE p.workspace_id = ?
        ORDER BY p.updated_at DESC
      `)
      .all(workspaceId);

    return rows.map((p) => {
      const { pin_hash, ...rest } = p;
      return {
        ...rest,
        total_amount: canSeeFinance ? p.total_amount : 0,
        deposit_amount: canSeeFinance ? p.deposit_amount : 0,
        has_pin: Boolean(pin_hash),
        watermark_enabled: Boolean(p.watermark_enabled),
        latest_image_url: mediaUrlFor('studio', p.id, p.latest_image_path),
      };
    });
  }

  getProjectDetailById(workspaceId, projectId, viewerRole = 'owner') {
    const project = this.db
      .prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
      .get(projectId, workspaceId);
    if (!project) return null;
    return this._hydrateProject(project, 'studio', viewerRole);
  }

  getProjectDetailByToken(shareToken, unlockedValue = null) {
    const project = this.db.prepare('SELECT * FROM projects WHERE share_token = ?').get(shareToken);
    if (!project) return null;

    const wsCheck = this.db.prepare('SELECT id, is_suspended FROM workspaces WHERE id = ?').get(project.workspace_id);
    if (wsCheck?.is_suspended && wsCheck.id !== 'ws_default') {
      throw forbiddenError('Xưởng cung cấp phiếu duyệt này đang tạm ngưng hoạt động');
    }

    if (!isPinUnlocked(project, unlockedValue)) {
      const wsRaw = this.db.prepare('SELECT id, name, phone, tagline FROM workspaces WHERE id = ?').get(project.workspace_id);
      return {
        lockedByPin: true,
        id: project.id,
        title: project.title,
        category: project.category,
        status: project.status,
        has_pin: true,
        workspace: wsRaw || null,
      };
    }

    return this._hydrateProject(project, 'share', 'share');
  }

  verifySharePin(shareToken, pin) {
    const project = this.db.prepare('SELECT id, share_token, pin_hash FROM projects WHERE share_token = ?').get(shareToken);
    if (!project) throw new Error('Link duyệt mẫu không tồn tại');
    if (!project.pin_hash) {
      return { projectId: project.id, shareToken: project.share_token, cookiePayload: pinCookiePayload(project) };
    }
    if (!verifyPassword(String(pin || '').trim(), project.pin_hash)) {
      const err = new Error('Mã PIN không đúng');
      err.statusCode = 403;
      throw err;
    }
    return { projectId: project.id, shareToken: project.share_token, cookiePayload: pinCookiePayload(project) };
  }

  resolveStudioMedia(workspaceId, projectId, filename) {
    const safeName = path.posix.basename(String(filename || ''));
    const project = this.db
      .prepare('SELECT id FROM projects WHERE id = ? AND workspace_id = ?')
      .get(projectId, workspaceId);
    if (!project) return null;
    const expectedPath = `/uploads/${safeName}`;
    const ver = this.db
      .prepare('SELECT id FROM versions WHERE project_id = ? AND image_path = ? LIMIT 1')
      .get(projectId, expectedPath);
    if (ver) return safeName;

    const page = this.db
      .prepare(`
        SELECT vp.id FROM version_pages vp
        JOIN versions v ON v.id = vp.version_id
        WHERE v.project_id = ? AND vp.image_path = ?
        LIMIT 1
      `)
      .get(projectId, expectedPath);
    return page ? safeName : null;
  }

  resolveShareMedia(shareToken, filename, unlockedValue = null) {
    const safeName = path.posix.basename(String(filename || ''));
    const project = this.db
      .prepare('SELECT id, pin_hash FROM projects WHERE share_token = ?')
      .get(shareToken);
    if (!project) return null;
    if (!isPinUnlocked(project, unlockedValue)) {
      const err = new Error('Vui lòng nhập mã PIN để xem mẫu');
      err.statusCode = 403;
      throw err;
    }
    const expectedPath = `/uploads/${safeName}`;
    const ver = this.db
      .prepare('SELECT id FROM versions WHERE project_id = ? AND image_path = ? LIMIT 1')
      .get(project.id, expectedPath);
    if (ver) return safeName;

    const page = this.db
      .prepare(`
        SELECT vp.id FROM version_pages vp
        JOIN versions v ON v.id = vp.version_id
        WHERE v.project_id = ? AND vp.image_path = ?
        LIMIT 1
      `)
      .get(project.id, expectedPath);
    return page ? safeName : null;
  }

  _hydrateProject(project, mode = 'studio', viewerRole = 'owner') {
    const wsRaw = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(project.workspace_id);
    const workspace = wsRaw
      ? {
          id: wsRaw.id,
          name: wsRaw.name,
          phone: wsRaw.phone,
          tagline: wsRaw.tagline,
          plan: wsRaw.plan || 'free',
          bank_bin: wsRaw.bank_bin || '',
          bank_account: wsRaw.bank_account || '',
          bank_owner: wsRaw.bank_owner || '',
        }
      : null;

    const mediaKey = mode === 'studio' ? project.id : project.share_token;
    const versions = this.db
      .prepare('SELECT * FROM versions WHERE project_id = ? ORDER BY version_number ASC')
      .all(project.id);

    const hydratedVersions = versions.map((v) => {
      const rawPages = this.db
        .prepare('SELECT * FROM version_pages WHERE version_id = ? ORDER BY page_number ASC')
        .all(v.id);
      const pages = rawPages.length > 0
        ? rawPages.map((pg) => ({
            ...pg,
            image_path: mediaUrlFor(mode, mediaKey, pg.image_path),
          }))
        : [
            {
              id: `pg_${v.id}_1`,
              version_id: v.id,
              page_number: 1,
              label: 'Trang 1',
              image_path: mediaUrlFor(mode, mediaKey, v.image_path),
            },
          ];

      const anns = this.db
        .prepare('SELECT * FROM annotations WHERE version_id = ? ORDER BY pin_number ASC')
        .all(v.id)
        .map((a) => ({
          ...a,
          page_id: a.page_id || pages[0]?.id || '',
          replies: this.db
            .prepare('SELECT * FROM annotation_replies WHERE annotation_id = ? ORDER BY created_at ASC')
            .all(a.id),
        }));

      return {
        ...v,
        image_path: pages[0]?.image_path || mediaUrlFor(mode, mediaKey, v.image_path),
        is_locked: Boolean(v.is_locked),
        pages,
        annotations: anns,
      };
    });

    const approval = this.db
      .prepare('SELECT * FROM approvals WHERE project_id = ? ORDER BY approved_at DESC LIMIT 1')
      .get(project.id) || null;

    const logs = this.db
      .prepare('SELECT * FROM audit_logs WHERE project_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(project.id);

    const { pin_hash, ...safeProject } = project;
    const hidePrice = Boolean(project.hide_price);
    const hideFinanceFromStaff = mode === 'studio' && !canViewFinanceRole(viewerRole);
    const maskedTotal = (mode === 'share' && hidePrice) || hideFinanceFromStaff ? 0 : project.total_amount;
    const maskedDeposit = hideFinanceFromStaff ? 0 : project.deposit_amount;
    const maskedApproval = approval
      ? {
          ...approval,
          total_amount: (mode === 'share' && hidePrice) || hideFinanceFromStaff ? 0 : approval.total_amount,
          deposit_amount: hideFinanceFromStaff ? 0 : approval.deposit_amount,
        }
      : null;
    return {
      ...safeProject,
      total_amount: maskedTotal,
      deposit_amount: maskedDeposit,
      hide_price: hidePrice,
      internal_note: mode === 'share' ? '' : project.internal_note || '',
      has_pin: Boolean(pin_hash),
      watermark_enabled: Boolean(project.watermark_enabled),
      lockedByPin: false,
      workspace,
      versions: hydratedVersions,
      approval: maskedApproval,
      logs,
    };
  }

  _getWorkspaceStorageBytes(workspaceId) {
    if (!this.uploadsDir || !fs.existsSync(this.uploadsDir)) return 0;
    const files = this.db.prepare(`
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

  _assertStorageQuota(ws) {
    const eff = this._effectivePlan(ws);
    if (ws.id === 'ws_default' || eff.isPro) return;
    if (this._getWorkspaceStorageBytes(ws.id) >= FREE_STORAGE_LIMIT_BYTES) {
      const err = new Error('Gói Dùng Thử đã đạt trần 100 MB dung lượng lưu trữ ảnh. Vui lòng nâng cấp Gói Pro để tải thêm.');
      err.code = 'PLAN_LIMIT_REACHED';
      err.statusCode = 402;
      throw err;
    }
  }

  _assertQuotaAvailable(ws) {
    const eff = this._effectivePlan(ws);
    if (ws.id === 'ws_default' || eff.isPro) return;
    const countRow = this.db
      .prepare("SELECT COUNT(*) AS count FROM projects WHERE workspace_id = ? AND status <> 'cancelled'")
      .get(ws.id);
    if ((countRow?.count || 0) >= FREE_PLAN_LIMIT) {
      const msg = eff.expired
        ? 'Gói Xưởng Pro đã hết hạn. Vui lòng gia hạn để tiếp tục tạo thêm đơn (các đơn cũ vẫn được bảo toàn).'
        : `Gói Dùng Thử chỉ hỗ trợ tối đa ${FREE_PLAN_LIMIT} đơn duyệt. Vui lòng nâng cấp Gói Pro để tạo thêm.`;
      const err = new Error(msg);
      err.code = 'PLAN_LIMIT_REACHED';
      err.statusCode = 402;
      throw err;
    }
    this._assertStorageQuota(ws);
  }

  _insertVersionPages(versionId, normalizedPages) {
    for (const pg of normalizedPages) {
      this.db
        .prepare('INSERT INTO version_pages (id, version_id, page_number, label, image_path) VALUES (?, ?, ?, ?, ?)')
        .run(uid('pg_'), versionId, pg.pageNumber, pg.label, pg.imagePath);
    }
  }

  createProject(workspace, {
    title,
    clientName,
    clientPhone = '',
    category = 'In ấn',
    imagePath,
    pages,
    note = '',
    depositAmount = 0,
    specSize = '',
    specMaterial = '',
    specQuantity = '',
    specFinishing = '',
    installAddress = '',
    totalAmount = 0,
    hidePrice = false,
    internalNote = '',
    dueDate = '',
    watermarkEnabled = true,
    accessPin = '',
  }) {
    if (!title?.trim()) throw new Error('Vui lòng nhập tên sản phẩm / hạng mục');
    if (!clientName?.trim()) throw new Error('Vui lòng nhập tên khách hàng');
    const normalizedPages = normalizePages({ pages, imagePath });
    const pinHash = validatePinOrEmpty(accessPin);
    const deposit = Math.max(0, Math.round(Number(depositAmount) || 0));
    const total = Math.max(0, Math.round(Number(totalAmount) || 0));
    const depositStatus = deposit > 0 ? 'pending' : 'none';
    const actor = workspace.current_member?.name || workspace.name;

    return this._tx(() => {
      const ws = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
      if (!ws) throw new Error('Không tìm thấy xưởng');
      this._assertQuotaAvailable(ws);

      const ts = nowIso();
      const projectId = uid('prj_');
      const versionId = uid('ver_');
      const shareToken = generateShareToken();

      this.db.prepare(`
        INSERT INTO projects (
          id, workspace_id, share_token, title, client_name, client_phone, category, status,
          deposit_amount, deposit_status, spec_size, spec_material, spec_quantity, spec_finishing, install_address,
          total_amount, hide_price, internal_note, due_date, watermark_enabled, pin_hash, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        projectId,
        ws.id,
        shareToken,
        title.trim(),
        clientName.trim(),
        clientPhone.trim(),
        category.trim() || 'In ấn',
        deposit,
        depositStatus,
        String(specSize || '').trim(),
        String(specMaterial || '').trim(),
        String(specQuantity || '').trim(),
        String(specFinishing || '').trim(),
        String(installAddress || '').trim(),
        total,
        hidePrice ? 1 : 0,
        String(internalNote || '').trim(),
        String(dueDate || '').trim(),
        watermarkEnabled === false ? 0 : 1,
        pinHash,
        ts,
        ts
      );

      this.db.prepare(`
        INSERT INTO versions (id, project_id, version_number, image_path, note, is_locked, created_at)
        VALUES (?, ?, 1, ?, ?, 0, ?)
      `).run(versionId, projectId, normalizedPages[0].imagePath, note.trim(), ts);
      this._insertVersionPages(versionId, normalizedPages);

      this._addLog(projectId, 'project_created', actor, `Tạo đơn duyệt "${title.trim()}" (V1 • ${normalizedPages.length} trang)`);

      return this.getProjectDetailById(workspace.id, projectId, workspace.current_member?.role);
    });
  }

  updateProject(workspace, projectId, data) {
    const actor = workspace.current_member?.name || workspace.name;
    const isOwner = workspace.current_member?.role === 'owner';
    return this._tx(() => {
      const project = this.db
        .prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new Error('Không tìm thấy dự án');
      if (isClosedProjectStatus(project.status)) {
        throw new Error('Không thể sửa đơn đã chốt duyệt, đã hoàn tất hoặc đã hủy');
      }

      const nextTotal = data.totalAmount !== undefined
        ? Math.max(0, Math.round(Number(data.totalAmount) || 0))
        : project.total_amount;
      const nextDeposit = data.depositAmount !== undefined
        ? Math.max(0, Math.round(Number(data.depositAmount) || 0))
        : project.deposit_amount;

      if (!isOwner) {
        if (nextTotal !== project.total_amount || nextDeposit !== project.deposit_amount) {
          throw forbiddenError('Chỉ chủ xưởng mới được sửa tổng giá trị hoặc số tiền đặt cọc');
        }
        if (data.clearPin || (data.accessPin && String(data.accessPin).trim())) {
          throw forbiddenError('Chỉ chủ xưởng mới được đặt hoặc gỡ mã PIN bảo vệ link');
        }
      }

      const title = String(data.title ?? project.title).trim();
      const clientName = String(data.clientName ?? project.client_name).trim();
      if (!title || !clientName) throw new Error('Tên đơn và tên khách hàng không được để trống');

      const depositStatus = nextDeposit <= 0
        ? 'none'
        : project.deposit_status === 'none'
          ? 'pending'
          : project.deposit_status;

      let pinHash = project.pin_hash;
      if (data.clearPin) {
        pinHash = '';
      } else if (data.accessPin && String(data.accessPin).trim()) {
        pinHash = validatePinOrEmpty(data.accessPin);
      }

      const ts = nowIso();
      this.db.prepare(`
        UPDATE projects SET
          title = ?, client_name = ?, client_phone = ?, category = ?,
          deposit_amount = ?, deposit_status = ?,
          spec_size = ?, spec_material = ?, spec_quantity = ?, spec_finishing = ?, install_address = ?,
          total_amount = ?, hide_price = ?, internal_note = ?, due_date = ?, watermark_enabled = ?, pin_hash = ?, updated_at = ?
        WHERE id = ? AND workspace_id = ?
      `).run(
        title,
        clientName,
        String(data.clientPhone ?? project.client_phone).trim(),
        String(data.category ?? project.category).trim() || 'In ấn',
        nextDeposit,
        depositStatus,
        String(data.specSize ?? project.spec_size).trim(),
        String(data.specMaterial ?? project.spec_material).trim(),
        String(data.specQuantity ?? project.spec_quantity).trim(),
        String(data.specFinishing ?? project.spec_finishing).trim(),
        String(data.installAddress ?? project.install_address).trim(),
        nextTotal,
        data.hidePrice !== undefined ? (data.hidePrice ? 1 : 0) : project.hide_price,
        String(data.internalNote ?? project.internal_note ?? '').trim(),
        String(data.dueDate ?? project.due_date).trim(),
        data.watermarkEnabled !== undefined ? (data.watermarkEnabled ? 1 : 0) : project.watermark_enabled,
        pinHash,
        ts,
        projectId,
        workspace.id
      );

      const diffs = [];
      if (nextTotal !== project.total_amount) {
        diffs.push(`Tổng tiền ${project.total_amount.toLocaleString('vi-VN')}đ → ${nextTotal.toLocaleString('vi-VN')}đ`);
      }
      if (nextDeposit !== project.deposit_amount) {
        diffs.push(`Tiền cọc ${project.deposit_amount.toLocaleString('vi-VN')}đ → ${nextDeposit.toLocaleString('vi-VN')}đ`);
      }
      if (data.clearPin && project.pin_hash) diffs.push('Gỡ mã PIN');
      else if (data.accessPin && String(data.accessPin).trim()) diffs.push('Đổi mã PIN');

      this._addLog(
        projectId,
        'project_updated',
        actor,
        diffs.length > 0 ? `Cập nhật đơn (${diffs.join('; ')})` : 'Cập nhật thông tin & quy cách đơn hàng'
      );
      return this.getProjectDetailById(workspace.id, projectId, workspace.current_member?.role);
    });
  }

  duplicateProject(workspace, projectId) {
    const actor = workspace.current_member?.name || workspace.name;
    return this._tx(() => {
      const ws = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
      if (!ws) throw new Error('Không tìm thấy xưởng');
      this._assertQuotaAvailable(ws);

      const src = this.db
        .prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!src) throw new Error('Không tìm thấy đơn gốc để nhân bản');

      const latestVer = this.db
        .prepare('SELECT * FROM versions WHERE project_id = ? ORDER BY version_number DESC LIMIT 1')
        .get(projectId);
      if (!latestVer) throw new Error('Đơn gốc không có file mẫu');

      const srcPages = this.db
        .prepare('SELECT * FROM version_pages WHERE version_id = ? ORDER BY page_number ASC')
        .all(latestVer.id);
      const clonedPages = srcPages.length > 0
        ? srcPages.map((p) => ({ imagePath: p.image_path, label: p.label, pageNumber: p.page_number }))
        : [{ imagePath: latestVer.image_path, label: 'Trang 1', pageNumber: 1 }];

      const ts = nowIso();
      const newId = uid('prj_');
      const newVerId = uid('ver_');
      const shareToken = generateShareToken();
      const depositStatus = (src.deposit_amount || 0) > 0 ? 'pending' : 'none';

      this.db.prepare(`
        INSERT INTO projects (
          id, workspace_id, share_token, title, client_name, client_phone, category, status,
          deposit_amount, deposit_status, spec_size, spec_material, spec_quantity, spec_finishing, install_address,
          total_amount, due_date, watermark_enabled, pin_hash, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        newId,
        workspace.id,
        shareToken,
        `${src.title} (Tái bản)`,
        src.client_name,
        src.client_phone,
        src.category,
        src.deposit_amount,
        depositStatus,
        src.spec_size,
        src.spec_material,
        src.spec_quantity,
        src.spec_finishing,
        src.install_address,
        src.total_amount,
        src.due_date,
        src.watermark_enabled,
        src.pin_hash,
        ts,
        ts
      );

      this.db.prepare(`
        INSERT INTO versions (id, project_id, version_number, image_path, note, is_locked, created_at)
        VALUES (?, ?, 1, ?, ?, 0, ?)
      `).run(newVerId, newId, clonedPages[0].imagePath, latestVer.note, ts);
      this._insertVersionPages(newVerId, clonedPages);

      this._addLog(newId, 'project_duplicated', actor, `Nhân bản tái bản từ đơn "${src.title}"`);
      return this.getProjectDetailById(workspace.id, newId, workspace.current_member?.role);
    });
  }

  cancelProject(workspace, projectId, { reason = '' } = {}) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới có quyền hủy đơn hàng');
    }
    const actor = workspace.current_member?.name || workspace.name;
    return this._tx(() => {
      const project = this.db
        .prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new Error('Không tìm thấy dự án');
      if (project.status === 'approved' || project.status === 'completed') {
        throw new Error('Đơn đã chốt duyệt chứng cứ không thể hủy');
      }

      const ts = nowIso();
      this.db.prepare("UPDATE projects SET status = 'cancelled', updated_at = ? WHERE id = ?").run(ts, projectId);
      this.db.prepare('UPDATE versions SET is_locked = 1 WHERE project_id = ?').run(projectId);

      const cleanReason = String(reason || '').trim();
      this._addLog(
        projectId,
        'project_cancelled',
        actor,
        `Hủy đơn hàng${cleanReason ? `: ${cleanReason}` : ''}`
      );
      return this.getProjectDetailById(workspace.id, projectId, workspace.current_member?.role);
    });
  }

  rotateShareToken(workspace, projectId) {
    const actor = workspace.current_member?.name || workspace.name;
    return this._tx(() => {
      const project = this.db
        .prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new Error('Không tìm thấy dự án');

      const newToken = generateShareToken();
      const ts = nowIso();
      this.db
        .prepare('UPDATE projects SET share_token = ?, updated_at = ? WHERE id = ?')
        .run(newToken, ts, projectId);

      this._addLog(projectId, 'link_rotated', actor, 'Thu hồi link cũ và tạo link duyệt mẫu mới');
      return this.getProjectDetailById(workspace.id, projectId, workspace.current_member?.role);
    });
  }

  addVersion(workspace, projectId, { imagePath, pages, note = '' }) {
    const normalizedPages = normalizePages({ pages, imagePath });
    const actor = workspace.current_member?.name || workspace.name;

    return this._tx(() => {
      const ws = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
      if (ws) this._assertStorageQuota(ws);
      const project = this.db
        .prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new Error('Không tìm thấy dự án');
      if (isClosedProjectStatus(project.status)) {
        throw new Error('Đơn hàng đã khóa hoặc đã hủy, không thể tải thêm phiên bản');
      }

      const latest = this.db
        .prepare('SELECT MAX(version_number) AS max_ver FROM versions WHERE project_id = ?')
        .get(projectId);
      const nextNum = (latest?.max_ver || 0) + 1;
      const ts = nowIso();
      const versionId = uid('ver_');

      this.db.prepare('UPDATE versions SET is_locked = 1 WHERE project_id = ?').run(projectId);

      this.db.prepare(`
        INSERT INTO versions (id, project_id, version_number, image_path, note, is_locked, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?)
      `).run(versionId, projectId, nextNum, normalizedPages[0].imagePath, note.trim(), ts);
      this._insertVersionPages(versionId, normalizedPages);

      this.db
        .prepare("UPDATE projects SET status = 'pending_review', updated_at = ? WHERE id = ?")
        .run(ts, projectId);

      this._addLog(
        projectId,
        'version_uploaded',
        actor,
        `Tải lên V${nextNum} (${normalizedPages.length} trang)${note.trim() ? `: ${note.trim()}` : ''}`
      );

      return this.getProjectDetailById(workspace.id, projectId, workspace.current_member?.role);
    });
  }

  addStudioAnnotation(workspace, versionId, { pageId = '', xPercent, yPercent, authorName, content }) {
    const version = this.db.prepare('SELECT * FROM versions WHERE id = ?').get(versionId);
    if (!version) throw new Error('Không tìm thấy phiên bản');
    const project = this.db
      .prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
      .get(version.project_id, workspace.id);
    if (!project) throw new Error('Không tìm thấy đơn hàng');

    const actor = workspace.current_member?.name || authorName || 'Kỹ thuật xưởng';
    return this._insertAnnotation(project, version, {
      pageId,
      xPercent,
      yPercent,
      authorName: actor,
      authorRole: 'studio',
      content,
    });
  }

  addClientAnnotationByToken(shareToken, versionId, { pageId = '', xPercent, yPercent, authorName, content }, unlockedValue = null) {
    const project = this.db.prepare('SELECT * FROM projects WHERE share_token = ?').get(shareToken);
    if (!project) throw new Error('Link duyệt mẫu không tồn tại');
    if (!isPinUnlocked(project, unlockedValue)) {
      const err = new Error('Vui lòng nhập mã PIN để góp ý');
      err.statusCode = 403;
      throw err;
    }
    const version = this.db
      .prepare('SELECT * FROM versions WHERE id = ? AND project_id = ?')
      .get(versionId, project.id);
    if (!version) throw new Error('Không tìm thấy phiên bản thuộc đơn này');

    return this._insertAnnotation(project, version, {
      pageId,
      xPercent,
      yPercent,
      authorName: authorName || project.client_name || 'Khách hàng',
      authorRole: 'client',
      content,
    });
  }

  _insertAnnotation(project, version, { pageId = '', xPercent, yPercent, authorName, authorRole, content }) {
    const cleanContent = String(content || '').trim();
    const cleanAuthor = String(authorName || '').trim() || 'Khách hàng';
    if (!cleanContent) throw new Error('Nội dung ghi chú không được để trống');

    const rawX = Number(xPercent);
    const rawY = Number(yPercent);
    const x = Math.max(0, Math.min(100, Number.isFinite(rawX) ? rawX : 50));
    const y = Math.max(0, Math.min(100, Number.isFinite(rawY) ? rawY : 50));

    return this._tx(() => {
      const freshVer = this.db.prepare('SELECT * FROM versions WHERE id = ?').get(version.id);
      const freshPrj = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(project.id);
      if (!freshVer || freshVer.is_locked) {
        throw new Error('Phiên bản này đã bị khóa, không thể thêm ghi chú mới');
      }
      if (!freshPrj || isClosedProjectStatus(freshPrj.status)) {
        throw new Error('Dự án đã chốt duyệt hoặc đã hủy');
      }

      let resolvedPage = null;
      if (pageId) {
        resolvedPage = this.db
          .prepare('SELECT * FROM version_pages WHERE id = ? AND version_id = ?')
          .get(pageId, freshVer.id);
        if (!resolvedPage) throw new Error('Trang maket không thuộc phiên bản này');
      } else {
        resolvedPage = this.db
          .prepare('SELECT * FROM version_pages WHERE version_id = ? ORDER BY page_number ASC LIMIT 1')
          .get(freshVer.id);
      }

      const maxPin = this.db
        .prepare('SELECT MAX(pin_number) AS max_pin FROM annotations WHERE version_id = ?')
        .get(freshVer.id);
      const pinNumber = (maxPin?.max_pin || 0) + 1;
      const ts = nowIso();
      const annId = uid('ann_');

      this.db.prepare(`
        INSERT INTO annotations (id, version_id, page_id, pin_number, x_percent, y_percent, author_name, author_role, content, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
      `).run(annId, freshVer.id, resolvedPage?.id || '', pinNumber, x, y, cleanAuthor, authorRole, cleanContent, ts);

      if (authorRole !== 'studio') {
        this.db
          .prepare("UPDATE projects SET status = 'changes_requested', updated_at = ? WHERE id = ?")
          .run(ts, freshPrj.id);
      } else {
        this.db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(ts, freshPrj.id);
      }

      const pageHint = resolvedPage ? ` (${resolvedPage.label})` : '';
      this._addLog(freshPrj.id, 'pin_added', cleanAuthor, `Ghim #${pinNumber} trên V${freshVer.version_number}${pageHint}: "${cleanContent}"`);

      return this.db.prepare('SELECT * FROM annotations WHERE id = ?').get(annId);
    });
  }

  toggleAnnotationStatus(workspace, annotationId, nextStatus) {
    const ann = this.db.prepare('SELECT * FROM annotations WHERE id = ?').get(annotationId);
    if (!ann) throw new Error('Không tìm thấy ghim ghi chú');

    const version = this.db.prepare('SELECT * FROM versions WHERE id = ?').get(ann.version_id);
    const project = this.db
      .prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
      .get(version.project_id, workspace.id);
    if (!project) throw new Error('Không tìm thấy ghim ghi chú');
    if (isClosedProjectStatus(project.status)) {
      throw new Error('Dự án đã chốt duyệt hoặc đã hủy, không thể thay đổi trạng thái ghi chú');
    }

    const status = nextStatus === 'resolved' ? 'resolved' : 'open';
    this.db.prepare('UPDATE annotations SET status = ? WHERE id = ?').run(status, annotationId);
    this.db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(nowIso(), project.id);

    return this.db.prepare('SELECT * FROM annotations WHERE id = ?').get(annotationId);
  }

  addAnnotationReply(workspace, annotationId, { content }) {
    const clean = String(content || '').trim();
    if (!clean) throw new Error('Nội dung trả lời không được để trống');
    const ann = this.db.prepare('SELECT * FROM annotations WHERE id = ?').get(annotationId);
    if (!ann) throw new Error('Không tìm thấy ghim ghi chú');
    const version = this.db.prepare('SELECT * FROM versions WHERE id = ?').get(ann.version_id);
    const project = this.db
      .prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
      .get(version.project_id, workspace.id);
    if (!project) throw new Error('Không tìm thấy đơn hàng');
    if (project.status === 'cancelled') {
      throw new Error('Đơn hàng đã hủy');
    }

    const actor = workspace.current_member?.name || workspace.name || 'Xưởng';
    const replyId = uid('rep_');
    const ts = nowIso();
    this.db.prepare(`
      INSERT INTO annotation_replies (id, annotation_id, author_name, author_role, content, created_at)
      VALUES (?, ?, ?, 'studio', ?, ?)
    `).run(replyId, annotationId, actor, clean, ts);
    this.db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(ts, project.id);
    this._addLog(project.id, 'pin_replied', actor, `Trả lời ghim #${ann.pin_number}: "${clean}"`);

    return this.db.prepare('SELECT * FROM annotation_replies WHERE id = ?').get(replyId);
  }

  approveByToken(shareToken, { versionId, approverName, approverPhone = '', note = '', signatureData = '' }, unlockedValue = null) {
    const cleanName = String(approverName || '').trim();
    if (!cleanName) throw new Error('Vui lòng nhập họ tên người xác nhận chốt mẫu');

    validateSignaturePng(signatureData);

    return this._tx(() => {
      const project = this.db.prepare('SELECT * FROM projects WHERE share_token = ?').get(shareToken);
      if (!project) throw new Error('Không tìm thấy link duyệt mẫu');
      if (!isPinUnlocked(project, unlockedValue)) {
        const err = new Error('Vui lòng nhập mã PIN để chốt duyệt mẫu');
        err.statusCode = 403;
        throw err;
      }
      if (project.status === 'approved' || project.status === 'completed') {
        throw new Error('Mẫu này đã được chốt duyệt trước đó');
      }
      if (project.status === 'cancelled') {
        throw new Error('Đơn hàng này đã bị hủy');
      }

      const latestVersion = this.db
        .prepare('SELECT * FROM versions WHERE project_id = ? ORDER BY version_number DESC LIMIT 1')
        .get(project.id);
      if (!latestVersion) throw new Error('Chưa có phiên bản mẫu nào');

      if (versionId && versionId !== latestVersion.id) {
        throw new Error(`Chỉ có thể chốt duyệt phiên bản mới nhất (V${latestVersion.version_number})`);
      }
      if (latestVersion.is_locked) {
        throw new Error('Phiên bản này đã bị khóa');
      }

      const ts = nowIso();
      const approvalId = uid('apr_');
      const code = generateVerificationCode();

      this.db.prepare(`
        INSERT INTO approvals (id, project_id, version_id, approver_name, approver_phone, note, signature_data, total_amount, deposit_amount, verification_code, approved_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        approvalId,
        project.id,
        latestVersion.id,
        cleanName,
        approverPhone.trim(),
        note.trim(),
        signatureData,
        project.total_amount || 0,
        project.deposit_amount || 0,
        code,
        ts
      );

      this.db.prepare('UPDATE versions SET is_locked = 1 WHERE project_id = ?').run(project.id);
      this.db
        .prepare("UPDATE projects SET status = 'approved', approved_version_id = ?, updated_at = ? WHERE id = ?")
        .run(latestVersion.id, ts, project.id);

      this._addLog(
        project.id,
        'approved',
        cleanName,
        `Chốt duyệt V${latestVersion.version_number} (Mã xác thực: ${code})`
      );

      return this.getProjectDetailByToken(shareToken, unlockedValue);
    });
  }

  reportDepositByToken(shareToken, { note = '' } = {}, unlockedValue = null) {
    return this._tx(() => {
      const project = this.db.prepare('SELECT * FROM projects WHERE share_token = ?').get(shareToken);
      if (!project) throw new Error('Không tìm thấy link duyệt mẫu');
      if (!isPinUnlocked(project, unlockedValue)) {
        const err = new Error('Vui lòng nhập mã PIN');
        err.statusCode = 403;
        throw err;
      }
      if (project.status !== 'approved' && project.status !== 'completed') {
        throw new Error('Vui lòng chốt duyệt mẫu trước khi báo chuyển khoản đặt cọc');
      }
      if ((project.deposit_amount || 0) <= 0) {
        throw new Error('Đơn hàng này không yêu cầu đặt cọc');
      }
      if (project.deposit_status === 'confirmed') {
        return this.getProjectDetailByToken(shareToken, unlockedValue);
      }

      const ts = nowIso();
      this.db
        .prepare("UPDATE projects SET deposit_status = 'reported_paid', deposit_reported_at = ?, updated_at = ? WHERE id = ?")
        .run(ts, ts, project.id);

      const cleanNote = String(note || '').trim();
      this._addLog(
        project.id,
        'deposit_reported',
        project.client_name,
        `Khách báo đã chuyển khoản đặt cọc ${project.deposit_amount.toLocaleString('vi-VN')}đ${cleanNote ? ` (${cleanNote})` : ''}`
      );

      return this.getProjectDetailByToken(shareToken, unlockedValue);
    });
  }

  confirmDeposit(workspace, projectId) {
    if (!canViewFinanceRole(workspace.current_member?.role)) {
      throw forbiddenError('Chỉ chủ xưởng hoặc kế toán mới được xác nhận đã nhận tiền cọc');
    }
    const actor = workspace.current_member?.name || workspace.name;
    return this._tx(() => {
      const project = this.db
        .prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new Error('Không tìm thấy dự án');
      if (project.status !== 'approved' && project.status !== 'completed') {
        throw new Error('Chỉ xác nhận thu cọc sau khi khách đã chốt duyệt mẫu');
      }
      if ((project.deposit_amount || 0) <= 0) {
        throw new Error('Đơn hàng này không có khoản tiền cọc');
      }

      const ts = nowIso();
      this.db
        .prepare("UPDATE projects SET deposit_status = 'confirmed', updated_at = ? WHERE id = ?")
        .run(ts, project.id);

      this._addLog(
        project.id,
        'deposit_confirmed',
        actor,
        `Xác nhận đã nhận tiền cọc ${Number(project.deposit_amount || 0).toLocaleString('vi-VN')}đ`
      );

      return this.getProjectDetailById(workspace.id, project.id, workspace.current_member?.role);
    });
  }

  unconfirmDeposit(workspace, projectId) {
    if (!canViewFinanceRole(workspace.current_member?.role)) {
      throw forbiddenError('Chỉ chủ xưởng hoặc kế toán mới được hoàn tác trạng thái nhận cọc');
    }
    const actor = workspace.current_member?.name || workspace.name;
    return this._tx(() => {
      const project = this.db
        .prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new Error('Không tìm thấy dự án');
      if ((project.deposit_amount || 0) <= 0) throw new Error('Đơn hàng không có tiền cọc');

      const nextStatus = project.deposit_reported_at ? 'reported_paid' : 'pending';
      const ts = nowIso();
      this.db
        .prepare('UPDATE projects SET deposit_status = ?, updated_at = ? WHERE id = ?')
        .run(nextStatus, ts, project.id);

      this._addLog(project.id, 'deposit_reverted', actor, 'Hoàn tác xác nhận tiền cọc về trạng thái chờ kiểm tra');
      return this.getProjectDetailById(workspace.id, project.id, workspace.current_member?.role);
    });
  }

  completeProject(workspace, projectId, { settlePayment = true, note = '' } = {}) {
    if (!canViewFinanceRole(workspace.current_member?.role)) {
      throw forbiddenError('Chỉ chủ xưởng hoặc kế toán mới được hoàn tất giao hàng & tất toán đơn');
    }
    const actor = workspace.current_member?.name || workspace.name;
    return this._tx(() => {
      const project = this.db
        .prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new Error('Không tìm thấy dự án');
      if (project.status === 'completed') {
        return this.getProjectDetailById(workspace.id, project.id, workspace.current_member?.role);
      }
      if (project.status !== 'approved') {
        throw new Error('Chỉ hoàn tất đơn hàng sau khi khách đã chốt duyệt bản in');
      }

      const ts = nowIso();
      const nextDepStatus = project.deposit_amount > 0 && settlePayment ? 'confirmed' : project.deposit_status;
      const nextPaymentStatus = settlePayment ? 'settled' : project.payment_status || 'unpaid';
      this.db
        .prepare("UPDATE projects SET status = 'completed', completed_at = ?, payment_status = ?, deposit_status = ?, updated_at = ? WHERE id = ?")
        .run(ts, nextPaymentStatus, nextDepStatus, ts, project.id);

      const cleanNote = String(note || '').trim();
      this._addLog(
        project.id,
        'project_completed',
        actor,
        `Hoàn tất sản xuất / giao hàng${settlePayment ? ' & xác nhận tất toán đủ' : ''}${cleanNote ? ` (${cleanNote})` : ''}`
      );
      return this.getProjectDetailById(workspace.id, project.id, workspace.current_member?.role);
    });
  }

  deleteProject(workspace, projectId) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được xóa vĩnh viễn đơn (nhân viên chỉ dùng Hủy đơn)');
    }
    const files = this.db.prepare(`
      SELECT DISTINCT image_path FROM (
        SELECT v.image_path FROM versions v WHERE v.project_id = ?
        UNION
        SELECT vp.image_path FROM version_pages vp
        JOIN versions v ON v.id = vp.version_id
        WHERE v.project_id = ?
      )
    `).all(projectId, projectId).map((r) => r.image_path);

    const info = this.db
      .prepare('DELETE FROM projects WHERE id = ? AND workspace_id = ?')
      .run(projectId, workspace.id);

    if (info.changes > 0 && this.uploadsDir) {
      for (const p of files) {
        const fname = path.posix.basename(p || '');
        if (fname && !fname.startsWith('demo-')) {
          const ref = this.db
            .prepare('SELECT 1 FROM versions WHERE image_path = ? UNION SELECT 1 FROM version_pages WHERE image_path = ? LIMIT 1')
            .get(p, p);
          if (!ref) {
            fs.rmSync(path.join(this.uploadsDir, fname), { force: true });
          }
        }
      }
    }
    return info.changes > 0;
  }

  _getSettingMap() {
    const rows = this.db.prepare('SELECT key, value FROM app_settings').all();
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

  updateAdminSettings(data) {
    const ts = nowIso();
    const pairs = [
      ['billing_bank_bin', String(data.billing_bank_bin ?? '').trim()],
      ['billing_bank_account', String(data.billing_bank_account ?? '').replace(/\s+/g, '')],
      ['billing_bank_owner', String(data.billing_bank_owner ?? '').trim().toUpperCase()],
      ['support_phone', String(data.support_phone ?? '').trim()],
      ['price_1m', String(Math.max(1000, Math.round(Number(data.price_1m) || 99000)))],
      ['price_6m', String(Math.max(1000, Math.round(Number(data.price_6m) || 499000)))],
      ['price_1y', String(Math.max(1000, Math.round(Number(data.price_1y) || 890000)))],
      ['telegram_bot_token', String(data.telegram_bot_token ?? '').trim()],
      ['telegram_chat_id', String(data.telegram_chat_id ?? '').trim()],
    ];
    this._tx(() => {
      const stmt = this.db.prepare(`
        INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `);
      for (const [k, v] of pairs) {
        stmt.run(k, v, ts);
      }
    });
    return this.getAdminSettings();
  }

  async _sendTelegramMessage(chatId, text) {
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

  async sendTelegramNotification(text) {
    const cfg = this.getAdminSettings();
    return this._sendTelegramMessage(cfg.telegram_chat_id, text);
  }

  async notifyWorkspaceTelegramByToken(shareToken, text) {
    const row = this.db.prepare(`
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
    for (const r of this.db.prepare('SELECT image_path FROM versions').all()) {
      const b = path.posix.basename(r.image_path || '');
      if (b) referenced.add(b);
    }
    for (const r of this.db.prepare('SELECT image_path FROM version_pages').all()) {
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
        removedCount += 1;
        freedBytes += item.size;
      } catch {}
    }
    return { removedCount, freedBytes };
  }

  getAdminDashboard() {
    const rawWorkspaces = this.db.prepare('SELECT * FROM workspaces ORDER BY created_at DESC').all();
    const workspaces = rawWorkspaces.map((ws) => {
      const prjRow = this.db
        .prepare("SELECT COUNT(*) AS active_count, (SELECT COUNT(*) FROM projects WHERE workspace_id = ?) AS total_count FROM projects WHERE workspace_id = ? AND status <> 'cancelled'")
        .get(ws.id, ws.id);
      const memRow = this.db
        .prepare('SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ? AND is_active = 1')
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
        expiring_soon: Boolean(eff.isPro && eff.daysRemaining !== null && eff.daysRemaining <= 7),
        days_remaining: eff.daysRemaining,
        active_projects: prjRow?.active_count || 0,
        total_projects: prjRow?.total_count || 0,
        active_members: memRow?.count || 0,
        storage_bytes: storageBytes,
        bank_configured: Boolean(ws.bank_bin && ws.bank_account),
        created_at: ws.created_at,
      };
    });

    const upgradeRequests = this.db.prepare(`
      SELECT u.*, w.name AS workspace_name, w.slug AS workspace_slug, w.owner_email, w.phone AS workspace_phone, w.plan AS workspace_plan, w.plan_expires_at
      FROM upgrade_requests u
      JOIN workspaces w ON w.id = u.workspace_id
      ORDER BY CASE WHEN u.status = 'pending' THEN 0 ELSE 1 END, COALESCE(NULLIF(u.updated_at, ''), u.created_at) DESC
      LIMIT 100
    `).all();

    const billingTransactions = this.db.prepare(`
      SELECT bt.*, w.name AS workspace_name, w.slug AS workspace_slug, w.owner_email
      FROM billing_transactions bt
      JOIN workspaces w ON w.id = bt.workspace_id
      ORDER BY bt.created_at DESC
      LIMIT 120
    `).all();

    const curMonthPrefix = new Date().toISOString().slice(0, 7);
    const totalRevenueRow = this.db.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM billing_transactions').get();
    const monthRevenueRow = this.db
      .prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM billing_transactions WHERE substr(created_at, 1, 7) = ?')
      .get(curMonthPrefix);

    const uploadScan = this._scanOrphanUploads(60_000);
    const dataDir = this.uploadsDir ? path.dirname(this.uploadsDir) : '';
    let dbBytes = 0;
    if (dataDir) {
      for (const f of ['chotmau.sqlite', 'chotmau.sqlite-wal']) {
        try {
          dbBytes += fs.statSync(path.join(dataDir, f)).size;
        } catch {}
      }
    }
    const backups = dataDir ? listBackups(dataDir) : [];
    const disk = this._getDiskStats(dataDir);

    const realWorkspaces = workspaces.filter((w) => !w.is_demo);
    return {
      stats: {
        totalWorkspaces: realWorkspaces.length,
        proWorkspaces: realWorkspaces.filter((w) => w.plan === 'pro').length,
        expiringPro: realWorkspaces.filter((w) => w.expiring_soon).length,
        suspendedWorkspaces: realWorkspaces.filter((w) => w.is_suspended).length,
        pendingUpgrades: upgradeRequests.filter((r) => r.status === 'pending').length,
        totalProjects: workspaces.reduce((sum, w) => sum + w.total_projects, 0),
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
      systemHealth: {
        dbBytes,
        uploadsBytes: uploadScan.totalBytes,
        fileCount: uploadScan.totalFiles,
        orphanCount: uploadScan.orphanFiles.length,
        orphanBytes: uploadScan.orphanBytes,
        backups,
        disk,
        trustProxyEnabled: process.env.TRUST_PROXY === '1',
      },
      settings: this.getAdminSettings(),
    };
  }

  _getDiskStats(dataDir) {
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
    const rows = this.db.prepare("SELECT * FROM workspaces WHERE id <> 'ws_default' AND is_suspended = 0").all();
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

  getWorkspaceOrderCount(workspaceId) {
    const row = this.db
      .prepare("SELECT COUNT(*) AS c FROM projects WHERE workspace_id = ? AND status <> 'cancelled'")
      .get(workspaceId);
    return row?.c || 0;
  }

  suspendWorkspace(workspaceId, suspended = true) {
    if (workspaceId === 'ws_default') {
      throw new Error('Không thể tạm khóa Xưởng Demo dùng chung');
    }
    const ws = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspaceId);
    if (!ws) throw new Error('Không tìm thấy xưởng');
    const next = suspended ? 1 : 0;
    this.db.prepare('UPDATE workspaces SET is_suspended = ? WHERE id = ?').run(next, workspaceId);
    if (next) {
      this.db.prepare('DELETE FROM sessions WHERE workspace_id = ?').run(workspaceId);
    }
    return this._sanitizeWorkspace(this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspaceId), null);
  }

  updateWorkspaceSubscription(workspaceId, { action = 'activate_pro', days = 30, term = '', amount = null, note = '', requestId, bankReference, actor = 'CEO / Admin' }) {
    if (workspaceId === 'ws_default') {
      throw new Error('Không chỉnh sửa gói cho Xưởng Demo dùng chung');
    }
    return this._tx(() => {
      const ws = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspaceId);
      if (!ws) throw new Error('Không tìm thấy xưởng');

      const cfg = this.getPublicBillingConfig();
      const pendingReq = this.db
        .prepare("SELECT * FROM upgrade_requests WHERE workspace_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1")
        .get(workspaceId);
      const reference = String(bankReference ?? '').trim().toUpperCase();
      if (action !== 'set_free' && (typeof bankReference !== 'string' || !reference || reference.length > 100)) {
        throw new Error('Nhập mã giao dịch ngân hàng, tối đa 100 ký tự.');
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
        const cleanDays = Math.max(0, Math.round(Number(days ?? 30)));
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
      const updated = this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspaceId);
      return this._sanitizeWorkspace(updated, null);
    });
  }

  rejectUpgradeRequest(requestId) {
    const info = this.db
      .prepare("UPDATE upgrade_requests SET status = 'rejected', updated_at = ? WHERE id = ? AND status = 'pending'")
      .run(nowIso(), requestId);
    if (info.changes === 0) throw new Error('Không tìm thấy yêu cầu đang chờ duyệt');
    return true;
  }

  _addLog(projectId, action, actor, detail) {
    this.db
      .prepare('INSERT INTO audit_logs (id, project_id, action, actor, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uid('log_'), projectId, action, actor, detail, nowIso());
  }
}
