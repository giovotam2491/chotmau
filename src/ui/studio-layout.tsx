import { copyText, formatDateTime, formatVnd, showToast, VIETQR_BANKS } from './common.ts';
import { UploadDropzone } from './upload-dropzone.tsx';
import { DialogBackdrop, PasswordField, useActiveDialog } from '../studio/dialogs.tsx';
import { ThemeToggle, SegmentedTabs, SwitchRow, animateDelete } from './interactions.tsx';
import { useState, useSyncExternalStore } from 'react';
import * as studio from '../studio/studio.tsx';
export function StudioWorkspace() {
  const visible = studio.useWorkspaceVisible();
  const summary = useSyncExternalStore(studio.subscribeSummary, studio.getSummary);
  return (
    <div id="studio-view" style={{ display: visible ? "block" : "none" }}>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-badge" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>
              </svg>
            </div>
            <div>
              <div className="brand-title" id="ws-name">{summary.name}</div>
              <div className="brand-sub" id="ws-sub">{summary.member}</div>
            </div>
          </div>
          <div className="actions-row">
            <button type="button" className={'badge badge-btn ' + summary.badge} id="btn-plan-badge" onClick={studio.showPlan}><i className="u238-pu" aria-hidden="true"></i>{summary.plan}</button>
            <button type="button" className="btn btn-sm" id="btn-reset-demo" onClick={studio.resetDemo} style={{ display: summary.demo ? "inline-flex" : "none" }}>Reset Demo</button>
            <button type="button" className="btn btn-sm" id="btn-settings" onClick={studio.showSettings}>Cài đặt &amp; Nhân sự</button>
            <button type="button" className="btn btn-sm" id="btn-logout" onClick={studio.logout}>Đăng xuất</button>
            {/* Lucian UX/UI Prompt #219 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#219 */}
            <ThemeToggle />
            <button type="button" className="btn btn-accent" id="btn-new-project" onClick={studio.newProject}>+ Tạo phiếu duyệt mới</button>
          </div>
        </div>
      </header>

      <main className="container" id="studio-main">
        <div id="demo-guide-banner" className="callout callout-info no-print row-between" style={{ display: summary.guide ? "flex" : "none" }}>
          <span>Thử nhanh 3 bước: <strong>Bước 1:</strong> Chọn đơn Bảng hiệu Alu — <strong>Bước 2:</strong> Bấm <strong>Xem link khách</strong> để trải nghiệm góc nhìn khách — <strong>Bước 3:</strong> Bấm <strong>+ Tạo phiếu duyệt mới</strong>.</span>
          <button type="button" className="btn btn-sm" id="btn-hide-demo-guide" onClick={studio.hideDemoGuide}>Ẩn</button>
        </div>
        <div id="expiring-pro-banner" className="callout callout-warn no-print row-between" style={{ display: summary.expiry ? "flex" : "none" }}>
          <span id="expiring-pro-text">{summary.expiry}</span>
          <button type="button" className="btn btn-primary btn-sm" id="btn-renew-pro-banner" onClick={studio.showPlan}>Gia hạn Pro ngay</button>
        </div>

        <section className="stats-grid no-print" aria-label="Thống kê và lọc nhanh theo trạng thái">
          <button type="button" className={'stat-card' + (summary.filter === 'all' ? ' active' : '')} data-filter="all" onClick={() => studio.setFilter("all")}>
            <div className="stat-top">
              <div className="stat-label">Tổng đơn hiệu lực</div>
              <div className="stat-icon" aria-hidden="true">
                <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 13h6"/></svg>
              </div>
            </div>
            <div className="stat-value" id="stat-total">{summary.total}</div>
          </button>
          <button type="button" className={'stat-card stat-pending' + (summary.filter === 'pending_review' ? ' active' : '')} data-filter="pending_review" onClick={() => studio.setFilter("pending_review")}>
            <div className="stat-top">
              <div className="stat-label">Chờ khách duyệt</div>
              <div className="stat-icon" aria-hidden="true">
                <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
              </div>
            </div>
            <div className="stat-value text-primary" id="stat-pending">{summary.pending}</div>
          </button>
          <button type="button" className={'stat-card stat-changes' + (summary.filter === 'changes_requested' ? ' active' : '')} data-filter="changes_requested" onClick={() => studio.setFilter("changes_requested")}>
            <div className="stat-top">
              <div className="stat-label">Khách yêu cầu sửa</div>
              <div className="stat-icon" aria-hidden="true">
                <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"/><circle cx="12" cy="11" r="2"/></svg>
              </div>
            </div>
            <div className="stat-value text-warning" id="stat-changes">{summary.changes}</div>
          </button>
          <button type="button" className={'stat-card stat-approved' + (summary.filter === 'approved' ? ' active' : '')} data-filter="approved" onClick={() => studio.setFilter("approved")}>
            <div className="stat-top">
              <div className="stat-label">Đã duyệt in</div>
              <div className="stat-icon" aria-hidden="true">
                <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M20 6 9 17l-5-5"/></svg>
              </div>
            </div>
            <div className="stat-value text-success" id="stat-approved">{summary.approved}</div>
          </button>
        </section>

        <section className="studio-grid">
          <aside className="panel no-print" aria-label="Danh sách đơn hàng">
            <div id="studio-orders-root">{visible && <studio.StudioOrders />}</div>
          </aside>

          <section className="panel" id="project-detail" aria-label="Chi tiết phiếu duyệt mẫu">
            <studio.StudioDetail />
          </section>
        </section>
      </main>
    </div>
  );
}

