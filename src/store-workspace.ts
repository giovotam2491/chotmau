import { HttpError } from './http-error.js';
import type * as Rows from './postgres/rows.js';
import crypto from 'node:crypto';
import { resetDemoWorkspace } from './db.js';
import { hashPassword, needsPasswordRehash, verifyPassword } from './auth.js';
import { AdministrationStore } from './store-administration.js';
import type { Workspace } from './store-base.js';
import {
  MAX_ACTIVE_MEMBERS, nowIso, uid, slugify, normalizePhone, forbiddenError,
} from './store-helpers.js';
import {
  generateNumericOtp,
  generateRecoveryCodes,
  generateTotpSecret,
  hashOtpCode,
  hashRecoveryCode,
  isDeliverableEmail,
  verifyOtpHash,
  verifyTotpCode,
} from './otp.js';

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
  private _totpSetups = new Map<string, { memberId: string; workspaceId: string; secret: Buffer; expires: number }>();

  _createSession(workspaceId: string, memberId = '') {
    const token = crypto.randomBytes(24).toString('hex');
    const created = nowIso();
    const expires = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    this.db
      .prepare('INSERT INTO sessions (token, workspace_id, member_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(sessionDigest(token), workspaceId, memberId, created, expires);
    return token;
  }

  pruneExpiredSessions() {
    const info = this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso());
    this.db.prepare("DELETE FROM auth_otp_codes WHERE expires_at <= now() - interval '1 day'").run();
    return info.changes;
  }

  registerWorkspace({ name, phone = '', email = '', password, privacyConsent }: { name?: unknown; phone?: unknown; email?: unknown; password?: unknown; privacyConsent?: unknown }) {
    if (privacyConsent !== '1' && privacyConsent !== true && privacyConsent !== 'true') {
      throw new HttpError(400, 'Vui lòng đồng ý Điều khoản sử dụng và Chính sách bảo vệ dữ liệu cá nhân');
    }
    const cleanName = String(name || '').trim();
    const rawPhone = String(phone || '').trim();
    const normPhone = normalizePhone(rawPhone);
    let cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');

    if (!cleanName) throw new HttpError(400, 'Vui lòng nhập tên xưởng / đơn vị');
    if (!cleanEmail && normPhone.length >= 9) {
      cleanEmail = `${normPhone}@zalo.chotmau.local`;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new HttpError(400, 'Vui lòng nhập Số Zalo / SĐT (≥9 số) hoặc Email hợp lệ');
    }
    if (cleanPassword.length < 6) throw new HttpError(400, 'Mật khẩu phải có ít nhất 6 ký tự');

    const wsId = uid('ws_');
    const memId = uid('mem_');
    const slug = `${slugify(cleanName)}-${crypto.randomBytes(2).toString('hex')}`;
    const ts = nowIso();
    const pwHash = hashPassword(cleanPassword);
    const storedPhone = rawPhone || normPhone;

    return this._tx(() => {
      const existsWs = this.db.prepare<{ id: string }>('SELECT id FROM workspaces WHERE owner_email = ?').get(cleanEmail);
      const existsMem = this.db.prepare<{ id: string }>('SELECT id FROM workspace_members WHERE email = ?').get(cleanEmail);
      if (existsWs || existsMem) throw new HttpError(400, 'Số Zalo hoặc Email này đã được đăng ký trước đó');
      if (normPhone.length >= 9) {
        const altPhone = normPhone.startsWith('0') ? `84${normPhone.slice(1)}` : normPhone;
        const dupPhoneWs = this.db
          .prepare<{ id: string }>("SELECT id FROM workspaces WHERE regexp_replace(phone, '[^0-9]', '', 'g') IN (?, ?) LIMIT 1")
          .get(normPhone, altPhone);
        const dupSynthetic = this.db
          .prepare<{ id: string }>('SELECT id FROM workspace_members WHERE email = ? LIMIT 1')
          .get(`${normPhone}@zalo.chotmau.local`);
        if (dupPhoneWs || dupSynthetic) throw new HttpError(400, 'Số Zalo hoặc Email này đã được đăng ký trước đó');
      }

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

  _resolveAccountByIdentifier(identifier: unknown) {
    const rawIdent = String(identifier || '').trim();
    const cleanIdent = rawIdent.toLowerCase();
    const normPhone = rawIdent.includes('@') ? '' : normalizePhone(rawIdent);
    const syntheticEmail = normPhone.length >= 9 ? `${normPhone}@zalo.chotmau.local` : '';

    let member = cleanIdent
      ? this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE email = ?').get(cleanIdent)
      : undefined;
    if (!member && syntheticEmail) {
      member = this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE email = ?').get(syntheticEmail);
    }
    if (!member && normPhone.length >= 9) {
      const altPhone = normPhone.startsWith('0') ? `84${normPhone.slice(1)}` : normPhone;
      const matchedWs = this.db
        .prepare<{ id: string }>("SELECT id FROM workspaces WHERE regexp_replace(phone, '[^0-9]', '', 'g') IN (?, ?) ORDER BY created_at ASC LIMIT 1")
        .get(normPhone, altPhone);
      if (matchedWs) {
        member = this.db
          .prepare<Rows.WorkspaceMembersRow>("SELECT * FROM workspace_members WHERE workspace_id = ? AND role = 'owner' ORDER BY created_at ASC LIMIT 1")
          .get(matchedWs.id);
      }
    }

    if (member) {
      const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(member.workspace_id);
      return { ws, member };
    }
    const ws = cleanIdent
      ? this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE owner_email = ?').get(cleanIdent)
      : undefined;
    return { ws, member: undefined };
  }

  _consumeMemberTotpOrRecovery(memberId: string, totp: Rows.MemberTotpRow, rawCode: string) {
    if (totp.locked_until && Date.parse(totp.locked_until) > Date.now()) {
      return { ok: false as const, locked: true as const };
    }
    const clean = String(rawCode || '').trim();
    if (!clean) {
      return { ok: false as const, locked: false as const };
    }
    const step = verifyTotpCode(totp.secret, clean, totp.last_step);
    if (step !== null) {
      const upd = this.db
        .prepare('UPDATE member_totp SET last_step = ?, failed_attempts = 0, locked_until = NULL WHERE member_id = ? AND last_step < ?')
        .run(step, memberId, step);
      return { ok: upd.changes > 0, locked: false as const };
    }
    const del = this.db
      .prepare('DELETE FROM member_recovery_codes WHERE member_id = ? AND code_hash = ?')
      .run(memberId, hashRecoveryCode(clean));
    if (del.changes > 0) {
      this.db.prepare('UPDATE member_totp SET failed_attempts = 0, locked_until = NULL WHERE member_id = ?').run(memberId);
      return { ok: true as const, locked: false as const };
    }
    const nextAttempts = Number(totp.failed_attempts || 0) + 1;
    if (nextAttempts >= 5) {
      this.db
        .prepare("UPDATE member_totp SET failed_attempts = 0, locked_until = now() + interval '15 minutes' WHERE member_id = ?")
        .run(memberId);
      return { ok: false as const, locked: true as const };
    }
    this.db.prepare('UPDATE member_totp SET failed_attempts = ?, locked_until = NULL WHERE member_id = ?').run(nextAttempts, memberId);
    return { ok: false as const, locked: false as const };
  }

  loginWorkspace({ identifier = '', email = '', password, otpCode }: { identifier?: unknown; email?: unknown; password?: unknown; otpCode?: unknown }) {
    const cleanPassword = String(password || '');
    const { ws, member } = this._resolveAccountByIdentifier(identifier || email || '');

    if (member) {
      if (!member.is_active) {
        throw new HttpError(400, 'Tài khoản nhân viên này đã bị tạm khóa');
      }
      if (!verifyPassword(cleanPassword, member.password_hash)) {
        throw new HttpError(400, 'Số Zalo / Email hoặc mật khẩu không đúng');
      }
      if (!ws) throw new HttpError(404, 'Không tìm thấy xưởng');
      if (ws.is_suspended && ws.id !== 'ws_default') {
        throw forbiddenError('Tài khoản xưởng đang bị tạm khóa vận hành. Vui lòng liên hệ hỗ trợ.');
      }

      const totp = this.db.prepare<Rows.MemberTotpRow>('SELECT * FROM member_totp WHERE member_id = ?').get(member.id);
      if (totp) {
        const cleanOtp = String(otpCode ?? '').trim();
        if (!cleanOtp) {
          return { workspace: null, sessionToken: '', requiresOtp: true as const };
        }
        const attempt = this._tx(() => {
          const freshTotp = this.db.prepare<Rows.MemberTotpRow>('SELECT * FROM member_totp WHERE member_id = ?').get(member.id);
          if (!freshTotp) return { ok: true as const, locked: false as const };
          return this._consumeMemberTotpOrRecovery(member.id, freshTotp, cleanOtp);
        });
        if (!attempt.ok) {
          if (attempt.locked) {
            throw Object.assign(new Error('Thử sai mã OTP quá 5 lần, vui lòng đợi 15 phút rồi thử lại'), { statusCode: 429 });
          }
          throw Object.assign(new Error('Mã xác thực OTP 2 lớp không đúng hoặc đã sử dụng'), { statusCode: 403 });
        }
      }

      if (needsPasswordRehash(member.password_hash)) {
        try {
          this.db.prepare('UPDATE workspace_members SET password_hash = ? WHERE id = ?').run(hashPassword(cleanPassword), member.id);
        } catch {}
      }
      const sessionToken = this._createSession(ws.id, member.id);
      return { workspace: this._sanitizeWorkspace(ws, member), sessionToken, requiresOtp: false as const };
    }

    if (!ws || !verifyPassword(cleanPassword, ws.password_hash)) {
      throw new HttpError(400, 'Số Zalo / Email hoặc mật khẩu không đúng');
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
    return { workspace: this._sanitizeWorkspace(ws, null), sessionToken, requiresOtp: false as const };
  }

  preparePasswordResetEmailOtp(identifier: unknown) {
    return this._tx(() => {
      const { ws, member } = this._resolveAccountByIdentifier(identifier);
      if (!ws || ws.id === 'ws_default' || ws.is_suspended || (member && !member.is_active)) {
        return { shouldSend: false as const };
      }
      const targetEmail = (member ? member.email : ws.owner_email).trim().toLowerCase();
      if (!isDeliverableEmail(targetEmail)) {
        return { shouldSend: false as const };
      }
      const memId = member?.id || '';
      const throttled = this.db
        .prepare("SELECT 1 FROM auth_otp_codes WHERE workspace_id = ? AND member_id = ? AND purpose = 'password_reset' AND created_at > now() - interval '60 seconds' LIMIT 1")
        .get(ws.id, memId);
      if (throttled) {
        return { shouldSend: false as const, throttled: true as const };
      }

      this.db
        .prepare("UPDATE auth_otp_codes SET consumed_at = now() WHERE workspace_id = ? AND member_id = ? AND purpose = 'password_reset' AND consumed_at IS NULL")
        .run(ws.id, memId);

      const otpId = uid('otp_');
      const code = generateNumericOtp();
      this.db
        .prepare(`
          INSERT INTO auth_otp_codes (id, workspace_id, member_id, target_email, purpose, code_hash, expires_at)
          VALUES (?, ?, ?, ?, 'password_reset', ?, now() + interval '10 minutes')
        `)
        .run(otpId, ws.id, memId, targetEmail, hashOtpCode(otpId, code));

      return { shouldSend: true as const, otpId, to: targetEmail, workspaceName: ws.name, code };
    });
  }

  markOtpSendFailed(otpId: string) {
    this.db.prepare('DELETE FROM auth_otp_codes WHERE id = ?').run(otpId);
  }

  resetPasswordWithOtp({ identifier, method = 'email', code, newPassword }: { identifier?: unknown; method?: unknown; code?: unknown; newPassword?: unknown }) {
    const cleanCode = String(code || '').trim();
    const cleanNewPass = String(newPassword || '');
    const cleanMethod = method === 'totp' ? 'totp' : 'email';
    if (cleanNewPass.length < 6 || cleanNewPass.length > 256) {
      throw Object.assign(new Error('Mật khẩu mới phải từ 6 đến 256 ký tự'), { statusCode: 400 });
    }
    if (!cleanCode) {
      throw Object.assign(new Error('Vui lòng nhập mã xác thực OTP'), { statusCode: 400 });
    }

    const outcome = this._tx(() => {
      const { ws, member } = this._resolveAccountByIdentifier(identifier);
      if (!ws || ws.id === 'ws_default' || ws.is_suspended || (member && !member.is_active)) {
        return { ok: false as const };
      }

      if (cleanMethod === 'totp') {
        if (!member) return { ok: false as const };
        const totp = this.db.prepare<Rows.MemberTotpRow>('SELECT * FROM member_totp WHERE member_id = ?').get(member.id);
        if (!totp || !this._consumeMemberTotpOrRecovery(member.id, totp, cleanCode).ok) {
          return { ok: false as const };
        }
      } else {
        const memId = member?.id || '';
        const row = this.db.prepare<Rows.AuthOtpCodesRow>(`
          SELECT * FROM auth_otp_codes
          WHERE workspace_id = ? AND member_id = ? AND purpose = 'password_reset'
            AND consumed_at IS NULL AND expires_at > now()
          ORDER BY created_at DESC LIMIT 1
        `).get(ws.id, memId);
        if (!row) return { ok: false as const };
        if (!verifyOtpHash(row.id, cleanCode, row.code_hash)) {
          const nextAttempts = row.attempts + 1;
          this.db.prepare(`
            UPDATE auth_otp_codes
            SET attempts = ?, consumed_at = CASE WHEN ? >= 5 THEN now() ELSE consumed_at END
            WHERE id = ?
          `).run(nextAttempts, nextAttempts, row.id);
          return { ok: false as const };
        }
        this.db.prepare('UPDATE auth_otp_codes SET consumed_at = now() WHERE id = ?').run(row.id);
      }

      const nextHash = hashPassword(cleanNewPass);
      if (member) {
        this.db.prepare('UPDATE workspace_members SET password_hash = ? WHERE id = ?').run(nextHash, member.id);
        if (member.role === 'owner') {
          this.db.prepare('UPDATE workspaces SET password_hash = ? WHERE id = ?').run(nextHash, ws.id);
          this.db.prepare("DELETE FROM sessions WHERE member_id = ? OR (workspace_id = ? AND member_id = '')").run(member.id, ws.id);
        } else {
          this.db.prepare('DELETE FROM sessions WHERE member_id = ?').run(member.id);
        }
      } else {
        this.db.prepare('UPDATE workspaces SET password_hash = ? WHERE id = ?').run(nextHash, ws.id);
        this.db.prepare("DELETE FROM sessions WHERE workspace_id = ? AND member_id = ''").run(ws.id);
      }
      return { ok: true as const };
    });

    if (!outcome.ok) {
      throw Object.assign(new Error('Thông tin tài khoản hoặc mã xác thực OTP không hợp lệ hoặc đã hết hạn'), { statusCode: 400 });
    }
    return true;
  }

  _verifyMemberPassword(workspace: Workspace, currentPassword: unknown) {
    const cleanPass = String(currentPassword || '');
    const memId = workspace.current_member?.id;
    if (memId) {
      const mem = this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ?').get(memId);
      if (!mem || !verifyPassword(cleanPass, mem.password_hash)) {
        throw Object.assign(new Error('Mật khẩu hiện tại không đúng'), { statusCode: 400 });
      }
      return { mem, ws: this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id)! };
    }
    const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    if (!ws || !verifyPassword(cleanPass, ws.password_hash)) {
      throw Object.assign(new Error('Mật khẩu hiện tại không đúng'), { statusCode: 400 });
    }
    return { mem: null, ws };
  }

  _ensureActorMember(workspace: Workspace) {
    const memId = workspace.current_member?.id;
    if (memId) {
      const mem = this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?').get(memId, workspace.id);
      if (mem) return mem;
    }
    const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    if (!ws) throw new HttpError(404, 'Không tìm thấy xưởng');
    const existingOwner = this.db
      .prepare<Rows.WorkspaceMembersRow>("SELECT * FROM workspace_members WHERE workspace_id = ? AND role = 'owner' ORDER BY created_at ASC LIMIT 1")
      .get(ws.id);
    if (existingOwner) {
      this.db.prepare("UPDATE sessions SET member_id = ? WHERE workspace_id = ? AND member_id = ''").run(existingOwner.id, ws.id);
      return existingOwner;
    }
    const newMemId = uid('mem_');
    const fallbackEmail = ws.owner_email || `${ws.id}@zalo.chotmau.local`;
    this.db.prepare(`
      INSERT INTO workspace_members (id, workspace_id, name, email, password_hash, role, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, 'owner', 1, ?)
    `).run(newMemId, ws.id, `${ws.name} (Chủ xưởng)`, fallbackEmail, ws.password_hash, ws.created_at || nowIso());
    this.db.prepare("UPDATE sessions SET member_id = ? WHERE workspace_id = ? AND member_id = ''").run(newMemId, ws.id);
    return this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ?').get(newMemId)!;
  }

  updateRecoveryEmail(workspace: Workspace, { email, currentPassword }: { email?: unknown; currentPassword?: unknown }) {
    if (workspace.is_demo) {
      throw new HttpError(400, 'Không thể đổi email của tài khoản Demo dùng chung');
    }
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!isDeliverableEmail(cleanEmail)) {
      throw Object.assign(new Error('Vui lòng nhập địa chỉ Email hợp lệ để nhận mã OTP'), { statusCode: 400 });
    }
    const { mem } = this._verifyMemberPassword(workspace, currentPassword);

    return this._tx(() => {
      const targetMem = mem || this._ensureActorMember(workspace);
      const dupMem = this.db.prepare<{ id: string }>('SELECT id FROM workspace_members WHERE email = ?').get(cleanEmail);
      if (dupMem && dupMem.id !== targetMem.id) {
        throw new HttpError(400, 'Email này đã được sử dụng bởi tài khoản khác');
      }
      const dupWs = this.db.prepare<{ id: string }>('SELECT id FROM workspaces WHERE owner_email = ?').get(cleanEmail);
      if (dupWs && (dupWs.id !== workspace.id || targetMem.role !== 'owner')) {
        throw new HttpError(400, 'Email này đã được sử dụng bởi xưởng khác');
      }

      this.db.prepare('UPDATE workspace_members SET email = ? WHERE id = ?').run(cleanEmail, targetMem.id);
      if (targetMem.role === 'owner') {
        this.db.prepare('UPDATE workspaces SET owner_email = ? WHERE id = ?').run(cleanEmail, workspace.id);
      }
      this.db
        .prepare("UPDATE auth_otp_codes SET consumed_at = now() WHERE workspace_id = ? AND member_id IN (?, '') AND consumed_at IS NULL")
        .run(workspace.id, targetMem.id);
      const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
      const updatedMem = this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ?').get(targetMem.id) || null;
      return this._sanitizeWorkspace(ws, updatedMem);
    });
  }

  beginMemberTotpSetup(workspace: Workspace) {
    if (workspace.is_demo) {
      throw new HttpError(400, 'Không hỗ trợ bật 2FA cho tài khoản Demo dùng chung');
    }
    const member = this._tx(() => this._ensureActorMember(workspace));
    const existing = this.db.prepare('SELECT 1 FROM member_totp WHERE member_id = ?').get(member.id);
    if (existing) {
      throw new HttpError(400, 'Tài khoản này đã bật xác thực 2 lớp OTP');
    }

    const now = Date.now();
    for (const [k, entry] of this._totpSetups.entries()) {
      if (entry.expires <= now || entry.memberId === member.id) {
        this._totpSetups.delete(k);
      }
    }
    if (this._totpSetups.size > 1000) this._totpSetups.clear();

    const setupToken = crypto.randomBytes(24).toString('hex');
    const { secret, secretBase32, otpauthUrl } = generateTotpSecret(member.email || workspace.name);
    this._totpSetups.set(setupToken, {
      memberId: member.id,
      workspaceId: workspace.id,
      secret,
      expires: now + 10 * 60 * 1000,
    });
    return { setupToken, secret: secretBase32, otpauthUrl };
  }

  enableMemberTotp(workspace: Workspace, { setupToken, code, currentPassword }: { setupToken?: unknown; code?: unknown; currentPassword?: unknown }) {
    if (workspace.is_demo) {
      throw new HttpError(400, 'Không hỗ trợ bật 2FA cho tài khoản Demo dùng chung');
    }
    const { mem } = this._verifyMemberPassword(workspace, currentPassword);
    const member = mem || this._tx(() => this._ensureActorMember(workspace));
    const tokenKey = String(setupToken || '').trim();
    const pending = this._totpSetups.get(tokenKey);
    if (!pending || pending.expires <= Date.now() || pending.memberId !== member.id || pending.workspaceId !== workspace.id) {
      throw Object.assign(new Error('Phiên thiết lập OTP 2 lớp đã hết hạn, vui lòng tạo lại mã mới'), { statusCode: 400 });
    }
    const step = verifyTotpCode(pending.secret, String(code || ''), -1);
    if (step === null) {
      throw Object.assign(new Error('Mã OTP 6 số từ ứng dụng Authenticator không đúng'), { statusCode: 400 });
    }

    const recoveryCodes = generateRecoveryCodes(6);
    const updatedWorkspace = this._tx(() => {
      if (this.db.prepare('SELECT 1 FROM member_totp WHERE member_id = ?').get(member.id)) {
        throw new HttpError(400, 'Tài khoản này đã bật xác thực 2 lớp OTP');
      }
      this.db
        .prepare('INSERT INTO member_totp (member_id, workspace_id, secret, last_step) VALUES (?, ?, ?, ?)')
        .run(member.id, workspace.id, pending.secret, step);
      this.db.prepare('DELETE FROM member_recovery_codes WHERE member_id = ?').run(member.id);
      const insertRec = this.db.prepare('INSERT INTO member_recovery_codes (code_hash, member_id, workspace_id) VALUES (?, ?, ?)');
      for (const rec of recoveryCodes) {
        insertRec.run(hashRecoveryCode(rec), member.id, workspace.id);
      }
      const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
      const freshMem = this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ?').get(member.id);
      return this._sanitizeWorkspace(ws, freshMem);
    });
    this._totpSetups.delete(tokenKey);
    return { recoveryCodes, workspace: updatedWorkspace };
  }

  disableMemberTotp(workspace: Workspace, { currentPassword, code }: { currentPassword?: unknown; code?: unknown }) {
    if (workspace.is_demo) {
      throw new HttpError(400, 'Không áp dụng cho tài khoản Demo dùng chung');
    }
    const { mem } = this._verifyMemberPassword(workspace, currentPassword);
    if (!mem) {
      throw new HttpError(400, 'Tài khoản chưa bật xác thực 2 lớp OTP');
    }
    const cleanCode = String(code || '').trim();
    const outcome = this._tx(() => {
      const totp = this.db.prepare<Rows.MemberTotpRow>('SELECT * FROM member_totp WHERE member_id = ?').get(mem.id);
      if (!totp) return { status: 'missing' as const };
      const attempt = this._consumeMemberTotpOrRecovery(mem.id, totp, cleanCode);
      if (!attempt.ok) return { status: attempt.locked ? 'locked' as const : 'bad' as const };
      this.db.prepare('DELETE FROM member_totp WHERE member_id = ?').run(mem.id);
      this.db.prepare('DELETE FROM member_recovery_codes WHERE member_id = ?').run(mem.id);
      const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
      const freshMem = this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ?').get(mem.id);
      return { status: 'ok' as const, workspace: this._sanitizeWorkspace(ws, freshMem) };
    });
    if (outcome.status === 'missing') throw new HttpError(400, 'Tài khoản chưa bật xác thực 2 lớp OTP');
    if (outcome.status === 'locked') throw Object.assign(new Error('Thử sai mã OTP quá 5 lần, vui lòng đợi 15 phút rồi thử lại'), { statusCode: 429 });
    if (outcome.status === 'bad') throw Object.assign(new Error('Mã OTP 6 số hoặc mã khôi phục không đúng'), { statusCode: 403 });
    return { workspace: outcome.workspace };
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
    if (!ws) throw new HttpError(404, 'Không tìm thấy tài khoản demo');
    const ownerMem = this.db
      .prepare<Rows.WorkspaceMembersRow>("SELECT * FROM workspace_members WHERE workspace_id = ? AND role = 'owner' LIMIT 1")
      .get(ws.id);
    const sessionToken = this._createSession(ws.id, ownerMem?.id || '');
    return { workspace: this._sanitizeWorkspace(ws, ownerMem || null), sessionToken };
  }

  resetDemo() {
    if (!this.uploadsDir) throw new HttpError(400, 'Không hỗ trợ reset');
    resetDemoWorkspace(this.db, this.uploadsDir);
    const ws = this.db.prepare<Rows.WorkspacesRow>("SELECT * FROM workspaces WHERE id = 'ws_default'").get();
    if (!ws) throw new HttpError(404, 'Không tìm thấy xưởng');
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
      throw new HttpError(400, 'Không thể đổi mật khẩu tài khoản Demo dùng chung');
    }
    const next = String(newPassword || '');
    if (next.length < 6) throw new HttpError(400, 'Mật khẩu mới phải có ít nhất 6 ký tự');

    const memId = workspace.current_member?.id;
    if (memId) {
      const mem = this.db.prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ?').get(memId);
      if (!mem || !verifyPassword(String(currentPassword || ''), mem.password_hash)) {
        throw new HttpError(400, 'Mật khẩu hiện tại không đúng');
      }
      const nextHash = hashPassword(next);
      return this._tx(() => {
        this.db.prepare('UPDATE workspace_members SET password_hash = ? WHERE id = ?').run(nextHash, memId);
        if (mem.role === 'owner') {
          this.db.prepare('UPDATE workspaces SET password_hash = ? WHERE id = ?').run(nextHash, workspace.id);
        }
        this.db.prepare('DELETE FROM sessions WHERE member_id = ?').run(memId);
        const sessionToken = this._createSession(workspace.id, memId);
        return { sessionToken };
      });
    }

    const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    if (!ws || !verifyPassword(String(currentPassword || ''), ws.password_hash)) {
      throw new HttpError(400, 'Mật khẩu hiện tại không đúng');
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
      throw new HttpError(400, 'Không thể xóa tài khoản Demo dùng chung');
    }
    const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    if (!ws || !verifyPassword(String(password || ''), ws.password_hash)) {
      throw new HttpError(400, 'Mật khẩu xác nhận không đúng');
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
    if (!cleanName) throw new HttpError(400, 'Vui lòng nhập tên nhân viên');
    if (!cleanEmail || !cleanEmail.includes('@')) throw new HttpError(400, 'Vui lòng nhập email hợp lệ');
    if (cleanPassword.length < 6) throw new HttpError(400, 'Mật khẩu nhân viên tối thiểu 6 ký tự');

    const existsWs = this.db.prepare<{ id: string }>('SELECT id FROM workspaces WHERE owner_email = ?').get(cleanEmail);
    const existsMem = this.db.prepare<{ id: string }>('SELECT id FROM workspace_members WHERE email = ?').get(cleanEmail);
    if (existsWs || existsMem) throw new HttpError(400, 'Email này đã được sử dụng');

    const count = this.db
      .prepare<{ count: number }>('SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ? AND is_active = 1')
      .get(workspace.id);
    if ((count?.count || 0) >= MAX_ACTIVE_MEMBERS) {
      throw new HttpError(400, `Mỗi xưởng hỗ trợ tối đa ${MAX_ACTIVE_MEMBERS} tài khoản đang hoạt động`);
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
      throw new HttpError(400, 'Không thể tự khóa tài khoản của chính mình');
    }
    const mem = this.db
      .prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?')
      .get(memberId, workspace.id);
    if (!mem) throw new HttpError(404, 'Không tìm thấy nhân viên');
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
      throw new HttpError(400, 'Không thể tự xóa tài khoản của chính mình');
    }
    const mem = this.db
      .prepare<Rows.WorkspaceMembersRow>('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?')
      .get(memberId, workspace.id);
    if (!mem) throw new HttpError(404, 'Không tìm thấy nhân viên');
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
    return this._tx(() => {
      const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
      if (!ws) throw new HttpError(404, 'Không tìm thấy xưởng');
      const cleanName = String(name ?? ws.name).trim() || ws.name;
      const cleanPhone = String(phone ?? ws.phone).trim();
      const normPhone = normalizePhone(cleanPhone);
      if (normPhone.length >= 9) {
        const altPhone = normPhone.startsWith('0') ? `84${normPhone.slice(1)}` : normPhone;
        const dupPhoneWs = this.db
          .prepare<{ id: string }>("SELECT id FROM workspaces WHERE id <> ? AND regexp_replace(phone, '[^0-9]', '', 'g') IN (?, ?) LIMIT 1")
          .get(workspace.id, normPhone, altPhone);
        const dupSynthetic = this.db
          .prepare<{ id: string }>('SELECT id FROM workspace_members WHERE workspace_id <> ? AND email = ? LIMIT 1')
          .get(workspace.id, `${normPhone}@zalo.chotmau.local`);
        if (dupPhoneWs || dupSynthetic) {
          throw new HttpError(400, 'Số Zalo / SĐT này đã được đăng ký bởi xưởng khác');
        }
      }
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
    });
  }

  requestUpgrade(workspace: Workspace, { contactPhone = '', note = '', term = '1m' }: { contactPhone?: unknown; note?: string; term?: string }) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được gửi yêu cầu nâng cấp gói');
    }
    const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    if (!ws) throw new HttpError(404, 'Không tìm thấy xưởng');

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
