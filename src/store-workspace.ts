import type * as Rows from './postgres/rows.js';
import crypto from 'node:crypto';
import { resetDemoWorkspace } from './db.js';
import { hashPassword, needsPasswordRehash, verifyPassword } from './auth.js';
import { AdministrationStore } from './store-administration.js';
import type { Workspace } from './store-base.js';
import {
  MAX_ACTIVE_MEMBERS, nowIso, uid, slugify, normalizePhone, forbiddenError,
} from './store-helpers.js';

function sessionDigest(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

interface WorkspaceUpdate {
  name?: unknown;
  phone?: unknown;
  tagline?: unknown;
  bank_bin?: unknown;
  bank_account?: unknown;
  bank_owner?: unknown;
  telegram_chat_id?: unknown;
}

export class WorkspaceStore extends AdministrationStore {
  _createSession(workspaceId: string, memberId = '') {
    const token = crypto.randomBytes(24).toString('hex');
    const created = nowIso();
    const expires = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    this.db
      .prepare('INSERT INTO sessions (token, workspace_id, member_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(sessionDigest(token), workspaceId, memberId, created, expires);
    return token;
  }

  registerWorkspace({ name, phone = '', email = '', password }: { name?: unknown; phone?: unknown; email?: unknown; password?: unknown }) {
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

    const existsWs = this.db.prepare<{ id: string }>('SELECT id FROM workspaces WHERE owner_email = ?').get(cleanEmail);
    const existsMem = this.db.prepare<{ id: string }>('SELECT id FROM workspace_members WHERE email = ?').get(cleanEmail);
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
      const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(wsId);
      const member = this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ?').get(memId);
      return { workspace: this._sanitizeWorkspace(ws, member), sessionToken };
    });
  }

  loginWorkspace({ identifier = '', email = '', password }: { identifier?: unknown; email?: unknown; password?: unknown }) {
    const rawIdent = String(identifier || email || '').trim();
    const cleanIdent = rawIdent.toLowerCase();
    const normPhone = normalizePhone(rawIdent);
    const syntheticEmail = normPhone.length >= 9 ? `${normPhone}@zalo.chotmau.local` : '';
    const cleanPassword = String(password || '');

    let member = this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE email = ?').get(cleanIdent);
    if (!member && syntheticEmail) {
      member = this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE email = ?').get(syntheticEmail);
    }
    if (!member && normPhone.length >= 9) {
      const matchedWs = this.db
        .prepare<{ id: string }>("SELECT id FROM workspaces WHERE REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '.', '') = ? ORDER BY created_at DESC LIMIT 1")
        .get(normPhone);
      if (matchedWs) {
        member = this.db
          .prepare<Rows.WorkspaceMembersRow>("SELECT * FROM workspace_members WHERE workspace_id = ? AND role = 'owner' LIMIT 1")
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
      const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(member.workspace_id);
      if (!ws) throw new Error('Không tìm thấy xưởng');
      if (ws.is_suspended && ws.id !== 'ws_default') {
        throw forbiddenError('Tài khoản xưởng đang bị tạm khóa vận hành. Vui lòng liên hệ hỗ trợ.');
      }
      const sessionToken = this._createSession(ws.id, member.id);
      return { workspace: this._sanitizeWorkspace(ws, member), sessionToken };
    }

    const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE owner_email = ?').get(cleanIdent);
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
    const demoP1 = this.db.prepare<{ status: string }>("SELECT status FROM projects WHERE id = 'prj_demo1'").get();
    const demoP2 = this.db.prepare<{ status: string }>("SELECT status FROM projects WHERE id = 'prj_demo2'").get();
    const demoCount = this.db.prepare<{ c: number }>("SELECT COUNT(*) AS c FROM projects WHERE workspace_id = 'ws_default'").get();
    const demoStaff = this.db.prepare<{ is_active: number }>("SELECT is_active FROM workspace_members WHERE id = 'mem_demo_staff'").get();
    const demoOwner = this.db.prepare<{ is_active: number }>("SELECT is_active FROM workspace_members WHERE id = 'mem_demo_owner'").get();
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
    const ws = this.db.prepare<Rows.WorkspacesRow>("SELECT * FROM workspaces WHERE id = 'ws_default'").get()
      || this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces LIMIT 1').get();
    if (!ws) throw new Error('Không tìm thấy tài khoản demo');
    const ownerMem = this.db
      .prepare<Rows.WorkspaceMembersRow>("SELECT * FROM workspace_members WHERE workspace_id = ? AND role = 'owner' LIMIT 1")
      .get(ws.id);
    const sessionToken = this._createSession(ws.id, ownerMem?.id || '');
    return { workspace: this._sanitizeWorkspace(ws, ownerMem || null), sessionToken };
  }

  resetDemo() {
    if (!this.uploadsDir) throw new Error('Không hỗ trợ reset');
    resetDemoWorkspace(this.db, this.uploadsDir);
    const ws = this.db.prepare<Rows.WorkspacesRow>("SELECT * FROM workspaces WHERE id = 'ws_default'").get();
    if (!ws) throw new Error('Không tìm thấy xưởng');
    const ownerMem = this.db
      .prepare<Rows.WorkspaceMembersRow>("SELECT * FROM workspace_members WHERE workspace_id = ? AND role = 'owner' LIMIT 1")
      .get(ws.id);
    return this._sanitizeWorkspace(ws, ownerMem || null);
  }

  getWorkspaceBySession(token: string) {
    if (!token) return null;
    const session = this.db
      .prepare<Rows.SessionsRow>('SELECT * FROM sessions WHERE token = ? AND expires_at > ?')
      .get(sessionDigest(token), nowIso());
    if (!session) return null;

    const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(session.workspace_id);
    if (!ws) return null;
    if (ws.is_suspended && ws.id !== 'ws_default') return null;

    let member = null;
    if (session.member_id) {
      member = this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ?').get(session.member_id);
      if (!member || !member.is_active) return null;
    }

    return this._sanitizeWorkspace(ws, member);
  }

  logoutSession(token: string) {
    if (!token) return;
    this.db.prepare('DELETE FROM sessions WHERE token = ?').run(sessionDigest(token));
  }

  changePassword(workspace: Workspace, currentToken: string, { currentPassword, newPassword }: { currentPassword?: unknown; newPassword?: unknown }) {
    if (workspace.is_demo) {
      throw new Error('Không thể đổi mật khẩu tài khoản Demo dùng chung');
    }
    const next = String(newPassword || '');
    if (next.length < 6) throw new Error('Mật khẩu mới phải có ít nhất 6 ký tự');

    const memId = workspace.current_member?.id;
    if (memId) {
      const mem = this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ?').get(memId);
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

    const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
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

  deleteWorkspaceAccount(workspace: Workspace, { password }: { password?: unknown }) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới có quyền xóa tài khoản xưởng');
    }
    if (workspace.is_demo) {
      throw new Error('Không thể xóa tài khoản Demo dùng chung');
    }
    const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    if (!ws || !verifyPassword(String(password || ''), ws.password_hash)) {
      throw new Error('Mật khẩu xác nhận không đúng');
    }

    const files = this.db
      .prepare<{ image_path: string }>(`
        SELECT DISTINCT image_path FROM (
          SELECT image_path FROM workspace_uploads WHERE workspace_id = ?
          UNION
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
      .all(workspace.id, workspace.id, workspace.id)
      .map((r) => r.image_path);

    this._tx(() => {
      const blockedOrder = this.db
        .prepare<{ order_code: number }>("SELECT order_code FROM payos_orders WHERE workspace_id = ? AND status IN ('PENDING', 'PAID', 'REFUNDED') LIMIT 1")
        .get(workspace.id);
      if (blockedOrder) {
        throw Object.assign(
          new Error('Không thể tự xóa xưởng đang có đơn thanh toán chờ đối soát hoặc lịch sử giao dịch payOS. Vui lòng liên hệ hỗ trợ.'),
          { statusCode: 409 }
        );
      }
      this.db.prepare("DELETE FROM payos_orders WHERE workspace_id = ? AND status IN ('CANCELLED', 'EXPIRED', 'FAILED')").run(workspace.id);
      this.db.prepare('DELETE FROM workspaces WHERE id = ?').run(workspace.id);
    });
    this._unlinkUnreferencedFiles(files);
    return { imagePaths: files };
  }

  listMembers(workspace: Workspace) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được xem danh sách nhân viên');
    }
    return this.db
      .prepare<{ id: string; name: string; email: string; role: string; is_active: number; created_at: string }>('SELECT id, name, email, role, is_active, created_at FROM workspace_members WHERE workspace_id = ? ORDER BY created_at ASC')
      .all(workspace.id)
      .map((m) => ({ ...m, is_active: Boolean(m.is_active) }));
  }

  createMember(workspace: Workspace, { name, email, password, role = 'staff' }: { name?: unknown; email?: unknown; password?: unknown; role?: unknown }) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới có quyền thêm nhân viên');
    }
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    if (!cleanName) throw new Error('Vui lòng nhập tên nhân viên');
    if (!cleanEmail || !cleanEmail.includes('@')) throw new Error('Vui lòng nhập email hợp lệ');
    if (cleanPassword.length < 6) throw new Error('Mật khẩu nhân viên tối thiểu 6 ký tự');

    const existsWs = this.db.prepare<{ id: string }>('SELECT id FROM workspaces WHERE owner_email = ?').get(cleanEmail);
    const existsMem = this.db.prepare<{ id: string }>('SELECT id FROM workspace_members WHERE email = ?').get(cleanEmail);
    if (existsWs || existsMem) throw new Error('Email này đã được sử dụng');

    const count = this.db
      .prepare<{ count: number }>('SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ? AND is_active = 1')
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
      .prepare<{ id: string; name: string; email: string; role: string; is_active: number; created_at: string }>('SELECT id, name, email, role, is_active, created_at FROM workspace_members WHERE id = ?')
      .get(memId);
  }

  toggleMemberActive(workspace: Workspace, memberId: string, isActive: unknown) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được khóa/mở tài khoản nhân viên');
    }
    if (workspace.current_member?.id === memberId) {
      throw new Error('Không thể tự khóa tài khoản của chính mình');
    }
    const mem = this.db
      .prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?')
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

  deleteMember(workspace: Workspace, memberId: string) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được xóa tài khoản nhân viên');
    }
    if (workspace.current_member?.id === memberId) {
      throw new Error('Không thể tự xóa tài khoản của chính mình');
    }
    const mem = this.db
      .prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?')
      .get(memberId, workspace.id);
    if (!mem) throw new Error('Không tìm thấy nhân viên');
    if (mem.role === 'owner') {
      throw forbiddenError('Không thể xóa tài khoản chủ xưởng');
    }
    this.db.prepare('DELETE FROM sessions WHERE member_id = ?').run(memberId);
    this.db.prepare('DELETE FROM workspace_members WHERE id = ? AND workspace_id = ?').run(memberId, workspace.id);
    return true;
  }

  updateWorkspace(workspace: Workspace, { name, phone, tagline, bank_bin, bank_account, bank_owner, telegram_chat_id }: WorkspaceUpdate) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được sửa thông tin xưởng & ngân hàng nhận cọc');
    }
    const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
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

    const updated = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    return this._sanitizeWorkspace(updated, workspace.current_member);
  }

  requestUpgrade(workspace: Workspace, { contactPhone = '', note = '', term = '1m' }: { contactPhone?: unknown; note?: string; term?: string }) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được gửi yêu cầu nâng cấp gói');
    }
    const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    if (!ws) throw new Error('Không tìm thấy xưởng');

    const cleanTerm = ['1m', '6m', '1y'].includes(String(term || '').trim().toLowerCase())
      ? String(term).trim().toLowerCase()
      : '1m';
    const cfg = this.getPublicBillingConfig();
    const amount = (cleanTerm === '6m' ? cfg.price_6m : cleanTerm === '1y' ? cfg.price_1y : cfg.price_1m) || cfg.price_1m || 99000;
    const transferCode = `CHOTMAU ${(ws.slug || ws.id).toUpperCase()} ${cleanTerm.toUpperCase()}`;
    const cleanPhone = String(contactPhone || ws.phone).trim();
    const cleanNote = String(note || '').trim();
    const ts = nowIso();

    this._tx(() => {
      const existingPending = this.db
        .prepare<{ id: string }>("SELECT id FROM upgrade_requests WHERE workspace_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1")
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
    });

    const updated = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    return {
      workspace: this._sanitizeWorkspace(updated, workspace.current_member),
      transferCode,
      term: cleanTerm,
      amount,
    };
  }
}