export function ProjectForm() {
  const { existing, workspace, owner, finance } = studio.getDialogData();
  const locked = !owner;
  const [total,setTotal] = useState(String(existing?.total_amount || 0));
  const [deposit,setDeposit] = useState(String(existing?.deposit_amount || 0));
  const [title,setTitle] = useState(String(existing?.title || ''));
  const [files,setFiles] = useState<File[]>([]);
  const [progress,setProgress] = useState('');

  return (
    <DialogBackdrop id="modal-project-form" role="dialog" aria-modal="true" aria-labelledby="pf-modal-title">
      <div className="modal">
        <div className="modal-header">
          <strong id="pf-modal-title">{existing ? 'Sửa Thông Tin & Quy Cách Đơn' : 'Tạo Phiếu Duyệt Mẫu Mới'}</strong>
          <button type="button" className="btn btn-sm" data-close-modal="modal-project-form" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
        <form className="modal-body" id="form-project" onSubmit={e => studio.saveProject(e,setProgress)}>
          <div className="field">
            <label htmlFor="pf-title">Tên sản phẩm / Hạng mục *</label>
            <input className="input" id="pf-title" name="pf-title" value={title} onChange={e => setTitle(e.target.value)} required placeholder="VD: Bảng hiệu Alu 4.5x1.8m / Catalogue 6 trang" />
          </div>
          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="pf-client">Tên khách hàng *</label>
              <input className="input" id="pf-client" name="pf-client" defaultValue={existing?.client_name || ''} required placeholder="VD: Chị Lan - Tiệm hoa Mộc Miên" />
            </div>
            <div className="field">
              <label htmlFor="pf-phone">Số Zalo / SĐT khách</label>
              <input className="input" id="pf-phone" name="pf-phone" defaultValue={existing?.client_phone || ''} placeholder="09xx xxx xxx" />
            </div>
          </div>

          <div id="pf-v1-wrap" hidden={!!existing}>
            <div className="field">
              <label htmlFor="pf-file">File mẫu V1 * (1/nhiều ảnh hoặc PDF tối đa 20 trang, ≤25MB)</label>
              {/* Lucian UX/UI Prompt #432 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#432 */}
              <UploadDropzone id="pf-file" required={!existing} onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                const next = Array.from(e.currentTarget.files || []);
                setFiles(next);
                if (!existing && !title.trim() && next[0]) setTitle(next[0].name.replace(/\.[^.]+$/, '').replace(/[_-]+/g,' ').trim().slice(0,80));
              }} />
              <div id="pf-pages-preview" className="uploaded-pages-list"><studio.PageLabels files={files} /></div>
            </div>
            <div className="field">
              <label htmlFor="pf-note">Lưu ý bản V1 cho khách (tùy chọn)</label>
              <textarea className="textarea" id="pf-note" name="pf-note" placeholder="VD: Kiểm tra giúp em đúng số hotline và kích thước mặt tiền."></textarea>
            </div>
          </div>

          <div className="form-grid-2" style={{ alignItems: "center", marginBottom: "12px" }}>
            <div className="field" style={{ marginBottom: "0" }}>
              <label htmlFor="pf-pin">Khóa link bằng PIN 4 số (tùy chọn)</label>
              <input className="input" id="pf-pin" name="pf-pin" disabled={locked} maxLength={4} inputMode="numeric" pattern="\d{4}" placeholder="Để trống nếu không khóa" />
            </div>
            {/* Lucian UX/UI Prompt #433 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#433 */}
            <SwitchRow htmlFor="pf-watermark" style={{ paddingTop: "16px" }}>
              <span>Phủ chữ đóng dấu bảo vệ bản vẽ</span>
              <input className="u433-in" type="checkbox" id="pf-watermark" name="pf-watermark" defaultChecked={existing ? !!existing.watermark_enabled : true} />
              <span className="u433-sw" aria-hidden="true"></span>
            </SwitchRow>
          </div>

          <div id="pf-clear-pin-wrap" style={{ display: existing?.has_pin && owner ? "block" : "none", marginBottom: "12px" }}>
            <SwitchRow htmlFor="pf-clear-pin">
              <span>Gỡ bỏ mã PIN hiện tại của link này</span>
              <input className="u433-in" type="checkbox" id="pf-clear-pin" name="pf-clear-pin" />
              <span className="u433-sw" aria-hidden="true"></span>
            </SwitchRow>
          </div>

          <details id="pf-more-specs" open={Boolean(existing)} className="faq-item" style={{ marginBottom: "14px" }}>
            <summary>Quy cách in ấn, gia công, giá trị cọc &amp; lịch hẹn (tùy chọn)</summary>
            <div style={{ marginTop: "10px" }}>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="pf-category">Ngành / Loại đơn</label>
                  <select className="select" id="pf-category" name="pf-category" defaultValue={existing?.category || "In ấn"}>
                    <option value="In ấn">In ấn / Tem nhãn / Bao bì</option>
                    <option value="Bảng hiệu">Bảng hiệu / Quảng cáo</option>
                    <option value="Thiết kế">Thiết kế đồ họa</option>
                    <option value="Thi công">Thi công / Nội thất</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="pf-due">Ngày hẹn giao / lắp</label>
                  <input className="input" id="pf-due" name="pf-due" defaultValue={existing?.due_date || ''} type="date" />
                </div>
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="pf-size">Kích thước</label>
                  <input className="input" id="pf-size" name="pf-size" defaultValue={existing?.spec_size || ''} placeholder="VD: 4.5m x 1.8m / 9x13cm" />
                </div>
                <div className="field">
                  <label htmlFor="pf-qty">Số lượng</label>
                  <input className="input" id="pf-qty" name="pf-qty" defaultValue={existing?.spec_quantity || ''} placeholder="VD: 1 bảng / 2.000 tem" />
                </div>
              </div>
              <div className="field">
                <label htmlFor="pf-material">Chất liệu chính</label>
                <input className="input" id="pf-material" name="pf-material" defaultValue={existing?.spec_material || ''} placeholder="VD: Decal nhựa sữa / Alu Alcorest 3mm" />
              </div>
              <div className="field">
                <label htmlFor="pf-finishing">Gia công sau in / Quy cách lắp</label>
                <input className="input" id="pf-finishing" name="pf-finishing" defaultValue={existing?.spec_finishing || ''} placeholder="VD: Cán màng mờ, bế demi bo góc, đóng khoen 4 góc" />
              </div>
              <div className="field">
                <label htmlFor="pf-install-addr">Địa chỉ giao hàng / lắp đặt</label>
                <input className="input" id="pf-install-addr" name="pf-install-addr" defaultValue={existing?.install_address || ''} placeholder="VD: 125 Lê Lợi, P. Bến Thành, Q.1" />
              </div>
              <div className="field">
                <label htmlFor="pf-internal-note">Ghi chú kỹ thuật nội bộ (chỉ xưởng xem &amp; in lệnh SX)</label>
                <input className="input" id="pf-internal-note" name="pf-internal-note" defaultValue={existing?.internal_note || ''} placeholder="VD: Bình bài khổ A3, chừa xén 3mm, file CMYK ở NAS/Đơn-12" />
              </div>
              <div id="pf-finance-wrap" hidden={!finance}>
                <div className="form-grid-2">
                  <div className="field" style={{ marginBottom: "0" }}>
                    <label htmlFor="pf-total">Tổng giá trị đơn (VNĐ)</label>
                    <input className="input" id="pf-total" name="pf-total" value={total} onChange={e => setTotal(e.target.value)} disabled={locked || !finance} type="number" min="0" step="1000" inputMode="numeric" />
                    <small className="money-preview" id="pf-total-preview">{Number(total) > 0 ? "Bằng số: " + formatVnd(Number(total)) : ""}</small>
                  </div>
                  <div className="field" style={{ marginBottom: "0" }}>
                    <label htmlFor="pf-deposit">Tiền cần đặt cọc (VNĐ)</label>
                    <input className="input" id="pf-deposit" name="pf-deposit" value={deposit} onChange={e => setDeposit(e.target.value)} disabled={locked || !finance} type="number" min="0" step="1000" inputMode="numeric" />
                    <small className="money-preview" id="pf-deposit-preview">{Number(deposit) > 0 ? "Bằng số: " + formatVnd(Number(deposit)) : ""}</small>
                  </div>
                </div>
                <div id="pf-bank-warn" className="callout callout-warn text-xs" style={{ display: Number(deposit) > 0 && !(workspace?.bank_bin && workspace?.bank_account) ? "block" : "none", marginTop: "8px" }}>
                  Xưởng chưa cài tài khoản ngân hàng — khách chốt xong sẽ chưa thấy mã VietQR tự động (hãy vào <strong>Cài đặt &amp; Nhân sự</strong> để điền STK).
                </div>
                <div style={{ marginTop: "10px" }}>
                  <SwitchRow htmlFor="pf-hide-price">
                    <span>Ẩn tổng giá trị đơn trên link khách xem (dành cho đơn trung gian / nhân viên duyệt hộ)</span>
                    <input className="u433-in" type="checkbox" id="pf-hide-price" name="pf-hide-price" defaultChecked={!!existing?.hide_price} />
                    <span className="u433-sw" aria-hidden="true"></span>
                  </SwitchRow>
                </div>
              </div>
            </div>
          </details>

          <div className="actions-end">
            <button type="button" className="btn" data-close-modal="modal-project-form">Hủy</button>
            <button type="submit" className="btn btn-accent" id="btn-submit-pf" disabled={!!progress}>{progress || (existing ? "Lưu thay đổi" : "Tạo & Lấy Link Gửi Khách")}</button>
          </div>
        </form>
      </div>
    </DialogBackdrop>
  );
}

