import { HttpError } from './http-error.js';
import type * as Rows from './postgres/rows.js';
import path from 'node:path';
import { verifyPassword } from './auth.js';
import { WorkspaceStore } from './store-workspace.js';
import type { Workspace } from './store-base.js';
import {
  validateSignaturePng,
  pinCookiePayload,
  isPinUnlocked,
  nowIso,
  uid,
  generateShareToken,
  generateVerificationCode,
  normalizePages,
  validatePinOrEmpty,
  mediaUrlFor,
  forbiddenError,
  canViewFinanceRole,
  isClosedProjectStatus,
} from './store-helpers.js';

export { FREE_PLAN_LIMIT, FREE_STORAGE_LIMIT_BYTES, MAX_PAGES_PER_VERSION, MAX_ACTIVE_MEMBERS } from './store-helpers.js';

interface ProjectInput {
  title?: string;
  clientName?: string;
  clientPhone?: string;
  category?: string;
  imagePath?: unknown;
  pages?: unknown;
  note?: string;
  depositAmount?: unknown;
  specSize?: unknown;
  specMaterial?: unknown;
  specQuantity?: unknown;
  specFinishing?: unknown;
  installAddress?: unknown;
  totalAmount?: unknown;
  hidePrice?: unknown;
  internalNote?: unknown;
  dueDate?: unknown;
  watermarkEnabled?: unknown;
  accessPin?: unknown;
}

interface AnnotationInput {
  pageId?: string;
  xPercent?: unknown;
  yPercent?: unknown;
  authorName?: unknown;
  content?: unknown;
}

interface AuthoredAnnotation extends AnnotationInput {
  authorRole?: string;
}

interface ApprovalInput {
  versionId?: string;
  approverName?: unknown;
  approverPhone?: string;
  note?: string;
  signatureData?: string;
}