export function UploadVersion() {
  const [files,setFiles] = useState<File[]>([]);
  const [progress,setProgress] = useState("");
  return (
    <DialogBackdrop id="modal-new-version" role="dialog" aria-modal="true" aria-labelledby="nv-modal-title">
      <div className="modal">
        <div className="modal-header">
          <strong id="nv-modal-title">Tải Lên Bản Sửa Mới (Khóa bản cũ)</strong>
          <button type="button" className="btn btn-sm" data-close-modal="modal-new-version" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
        <form className="modal-body" id="form-new-version" onSubmit={e => studio.saveVersion(e,setProgress)}>
          <p className="text-sm text-muted" style={{ marginTop: "0" }}>
            Hỗ trợ chọn <strong>nhiều ảnh</strong> (Mặt trước/sau) hoặc <strong>file PDF nhiều trang</strong> (tối đa 20 trang). Các bản trước sẽ tự động khóa.
          </p>
          <div className="field">
            <label htmlFor="nv-file">Chọn ảnh hoặc PDF mới *</label>
            <UploadDropzone id="nv-file" version onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFiles(Array.from(e.currentTarget.files || []))} />
            <div id="nv-pages-preview" className="uploaded-pages-list"><studio.PageLabels files={files} /></div>
          </div>
          <div className="field">
            <label htmlFor="nv-note">Nội dung đã sửa</label>
            <textarea className="textarea" id="nv-note" name="nv-note" placeholder="VD: Đã sửa lại SĐT, tăng cỡ chữ tên quán và đổi sang tông xanh."></textarea>
          </div>
          <div className="actions-end">
            <button type="button" className="btn" data-close-modal="modal-new-version">Hủy</button>
            <button type="submit" className="btn btn-primary" id="btn-submit-nv" disabled={!!progress}>{progress || "Tải lên phiên bản mới"}</button>
          </div>
        </form>
      </div>
    </DialogBackdrop>
  );
}

export function CancelProject() {
  return (
    <DialogBackdrop id="modal-cancel-project" role="dialog" aria-modal="true" aria-labelledby="cancel-modal-title">
      <div className="modal modal-sm">
        <div className="modal-header">
          <strong id="cancel-modal-title">Hủy Đơn Hàng (Giữ nhật ký)</strong>
          <button type="button" className="btn btn-sm" data-close-modal="modal-cancel-project" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
        <form className="modal-body" id="form-cancel-project" onSubmit={studio.cancelProject}>
          <p className="text-sm" style={{ marginTop: "0" }}>Đơn <strong id="cancel-project-name">{studio.getDialogData().project?.title}</strong> sẽ chuyển sang trạng thái Đã hủy và khóa chỉnh sửa (vẫn giữ lại lịch sử để đối chiếu).</p>
          <div className="field">
            <label htmlFor="cancel-reason">Lý do hủy (tùy chọn)</label>
            <input className="input" id="cancel-reason" name="cancel-reason" placeholder="VD: Khách đổi sang quy cách khác / dời lịch" />
          </div>
          <div className="actions-end">
            <button type="button" className="btn" data-close-modal="modal-cancel-project">Quay lại</button>
            <button type="submit" className="btn btn-danger" id="btn-submit-cancel">Xác nhận hủy đơn</button>
          </div>
        </form>
      </div>
    </DialogBackdrop>
  );
}