export class ChotMauStore extends WorkspaceStore {
  listProjects(workspaceId: string, viewerRole = 'owner') {
    const canSeeFinance = canViewFinanceRole(viewerRole);
    const rows = this.db
      .prepare<Rows.ProjectsRow & { version_count: number; latest_version_number: number; latest_image_path: string; open_pin_count: number }>(`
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

  getProjectDetailById(workspaceId: string, projectId: string, viewerRole = 'owner') {
    const project = this.db
      .prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
      .get(projectId, workspaceId);
    if (!project) return null;
    return this._hydrateProject(project, 'studio', viewerRole);
  }

  _assertWorkspaceActive(workspaceId: string) {
    const wsCheck = this.db.prepare<{ id: string; is_suspended: number }>('SELECT id, is_suspended FROM workspaces WHERE id = ?').get(workspaceId);
    if (wsCheck?.is_suspended && wsCheck.id !== 'ws_default') {
      throw forbiddenError('Xưởng cung cấp phiếu duyệt này đang tạm ngưng hoạt động');
    }
  }

  getProjectDetailByToken(shareToken: string, unlockedValue: string | null = null) {
    const project = this.db.prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE share_token = ?').get(shareToken);
    if (!project) return null;

    this._assertWorkspaceActive(project.workspace_id);

    if (!isPinUnlocked(project, unlockedValue)) {
      const wsRaw = this.db.prepare<{ id: string; name: string; phone: string; tagline: string }>('SELECT id, name, phone, tagline FROM workspaces WHERE id = ?').get(project.workspace_id);
      return {
        lockedByPin: true as const,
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

  verifySharePin(shareToken: string, pin: unknown) {
    const project = this.db.prepare<{ id: string; workspace_id: string; share_token: string; pin_hash: string }>('SELECT id, workspace_id, share_token, pin_hash FROM projects WHERE share_token = ?').get(shareToken);
    if (!project) throw new HttpError(400, 'Link duyệt mẫu không tồn tại');
    this._assertWorkspaceActive(project.workspace_id);
    if (!project.pin_hash) {
      return { projectId: project.id, shareToken: project.share_token, cookiePayload: pinCookiePayload(project) };
    }
    if (!verifyPassword(String(pin || '').trim(), project.pin_hash)) {
      const err: Error & { code?: string; statusCode?: number } = new Error('Mã PIN không đúng');
      err.statusCode = 403;
      throw err;
    }
    return { projectId: project.id, shareToken: project.share_token, cookiePayload: pinCookiePayload(project) };
  }

  resolveStudioMedia(workspaceId: string, projectId: string, filename: string) {
    const safeName = path.posix.basename(String(filename || ''));
    const project = this.db
      .prepare<{ id: string }>('SELECT id FROM projects WHERE id = ? AND workspace_id = ?')
      .get(projectId, workspaceId);
    if (!project) return null;
    const expectedPath = `/uploads/${safeName}`;
    const ver = this.db
      .prepare<{ id: string }>('SELECT id FROM versions WHERE project_id = ? AND image_path = ? LIMIT 1')
      .get(projectId, expectedPath);
    if (ver) return safeName;

    const page = this.db
      .prepare<{ id: string }>(`
        SELECT vp.id FROM version_pages vp
        JOIN versions v ON v.id = vp.version_id
        WHERE v.project_id = ? AND vp.image_path = ?
        LIMIT 1
      `)
      .get(projectId, expectedPath);
    return page ? safeName : null;
  }

  resolveShareMedia(shareToken: string, filename: string, unlockedValue: string | null = null) {
    const safeName = path.posix.basename(String(filename || ''));
    const project = this.db
      .prepare<{ id: string; workspace_id: string; pin_hash: string }>('SELECT id, workspace_id, pin_hash FROM projects WHERE share_token = ?')
      .get(shareToken);
    if (!project) return null;
    this._assertWorkspaceActive(project.workspace_id);
    if (!isPinUnlocked(project, unlockedValue)) {
      const err: Error & { code?: string; statusCode?: number } = new Error('Vui lòng nhập mã PIN để xem mẫu');
      err.statusCode = 403;
      throw err;
    }
    const expectedPath = `/uploads/${safeName}`;
    const ver = this.db
      .prepare<{ id: string }>('SELECT id FROM versions WHERE project_id = ? AND image_path = ? LIMIT 1')
      .get(project.id, expectedPath);
    if (ver) return safeName;

    const page = this.db
      .prepare<{ id: string }>(`
        SELECT vp.id FROM version_pages vp
        JOIN versions v ON v.id = vp.version_id
        WHERE v.project_id = ? AND vp.image_path = ?
        LIMIT 1
      `)
      .get(project.id, expectedPath);
    return page ? safeName : null;
  }

  _hydrateProject(project: Rows.ProjectsRow, mode = 'studio', viewerRole = 'owner') {
    const wsRaw = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(project.workspace_id);
    const workspace = wsRaw
      ? {
          id: wsRaw.id,
          name: wsRaw.name,
          phone: wsRaw.phone,
          tagline: wsRaw.tagline,
          plan: this._effectivePlan(wsRaw).plan,
          bank_bin: wsRaw.bank_bin || '',
          bank_account: wsRaw.bank_account || '',
          bank_owner: wsRaw.bank_owner || '',
        }
      : null;

    const mediaKey = mode === 'studio' ? project.id : project.share_token;
    const versions = this.db
      .prepare<Rows.VersionsRow>('SELECT * FROM versions WHERE project_id = ? ORDER BY version_number ASC')
      .all(project.id);

    const hydratedVersions = versions.map((v) => {
      const rawPages = this.db
        .prepare<Rows.VersionPagesRow>('SELECT * FROM version_pages WHERE version_id = ? ORDER BY page_number ASC')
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
        .prepare<Rows.AnnotationsRow>('SELECT * FROM annotations WHERE version_id = ? ORDER BY pin_number ASC')
        .all(v.id)
        .map((a) => ({
          ...a,
          page_id: a.page_id || pages[0]?.id || '',
          replies: this.db
            .prepare<Rows.AnnotationRepliesRow>('SELECT * FROM annotation_replies WHERE annotation_id = ? ORDER BY created_at ASC')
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
      .prepare<Rows.ApprovalsRow>('SELECT * FROM approvals WHERE project_id = ? ORDER BY approved_at DESC LIMIT 1')
      .get(project.id) || null;

    const logs = this.db
      .prepare<Rows.AuditLogsRow>('SELECT * FROM audit_logs WHERE project_id = ? ORDER BY created_at DESC LIMIT 30')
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
      lockedByPin: false as const,
      workspace,
      versions: hydratedVersions,
      approval: maskedApproval,
      logs,
    };
  }

  _insertVersionPages(versionId: string, normalizedPages: ReturnType<typeof normalizePages>) {
    for (const pg of normalizedPages) {
      this.db
        .prepare('INSERT INTO version_pages (id, version_id, page_number, label, image_path) VALUES (?, ?, ?, ?, ?)')
        .run(uid('pg_'), versionId, pg.pageNumber, pg.label, pg.imagePath);
    }
  }

  createProject(workspace: Workspace, {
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
  }: ProjectInput) {
    if (!title?.trim()) throw new HttpError(400, 'Vui lòng nhập tên sản phẩm / hạng mục');
    if (!clientName?.trim()) throw new HttpError(400, 'Vui lòng nhập tên khách hàng');
    const isOwner = workspace.current_member?.role === 'owner';
    const deposit = Math.max(0, Math.round(Number(depositAmount) || 0));
    const total = Math.max(0, Math.round(Number(totalAmount) || 0));
    if (!isOwner && (total > 0 || deposit > 0 || String(accessPin || '').trim())) {
      throw forbiddenError('Chỉ chủ xưởng mới được đặt tổng giá trị, tiền cọc hoặc mã PIN bảo vệ link');
    }
    if (!canViewFinanceRole(workspace.current_member?.role) && Boolean(hidePrice)) {
      throw forbiddenError('Chỉ chủ xưởng hoặc kế toán mới được thay đổi chế độ ẩn giá');
    }
    const normalizedPages = normalizePages({ pages, imagePath });
    const pinHash = validatePinOrEmpty(accessPin);
    const depositStatus = deposit > 0 ? 'pending' : 'none';
    const actor = workspace.current_member?.name || workspace.name;

    return this._tx(() => {
      const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
      if (!ws) throw new HttpError(404, 'Không tìm thấy xưởng');
      this._assertQuotaAvailable(ws);
      this._assertOwnedUploads(ws.id, normalizedPages);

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

  updateProject(workspace: Workspace, projectId: string, data: Record<string, unknown>) {
    const actor = workspace.current_member?.name || workspace.name;
    const isOwner = workspace.current_member?.role === 'owner';
    return this._tx(() => {
      const project = this.db
        .prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new HttpError(404, 'Không tìm thấy dự án');
      if (isClosedProjectStatus(project.status)) {
        throw new HttpError(400, 'Không thể sửa đơn đã chốt duyệt, đã hoàn tất hoặc đã hủy');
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
      if (!canViewFinanceRole(workspace.current_member?.role) && data.hidePrice !== undefined && Boolean(data.hidePrice) !== Boolean(project.hide_price)) {
        throw forbiddenError('Chỉ chủ xưởng hoặc kế toán mới được thay đổi chế độ ẩn giá');
      }

      const title = String(data.title ?? project.title).trim();
      const clientName = String(data.clientName ?? project.client_name).trim();
      if (!title || !clientName) throw new HttpError(400, 'Tên đơn và tên khách hàng không được để trống');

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

  duplicateProject(workspace: Workspace, projectId: string) {
    const actor = workspace.current_member?.name || workspace.name;
    return this._tx(() => {
      const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
      if (!ws) throw new HttpError(404, 'Không tìm thấy xưởng');
      this._assertQuotaAvailable(ws);

      const src = this.db
        .prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!src) throw new HttpError(404, 'Không tìm thấy đơn gốc để nhân bản');

      const latestVer = this.db
        .prepare<Rows.VersionsRow>('SELECT * FROM versions WHERE project_id = ? ORDER BY version_number DESC LIMIT 1')
        .get(projectId);
      if (!latestVer) throw new HttpError(400, 'Đơn gốc không có file mẫu');

      const srcPages = this.db
        .prepare<Rows.VersionPagesRow>('SELECT * FROM version_pages WHERE version_id = ? ORDER BY page_number ASC')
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

  cancelProject(workspace: Workspace, projectId: string, { reason = '' }: { reason?: unknown } = {}) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới có quyền hủy đơn hàng');
    }
    const actor = workspace.current_member?.name || workspace.name;
    return this._tx(() => {
      const project = this.db
        .prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new HttpError(404, 'Không tìm thấy dự án');
      if (project.status === 'approved' || project.status === 'completed') {
        throw new HttpError(400, 'Đơn đã chốt duyệt chứng cứ không thể hủy');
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

  rotateShareToken(workspace: Workspace, projectId: string) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được thu hồi và đổi link duyệt mẫu');
    }
    const actor = workspace.current_member?.name || workspace.name;
    return this._tx(() => {
      const project = this.db
        .prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new HttpError(404, 'Không tìm thấy dự án');

      const newToken = generateShareToken();
      const ts = nowIso();
      this.db
        .prepare('UPDATE projects SET share_token = ?, updated_at = ? WHERE id = ?')
        .run(newToken, ts, projectId);

      this._addLog(projectId, 'link_rotated', actor, 'Thu hồi link cũ và tạo link duyệt mẫu mới');
      return this.getProjectDetailById(workspace.id, projectId, workspace.current_member?.role);
    });
  }

  addVersion(workspace: Workspace, projectId: string, { imagePath, pages, note = '' }: { imagePath?: unknown; pages?: unknown; note?: string }) {
    const normalizedPages = normalizePages({ pages, imagePath });
    const actor = workspace.current_member?.name || workspace.name;

    return this._tx(() => {
      const ws = this.db.prepare<Rows.WorkspacesRow>('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
      if (ws) this._assertStorageQuota(ws);
      const project = this.db
        .prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new HttpError(404, 'Không tìm thấy dự án');
      if (isClosedProjectStatus(project.status)) {
        throw new HttpError(400, 'Đơn hàng đã khóa hoặc đã hủy, không thể tải thêm phiên bản');
      }
      this._assertOwnedUploads(workspace.id, normalizedPages);

      const latest = this.db
        .prepare<{ max_ver: number }>('SELECT MAX(version_number) AS max_ver FROM versions WHERE project_id = ?')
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

  addStudioAnnotation(workspace: Workspace, versionId: string, { pageId = '', xPercent, yPercent, authorName, content }: AnnotationInput) {
    const version = this.db.prepare<Rows.VersionsRow>('SELECT * FROM versions WHERE id = ?').get(versionId);
    if (!version) throw new HttpError(404, 'Không tìm thấy phiên bản');
    const project = this.db
      .prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
      .get(version.project_id, workspace.id);
    if (!project) throw new HttpError(404, 'Không tìm thấy đơn hàng');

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

  addClientAnnotationByToken(shareToken: string, versionId: string, { pageId = '', xPercent, yPercent, authorName, content }: AnnotationInput, unlockedValue: string | null = null) {
    const project = this.db.prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE share_token = ?').get(shareToken);
    if (!project) throw new HttpError(400, 'Link duyệt mẫu không tồn tại');
    this._assertWorkspaceActive(project.workspace_id);
    if (!isPinUnlocked(project, unlockedValue)) {
      const err: Error & { code?: string; statusCode?: number } = new Error('Vui lòng nhập mã PIN để góp ý');
      err.statusCode = 403;
      throw err;
    }
    const version = this.db
      .prepare<Rows.VersionsRow>('SELECT * FROM versions WHERE id = ? AND project_id = ?')
      .get(versionId, project.id);
    if (!version) throw new HttpError(404, 'Không tìm thấy phiên bản thuộc đơn này');

    return this._insertAnnotation(project, version, {
      pageId,
      xPercent,
      yPercent,
      authorName: authorName || project.client_name || 'Khách hàng',
      authorRole: 'client',
      content,
    });
  }

  _insertAnnotation(project: Rows.ProjectsRow, version: Rows.VersionsRow, { pageId = '', xPercent, yPercent, authorName, authorRole, content }: AuthoredAnnotation) {
    const cleanContent = String(content || '').trim();
    const cleanAuthor = String(authorName || '').trim() || 'Khách hàng';
    if (!cleanContent) throw new HttpError(400, 'Nội dung ghi chú không được để trống');

    const rawX = Number(xPercent);
    const rawY = Number(yPercent);
    const x = Math.max(0, Math.min(100, Number.isFinite(rawX) ? rawX : 50));
    const y = Math.max(0, Math.min(100, Number.isFinite(rawY) ? rawY : 50));

    return this._tx(() => {
      const freshVer = this.db.prepare<Rows.VersionsRow>('SELECT * FROM versions WHERE id = ?').get(version.id);
      const freshPrj = this.db.prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ?').get(project.id);
      if (!freshVer || freshVer.is_locked) {
        throw new HttpError(400, 'Phiên bản này đã bị khóa, không thể thêm ghi chú mới');
      }
      if (!freshPrj || isClosedProjectStatus(freshPrj.status)) {
        throw new HttpError(400, 'Dự án đã chốt duyệt hoặc đã hủy');
      }

      let resolvedPage = null;
      if (pageId) {
        resolvedPage = this.db
          .prepare<Rows.VersionPagesRow>('SELECT * FROM version_pages WHERE id = ? AND version_id = ?')
          .get(pageId, freshVer.id);
        if (!resolvedPage) throw new HttpError(400, 'Trang maket không thuộc phiên bản này');
      } else {
        resolvedPage = this.db
          .prepare<Rows.VersionPagesRow>('SELECT * FROM version_pages WHERE version_id = ? ORDER BY page_number ASC LIMIT 1')
          .get(freshVer.id);
      }

      const maxPin = this.db
        .prepare<{ max_pin: number }>('SELECT MAX(pin_number) AS max_pin FROM annotations WHERE version_id = ?')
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

      return this.db.prepare<Rows.AnnotationsRow>('SELECT * FROM annotations WHERE id = ?').get(annId);
    });
  }

  toggleAnnotationStatus(workspace: Workspace, annotationId: string, nextStatus: unknown) {
    const ann = this.db.prepare<Rows.AnnotationsRow>('SELECT * FROM annotations WHERE id = ?').get(annotationId);
    if (!ann) throw new HttpError(404, 'Không tìm thấy ghim ghi chú');

    const version = this.db.prepare<Rows.VersionsRow>('SELECT * FROM versions WHERE id = ?').get(ann.version_id);
    if (!version) throw new HttpError(404, 'Không tìm thấy phiên bản');
    const project = this.db
      .prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
      .get(version.project_id, workspace.id);
    if (!project) throw new HttpError(404, 'Không tìm thấy ghim ghi chú');
    if (isClosedProjectStatus(project.status)) {
      throw new HttpError(400, 'Dự án đã chốt duyệt hoặc đã hủy, không thể thay đổi trạng thái ghi chú');
    }

    const status = nextStatus === 'resolved' ? 'resolved' : 'open';
    return this._tx(() => {
      this.db.prepare('UPDATE annotations SET status = ? WHERE id = ?').run(status, annotationId);
      this.db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(nowIso(), project.id);
      return this.db.prepare<Rows.AnnotationsRow>('SELECT * FROM annotations WHERE id = ?').get(annotationId);
    });
  }

  addAnnotationReply(workspace: Workspace, annotationId: string, { content }: { content?: unknown }) {
    const clean = String(content || '').trim();
    if (!clean) throw new HttpError(400, 'Nội dung trả lời không được để trống');
    const ann = this.db.prepare<Rows.AnnotationsRow>('SELECT * FROM annotations WHERE id = ?').get(annotationId);
    if (!ann) throw new HttpError(404, 'Không tìm thấy ghim ghi chú');
    const version = this.db.prepare<Rows.VersionsRow>('SELECT * FROM versions WHERE id = ?').get(ann.version_id);
    if (!version) throw new HttpError(404, 'Không tìm thấy phiên bản');
    const project = this.db
      .prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
      .get(version.project_id, workspace.id);
    if (!project) throw new HttpError(404, 'Không tìm thấy đơn hàng');
    if (project.status === 'cancelled') {
      throw new HttpError(400, 'Đơn hàng đã hủy');
    }

    const actor = workspace.current_member?.name || workspace.name || 'Xưởng';
    const replyId = uid('rep_');
    const ts = nowIso();
    return this._tx(() => {
      this.db.prepare(`
        INSERT INTO annotation_replies (id, annotation_id, author_name, author_role, content, created_at)
        VALUES (?, ?, ?, 'studio', ?, ?)
      `).run(replyId, annotationId, actor, clean, ts);
      this.db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(ts, project.id);
      this._addLog(project.id, 'pin_replied', actor, `Trả lời ghim #${ann.pin_number}: "${clean}"`);

      return this.db.prepare<Rows.AnnotationRepliesRow>('SELECT * FROM annotation_replies WHERE id = ?').get(replyId);
    });
  }

  approveByToken(shareToken: string, { versionId, approverName, approverPhone = '', note = '', signatureData = '' }: ApprovalInput, unlockedValue: string | null = null) {
    const cleanName = String(approverName || '').trim();
    if (!cleanName) throw new HttpError(400, 'Vui lòng nhập họ tên người xác nhận chốt mẫu');

    validateSignaturePng(signatureData);

    return this._tx(() => {
      const project = this.db.prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE share_token = ?').get(shareToken);
      if (!project) throw new HttpError(404, 'Không tìm thấy link duyệt mẫu');
      this._assertWorkspaceActive(project.workspace_id);
      if (!isPinUnlocked(project, unlockedValue)) {
        const err: Error & { code?: string; statusCode?: number } = new Error('Vui lòng nhập mã PIN để chốt duyệt mẫu');
        err.statusCode = 403;
        throw err;
      }
      if (project.status === 'approved' || project.status === 'completed') {
        throw new HttpError(400, 'Mẫu này đã được chốt duyệt trước đó');
      }
      if (project.status === 'cancelled') {
        throw new HttpError(400, 'Đơn hàng này đã bị hủy');
      }

      const latestVersion = this.db
        .prepare<Rows.VersionsRow>('SELECT * FROM versions WHERE project_id = ? ORDER BY version_number DESC LIMIT 1')
        .get(project.id);
      if (!latestVersion) throw new HttpError(400, 'Chưa có phiên bản mẫu nào');

      if (versionId && versionId !== latestVersion.id) {
        throw new HttpError(400, `Chỉ có thể chốt duyệt phiên bản mới nhất (V${latestVersion.version_number})`);
      }
      if (latestVersion.is_locked) {
        throw new HttpError(400, 'Phiên bản này đã bị khóa');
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

  reportDepositByToken(shareToken: string, { note = '' }: { note?: string } = {}, unlockedValue: string | null = null) {
    return this._tx(() => {
      const project = this.db.prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE share_token = ?').get(shareToken);
      if (!project) throw new HttpError(404, 'Không tìm thấy link duyệt mẫu');
      this._assertWorkspaceActive(project.workspace_id);
      if (!isPinUnlocked(project, unlockedValue)) {
        const err: Error & { code?: string; statusCode?: number } = new Error('Vui lòng nhập mã PIN');
        err.statusCode = 403;
        throw err;
      }
      if (project.status !== 'approved' && project.status !== 'completed') {
        throw new HttpError(400, 'Vui lòng chốt duyệt mẫu trước khi báo chuyển khoản đặt cọc');
      }
      if ((project.deposit_amount || 0) <= 0) {
        throw new HttpError(400, 'Đơn hàng này không yêu cầu đặt cọc');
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

  confirmDeposit(workspace: Workspace, projectId: string) {
    if (!canViewFinanceRole(workspace.current_member?.role)) {
      throw forbiddenError('Chỉ chủ xưởng hoặc kế toán mới được xác nhận đã nhận tiền cọc');
    }
    const actor = workspace.current_member?.name || workspace.name;
    return this._tx(() => {
      const project = this.db
        .prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new HttpError(404, 'Không tìm thấy dự án');
      if (project.status !== 'approved' && project.status !== 'completed') {
        throw new HttpError(400, 'Chỉ xác nhận thu cọc sau khi khách đã chốt duyệt mẫu');
      }
      if ((project.deposit_amount || 0) <= 0) {
        throw new HttpError(400, 'Đơn hàng này không có khoản tiền cọc');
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

  unconfirmDeposit(workspace: Workspace, projectId: string) {
    if (!canViewFinanceRole(workspace.current_member?.role)) {
      throw forbiddenError('Chỉ chủ xưởng hoặc kế toán mới được hoàn tác trạng thái nhận cọc');
    }
    const actor = workspace.current_member?.name || workspace.name;
    return this._tx(() => {
      const project = this.db
        .prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new HttpError(404, 'Không tìm thấy dự án');
      if ((project.deposit_amount || 0) <= 0) throw new HttpError(400, 'Đơn hàng không có tiền cọc');

      const nextStatus = project.deposit_reported_at ? 'reported_paid' : 'pending';
      const ts = nowIso();
      this.db
        .prepare('UPDATE projects SET deposit_status = ?, updated_at = ? WHERE id = ?')
        .run(nextStatus, ts, project.id);

      this._addLog(project.id, 'deposit_reverted', actor, 'Hoàn tác xác nhận tiền cọc về trạng thái chờ kiểm tra');
      return this.getProjectDetailById(workspace.id, project.id, workspace.current_member?.role);
    });
  }

  completeProject(workspace: Workspace, projectId: string, { settlePayment = true, note = '' }: { settlePayment?: unknown; note?: string } = {}) {
    if (!canViewFinanceRole(workspace.current_member?.role)) {
      throw forbiddenError('Chỉ chủ xưởng hoặc kế toán mới được hoàn tất giao hàng & tất toán đơn');
    }
    const actor = workspace.current_member?.name || workspace.name;
    return this._tx(() => {
      const project = this.db
        .prepare<Rows.ProjectsRow>('SELECT * FROM projects WHERE id = ? AND workspace_id = ?')
        .get(projectId, workspace.id);
      if (!project) throw new HttpError(404, 'Không tìm thấy dự án');
      if (project.status === 'completed') {
        return this.getProjectDetailById(workspace.id, project.id, workspace.current_member?.role);
      }
      if (project.status !== 'approved') {
        throw new HttpError(400, 'Chỉ hoàn tất đơn hàng sau khi khách đã chốt duyệt bản in');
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

  deleteProject(workspace: Workspace, projectId: string) {
    if (workspace.current_member?.role !== 'owner') {
      throw forbiddenError('Chỉ chủ xưởng mới được xóa vĩnh viễn đơn (nhân viên chỉ dùng Hủy đơn)');
    }
    const files = this.db.prepare<{ image_path: string }>(`
      SELECT DISTINCT image_path FROM (
        SELECT v.image_path FROM versions v WHERE v.project_id = ?
        UNION
        SELECT vp.image_path FROM version_pages vp
        JOIN versions v ON v.id = vp.version_id
        WHERE v.project_id = ?
      )
    `).all(projectId, projectId).map((r) => r.image_path);

    const deleted = this._tx(() => {
      const info = this.db
        .prepare('DELETE FROM projects WHERE id = ? AND workspace_id = ?')
        .run(projectId, workspace.id);
      if (info.changes > 0) {
        for (const p of files) {
          const fname = path.posix.basename(p || '');
          if (fname && !fname.startsWith('demo-')) {
            const ref = this.db
              .prepare('SELECT 1 FROM versions WHERE image_path = ? UNION SELECT 1 FROM version_pages WHERE image_path = ? LIMIT 1')
              .get(p, p);
            if (!ref) {
              this.db.prepare('DELETE FROM workspace_uploads WHERE image_path = ? AND workspace_id = ?').run(p, workspace.id);
            }
          }
        }
      }
      return info.changes > 0;
    });

    if (deleted) {
      this._unlinkUnreferencedFiles(files);
    }
    return deleted;
  }
}