export function WorkshopSettings() {
  useSyncExternalStore(studio.subscribeSummary, studio.getSummary);
  const { workspace, owner, role } = studio.getDialogData();
  const member = workspace?.current_member;
  const [totpDraft, setTotpDraft] = useState<{ setupToken: string; secret: string; otpauthUrl: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [busyOtp, setBusyOtp] = useState(false);

  async function saveRecoveryEmail(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = new FormData(form);
    setBusyOtp(true);
    try {
      await studio.updateRecoveryEmail(String(fields.get('rec-email') || ''), String(fields.get('rec-email-pass') || ''));
      form.reset();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không cập nhật được email.', 'error');
    } finally {
      setBusyOtp(false);
    }
  }

  async function startTotpSetup() {
    setBusyOtp(true);
    try {
      const res = await studio.beginTotpSetup();
      setRecoveryCodes(null);
      setTotpDraft(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không khởi tạo được OTP 2 lớp.', 'error');
    } finally {
      setBusyOtp(false);
    }
  }

  async function submitEnableTotp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!totpDraft) return;
    const form = e.currentTarget;
    const fields = new FormData(form);
    setBusyOtp(true);
    try {
      const res = await studio.enableTotp({
        setupToken: totpDraft.setupToken,
        code: String(fields.get('totp-enable-code') || ''),
        currentPassword: String(fields.get('totp-enable-pass') || ''),
      });
      setTotpDraft(null);
      setRecoveryCodes(res.recoveryCodes);
      form.reset();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Mã OTP chưa đúng.', 'error');
    } finally {
      setBusyOtp(false);
    }
  }

  async function submitDisableTotp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = new FormData(form);
    setBusyOtp(true);
    try {
      await studio.disableTotp({
        currentPassword: String(fields.get('totp-disable-pass') || ''),
        code: String(fields.get('totp-disable-code') || ''),
      });
      setRecoveryCodes(null);
      form.reset();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không tắt được OTP 2 lớp.', 'error');
    } finally {
      setBusyOtp(false);
    }
  }

  return (
    <DialogBackdrop id="modal-settings" role="dialog" aria-modal="true" aria-labelledby="settings-modal-title">
      <div className="modal modal-lg">
        <div className="modal-header">
          <strong id="settings-modal-title">Cài Đặt Xưởng, Nhân Sự &amp; Bảo Mật</strong>
          <button type="button" className="btn btn-sm" data-close-modal="modal-settings" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
        <div className="modal-body">
          <div id="owner-settings-wrap" hidden={!owner}>
            <form id="form-settings" onSubmit={studio.saveSettings}>
              <div className="field">
                <label htmlFor="ws-input-name">Tên xưởng / công ty *</label>
                <input className="input" id="ws-input-name" name="ws-input-name" defaultValue={workspace?.name || ''} required />
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="ws-input-phone">Số Hotline / Zalo</label>
                  <input className="input" id="ws-input-phone" name="ws-input-phone" defaultValue={workspace?.phone || ''} />
                </div>
                <div className="field">
                  <label htmlFor="ws-input-tagline">Dòng giới thiệu ngắn</label>
                  <input className="input" id="ws-input-tagline" name="ws-input-tagline" defaultValue={workspace?.tagline || ''} />
                </div>
              </div>
              <div className="kicker-label" style={{ margin: "12px 0 6px" }}>Tài khoản ngân hàng nhận cọc (VietQR)</div>
              <div className="field">
                <label htmlFor="ws-input-bank-bin">Ngân hàng</label>
                <select className="select" id="ws-input-bank-bin" name="ws-input-bank-bin" defaultValue={workspace?.bank_bin || ''}><option value="">-- Chưa thiết lập ngân hàng --</option>{VIETQR_BANKS.map(bank => <option key={bank.bin} value={bank.bin}>{bank.name}</option>)}</select>
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="ws-input-bank-account">Số tài khoản</label>
                  <input className="input" id="ws-input-bank-account" name="ws-input-bank-account" defaultValue={workspace?.bank_account || ''} placeholder="VD: 0909123456" />
                </div>
                <div className="field">
                  <label htmlFor="ws-input-bank-owner">Tên chủ tài khoản</label>
                  <input className="input" id="ws-input-bank-owner" name="ws-input-bank-owner" defaultValue={workspace?.bank_owner || ''} placeholder="VD: NGUYEN VAN A" />
                </div>
              </div>
              <div className="field">
                <label htmlFor="ws-input-tg-chat">Telegram Chat ID xưởng (tùy chọn — nhận báo ngay khi khách chốt / CK cọc)</label>
                <input className="input" id="ws-input-tg-chat" name="ws-input-tg-chat" defaultValue={workspace?.telegram_chat_id || ''} placeholder="VD: -100... hoặc ID Telegram cá nhân" />
              </div>
              <div className="actions-end">
                <button type="submit" className="btn btn-primary" id="btn-submit-settings">Lưu thông tin xưởng</button>
              </div>
            </form>

            <div id="members-section" style={{ marginTop: "16px", paddingTop: "14px", borderTop: "1px solid var(--cm-line)" }}>
              <div className="kicker-label" style={{ marginBottom: "8px" }}>Tài khoản thợ / nhân viên / kế toán trong xưởng</div>
              <div id="members-list" className="log-list" style={{ marginBottom: "10px" }}><studio.MemberRows /></div>
              <form id="form-add-member" onSubmit={studio.addMember} className="callout callout-info">
                <div className="text-xs" style={{ fontWeight: "700", marginBottom: "8px" }}>Thêm tài khoản nhân sự mới (Tối đa 20 người đang hoạt động)</div>
                <div className="form-grid-2">
                  <div className="field">
                    <label htmlFor="mem-name">Tên hiển thị *</label>
                    <input className="input" id="mem-name" name="mem-name" required placeholder="VD: Lan (Thu ngân)" />
                  </div>
                  <div className="field">
                    <label htmlFor="mem-email">Email đăng nhập *</label>
                    <input className="input" id="mem-email" name="mem-email" type="email" required placeholder="lan@xuong.vn" />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="mem-role">Vai trò phân quyền</label>
                  <select className="select" id="mem-role" name="mem-role">
                    <option value="staff">Thợ thiết kế / Kỹ thuật (tạo &amp; sửa bản vẽ, ẩn giá tiền)</option>
                    <option value="accountant">Kế toán / Thu ngân (xem giá, xác nhận cọc &amp; hoàn tất tất toán)</option>
                  </select>
                </div>
                <div className="form-grid-2" style={{ alignItems: "end" }}>
                  <div className="field" style={{ marginBottom: "0" }}>
                    <label htmlFor="mem-pass">Mật khẩu (≥6 ký tự) *</label>
                    <PasswordField className="input" id="mem-pass" name="mem-pass" minLength={6} required  />
                  </div>
                  <button type="submit" className="btn btn-primary btn-sm">+ Tạo tài khoản nhân sự</button>
                </div>
              </form>
            </div>
          </div>

          <div id="staff-notice-box" className="callout callout-warn text-sm" style={{ display: owner ? "none" : "block", marginBottom: "12px" }}>
            Bạn đang đăng nhập bằng tài khoản <strong id="staff-notice-role">{role}</strong>. Chỉ chủ xưởng mới có quyền sửa thông tin ngân hàng nhận cọc, quản lý nhân sự hoặc xóa xưởng.
          </div>

          <div id="account-security-box" hidden={!!workspace?.is_demo} style={{ marginTop: "16px", paddingTop: "14px", borderTop: "1px solid var(--cm-line)" }}>
            <div className="kicker-label" style={{ marginBottom: "8px" }}>Bảo mật tài khoản cá nhân</div>
            <form id="form-change-password" onSubmit={studio.changePassword} style={{ marginBottom: "14px" }}>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="cp-current">Mật khẩu hiện tại</label>
                  <PasswordField className="input" id="cp-current" name="cp-current" required  />
                </div>
                <div className="field">
                  <label htmlFor="cp-next">Mật khẩu mới (≥6 ký tự)</label>
                  <PasswordField className="input" id="cp-next" name="cp-next" minLength={6} required  />
                </div>
              </div>
              <button type="submit" className="btn btn-sm">Đổi mật khẩu (Không văng máy thợ khác)</button>
            </form>

            <form id="form-recovery-email" onSubmit={saveRecoveryEmail} className="callout callout-info" style={{ marginBottom: "14px" }}>
              <div className="text-xs" style={{ fontWeight: "700", marginBottom: "6px" }}>
                Email nhận mã OTP khôi phục mật khẩu:{' '}
                <span className="mono">{member?.has_deliverable_email ? member.email : 'Chưa gắn email thật'}</span>
              </div>
              <div className="form-grid-2" style={{ alignItems: "end" }}>
                <div className="field" style={{ marginBottom: "0" }}>
                  <label htmlFor="rec-email">Email mới</label>
                  <input className="input" id="rec-email" name="rec-email" type="email" required placeholder="xuong@gmail.com" />
                </div>
                <div className="field" style={{ marginBottom: "0" }}>
                  <label htmlFor="rec-email-pass">Mật khẩu hiện tại</label>
                  <PasswordField className="input" id="rec-email-pass" name="rec-email-pass" required placeholder="Xác nhận mật khẩu" />
                </div>
              </div>
              <div style={{ marginTop: "8px" }}>
                <button type="submit" id="btn-save-recovery-email" className="btn btn-sm" disabled={busyOtp}>Lưu Email nhận OTP</button>
              </div>
            </form>

            <div id="totp-security-panel" className="callout callout-info" style={{ marginBottom: "14px" }}>
              <div className="row-between" style={{ marginBottom: "8px", gap: "8px", flexWrap: "wrap" }}>
                <strong className="text-xs">Xác thực 2 lớp OTP (Google Authenticator / Authy — 0đ)</strong>
                <span className={member?.totp_enabled ? "badge badge-approved" : "badge badge-locked"}>
                  {member?.totp_enabled ? `Đang bật · Còn ${member.recovery_remaining ?? 0} mã khôi phục` : 'Chưa bật'}
                </span>
              </div>

              {recoveryCodes && (
                <div id="totp-recovery-codes-box" className="callout callout-warn text-xs" style={{ marginBottom: "10px" }}>
                  <div style={{ fontWeight: "700", marginBottom: "6px" }}>Lưu 6 mã khôi phục dự phòng (mỗi mã dùng 1 lần khi mất điện thoại):</div>
                  <div className="mono" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "4px", marginBottom: "8px" }}>
                    {recoveryCodes.map((code) => <code key={code}>{code}</code>)}
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => copyText(recoveryCodes.join('\n'), 'Đã chép 6 mã khôi phục!')}>Chép tất cả 6 mã</button>
                </div>
              )}

              {!member?.totp_enabled ? (
                !totpDraft ? (
                  <button type="button" id="btn-setup-totp" className="btn btn-sm btn-primary" disabled={busyOtp} onClick={startTotpSetup}>
                    Thiết lập OTP 2 lớp (Authenticator)
                  </button>
                ) : (
                  <form id="totp-setup-box" onSubmit={submitEnableTotp}>
                    <p className="text-xs" style={{ margin: "0 0 6px" }}>
                      Mở ứng dụng <strong>Google Authenticator / Authy</strong> → chọn nhập khóa thủ công và dán khóa bí mật:
                    </p>
                    <div className="actions-row" style={{ marginBottom: "10px", alignItems: "center" }}>
                      <code id="totp-secret-code" className="text-xs mono break-all">{totpDraft.secret}</code>
                      <button type="button" className="btn btn-sm" onClick={() => copyText(totpDraft.secret, 'Đã chép khóa OTP 2 lớp!')}>Chép khóa</button>
                    </div>
                    <div className="form-grid-2">
                      <div className="field">
                        <label htmlFor="totp-enable-pass">Mật khẩu hiện tại *</label>
                        <PasswordField className="input" id="totp-enable-pass" name="totp-enable-pass" required />
                      </div>
                      <div className="field">
                        <label htmlFor="totp-enable-code">Mã OTP 6 số vừa hiện trên app *</label>
                        <input className="input mono" id="totp-enable-code" name="totp-enable-code" required placeholder="VD: 123456" autoComplete="one-time-code" />
                      </div>
                    </div>
                    <div className="actions-row">
                      <button type="submit" id="btn-enable-totp" className="btn btn-sm btn-primary" disabled={busyOtp}>Kích hoạt 2FA</button>
                      <button type="button" className="btn btn-sm" onClick={() => setTotpDraft(null)}>Hủy</button>
                    </div>
                  </form>
                )
              ) : (
                <form id="form-disable-totp" onSubmit={submitDisableTotp}>
                  <div className="form-grid-2">
                    <div className="field">
                      <label htmlFor="totp-disable-pass">Mật khẩu hiện tại *</label>
                      <PasswordField className="input" id="totp-disable-pass" name="totp-disable-pass" required />
                    </div>
                    <div className="field">
                      <label htmlFor="totp-disable-code">Mã OTP 6 số hoặc mã khôi phục *</label>
                      <input className="input mono" id="totp-disable-code" name="totp-disable-code" required placeholder="Nhập mã xác thực" autoComplete="one-time-code" />
                    </div>
                  </div>
                  <button type="submit" id="btn-disable-totp" className="btn btn-sm" disabled={busyOtp}>Tắt OTP 2 lớp</button>
                </form>
              )}
            </div>

            <form id="form-delete-account" hidden={!owner} onSubmit={studio.deleteAccount} className="callout callout-danger">
              <div className="text-xs text-danger" style={{ fontWeight: "700", marginBottom: "6px" }}>Xóa vĩnh viễn tài khoản xưởng &amp; toàn bộ file thiết kế</div>
              <div className="actions-row">
                <PasswordField className="input" id="del-acc-pass" name="del-acc-pass" aria-label="Nhập mật khẩu để xác nhận xóa xưởng" required placeholder="Nhập mật khẩu để xác nhận xóa"  wrapperStyle={{ flex: "1", minWidth: "180px" }} />
                <button type="submit" className="btn btn-danger btn-sm">Xóa sạch dữ liệu</button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </DialogBackdrop>
  );
}

export function ShareReady() {
  const { ready, url } = studio.getDialogData();
  return (
    <DialogBackdrop id="modal-share-ready" role="dialog" aria-modal="true" aria-labelledby="share-ready-title">
      <div className="modal modal-sm">
        <div className="modal-header">
          <strong id="share-ready-title">Đã Tạo Phiếu Duyệt — Gửi Cho Khách</strong>
          <button type="button" className="btn btn-sm" data-close-modal="modal-share-ready" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
        <div className="modal-body">
          <p className="text-sm" style={{ marginTop: "0" }}>Đơn <strong id="ready-project-title">{ready?.title}</strong> đã sẵn sàng. Bấm nút bên dưới để chép tin nhắn mẫu + link gửi thẳng vào Zalo khách:</p>
          <div className="callout callout-info" style={{ marginBottom: "12px" }}>
            <code id="ready-share-url" className="text-xs break-all">{url}</code>
          </div>
          <div className="actions-end">
            <a id="ready-open-link" className="btn" href={url} target="_blank" rel="noopener">Mở xem thử</a>
            <button type="button" className="btn btn-primary" id="btn-ready-copy-zalo" onClick={studio.copyReadyLink}>Copy tin nhắn + Link Zalo</button>
          </div>
        </div>
      </div>
    </DialogBackdrop>
  );
}

export function Upgrade() {
  useSyncExternalStore(studio.subscribeSummary, studio.getSummary);
  const { workspace, billing, term: initialTerm } = studio.getDialogData();
  const [term,setTerm] = useState(initialTerm);
  return (
    <DialogBackdrop id="modal-upgrade" role="dialog" aria-modal="true" aria-labelledby="upgrade-modal-title">
      <div className="modal">
        <div className="modal-header">
          <strong id="upgrade-modal-title">Nâng Cấp Gói Xưởng Pro (99.000đ/tháng)</strong>
          <button type="button" className="btn btn-sm" data-close-modal="modal-upgrade" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
        <form className="modal-body" id="form-upgrade" onSubmit={studio.requestUpgrade}>
          <div className="callout callout-info text-sm" style={{ marginBottom: "12px" }}>
            <strong>Quyền lợi Gói Pro:</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: "18px" }}>
              <li>Tạo <strong>không giới hạn</strong> đơn duyệt mẫu &amp; phiên bản.</li>
              <li>Lưu trữ chứng cứ chữ ký + nhật ký đối soát lâu dài.</li>
              <li>Hỗ trợ kỹ thuật trực tiếp qua Zalo trong 15 phút.</li>
            </ul>
          </div>
          {workspace && <studio.UpgradePayment ws={workspace} cfg={billing} term={term} setTerm={setTerm} />}
          <div className="field">
            <label htmlFor="upg-phone">Số Zalo liên hệ kích hoạt nhanh *</label>
            <input className="input" id="upg-phone" name="upg-phone" defaultValue={workspace?.phone || ""} required placeholder="09xx xxx xxx" />
          </div>
          <div className="field">
            <label htmlFor="upg-note">Ghi chú thêm (tùy chọn)</label>
            <input className="input" id="upg-note" name="upg-note" placeholder="VD: Đã CK 99k / đăng ký gói 6 tháng / cần xuất hóa đơn" />
          </div>
          <div id="upg-pending-msg" className="text-sm text-success" hidden={!workspace?.pending_upgrade} style={{ marginBottom: "10px", fontWeight: "600" }}>{workspace?.pending_upgrade && `Đã ghi nhận yêu cầu nâng cấp (${formatDateTime(workspace.pending_upgrade.created_at)}). Bộ phận hỗ trợ sẽ kích hoạt qua Zalo sớm nhất.`}</div>
          <div className="actions-end">
            <button type="button" className="btn" data-close-modal="modal-upgrade">Để sau</button>
            <button type="submit" className="btn btn-success" id="btn-submit-upgrade">Gửi yêu cầu kích hoạt Pro</button>
          </div>
        </form>
      </div>
    </DialogBackdrop>
  );
}

export function DeleteProject() {
  return (
    <DialogBackdrop id="modal-confirm-delete" role="dialog" aria-modal="true" aria-labelledby="delete-modal-title">
      <div className="modal modal-sm">
        <div className="modal-header">
          <strong id="delete-modal-title">Xác nhận xóa đơn</strong>
          <button type="button" className="btn btn-sm" data-close-modal="modal-confirm-delete" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
        <div className="modal-body">
          {/* Lucian UX/UI Prompt #436 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#436 */}
          <div className="u436-ic" aria-hidden="true">
            <svg viewBox="0 0 32 32">
              <defs><clipPath id="u436-del-c"><rect x="-10" y="-30" width="52" height="40.5"/></clipPath></defs>
              <g clipPath="url(#u436-del-c)"><g className="doc"><path d="M12.5 -1.5h5l3 3v8h-8z"/><path d="M14.5 3.5h3.5M14.5 6h3.5" strokeWidth="1.2"/></g></g>
              <g className="lid"><path d="M5.5 9.5h21"/><path d="M12.5 9V7a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 19.5 7v2"/></g>
              <g className="bd"><path d="M8 10.5l1.3 14.6a2.4 2.4 0 0 0 2.4 2.2h8.6a2.4 2.4 0 0 0 2.4-2.2L24 10.5"/><path d="M13.5 15v7.5M18.5 15v7.5"/></g>
            </svg>
          </div>
          <p className="text-sm" style={{ marginTop: "0" }}>Bạn có chắc muốn xóa hẳn đơn <strong id="del-project-name">{studio.getDialogData().project?.title}</strong>? Nếu muốn giữ lịch sử đối chiếu, hãy dùng nút <strong>Hủy đơn</strong>.</p>
          <div className="actions-end">
            <button type="button" className="btn" data-close-modal="modal-confirm-delete">Hủy</button>
            <button type="button" className="btn btn-danger" id="btn-confirm-delete" onClick={event => { animateDelete(event); studio.deleteProject(); }}>Xóa vĩnh viễn</button>
          </div>
        </div>
      </div>
    </DialogBackdrop>
  );
}

export function StudioDialogs() {
  const active = useActiveDialog();
  switch (active) {
    case 'modal-project-form': return <ProjectForm />;
    case 'modal-new-version': return <UploadVersion />;
    case 'modal-cancel-project': return <CancelProject />;
    case 'modal-settings': return <WorkshopSettings />;
    case 'modal-share-ready': return <ShareReady />;
    case 'modal-upgrade': return <Upgrade />;
    case 'modal-confirm-delete': return <DeleteProject />;
    default: return null;
  }
}
