import { useSyncExternalStore } from 'react';
import * as studio from '../studio/studio.jsx';
export function StudioWorkspace() {
  const summary = useSyncExternalStore(studio.subscribeSummary, studio.getSummary);
  return (
    <div id="studio-view" style={{ display: "none" }}>
      <header className="topbar">
        <div className="cmyk-bar" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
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
            <button type="button" className="ux u219-tg" data-theme-toggle="" aria-label="Chuyển giao diện Sáng / Tối" aria-pressed="false">
              <svg className="u219-sun" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="currentColor"/><g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1"/></g></svg>
              <svg className="u219-moon" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 9.8A5.6 5.6 0 0 1 6.2 2.5a5.6 5.6 0 1 0 7.3 7.3z" fill="currentColor"/></svg>
            </button>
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
            <div id="studio-orders-root"><div className="empty-state">Đang tải danh sách đơn...</div></div>
          </aside>

          <section className="panel" id="project-detail" aria-label="Chi tiết phiếu duyệt mẫu">
            <div className="empty-state">Chọn một đơn bên trái hoặc bấm <strong>+ Tạo phiếu duyệt mới</strong> để bắt đầu.</div>
          </section>
        </section>
      </main>
    </div>
  );
}

export function ProjectForm() {
  return (
    <div className="modal-backdrop" id="modal-project-form" role="dialog" aria-modal="true" aria-labelledby="pf-modal-title">
      <div className="modal">
        <div className="modal-header">
          <strong id="pf-modal-title">Tạo Phiếu Duyệt Mẫu Mới</strong>
          <button type="button" className="btn btn-sm" data-close-modal="modal-project-form" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
        <form className="modal-body" id="form-project" onSubmit={studio.saveProject}>
          <div className="field">
            <label htmlFor="pf-title">Tên sản phẩm / Hạng mục *</label>
            <input className="input" id="pf-title" required placeholder="VD: Bảng hiệu Alu 4.5x1.8m / Catalogue 6 trang" />
          </div>
          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="pf-client">Tên khách hàng *</label>
              <input className="input" id="pf-client" required placeholder="VD: Chị Lan - Trà Sữa Mây" />
            </div>
            <div className="field">
              <label htmlFor="pf-phone">Số Zalo / SĐT khách</label>
              <input className="input" id="pf-phone" placeholder="09xx xxx xxx" />
            </div>
          </div>

          <div id="pf-v1-wrap">
            <div className="field">
              <label htmlFor="pf-file">File mẫu V1 * (1/nhiều ảnh hoặc PDF tối đa 20 trang, ≤25MB)</label>
              {/* Lucian UX/UI Prompt #432 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#432 */}
              <div className="u432">
                <div className="u432-dz" tabIndex={0} role="button" aria-label="Kéo thả hoặc chọn file thiết kế V1">
                  <input className="u432-file" id="pf-file" onChange={studio.chooseProjectFiles} type="file" accept="image/*,.pdf,application/pdf" multiple tabIndex={-1} />
                  <div className="u432-idle">
                    <div className="u432-ar" aria-hidden="true">
                      <svg viewBox="0 0 24 24"><path d="M12 16V4m0 0-4 4m4-4 4 4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>
                    </div>
                    <b>Kéo thả hoặc chọn ảnh / PDF V1</b>
                    <b>Thả file để tải vào phiếu ngay</b>
                    <small>Hỗ trợ nhiều ảnh (mặt trước/sau) hoặc PDF tối đa 20 trang, ≤25MB</small>
                  </div>
                  <div className="u432-up" aria-hidden="true">
                    <div className="u432-st">
                      <svg className="u432-ring" viewBox="0 0 100 100"><circle className="tk" cx="50" cy="50" r="46"/><circle className="pg" cx="50" cy="50" r="46"/></svg>
                      <svg className="u432-doc" viewBox="0 0 34 42">
                        <path className="pp" d="M3 3h19l9 9v27a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/>
                        <path className="fd" d="M22 3v9h9z"/>
                        <rect className="ln" x="7" y="18" width="16" height="2" rx="1"/>
                        <rect className="ln" x="7" y="23" width="12" height="2" rx="1"/>
                        <rect className="tg" x="6" y="28" width="22" height="9" rx="2"/>
                        <text x="17" y="35" textAnchor="middle">FILE</text>
                      </svg>
                      <span className="u432-ok"><svg viewBox="0 0 16 16"><path d="M3.5 8.5 6.5 11.5 12.5 5"/></svg></span>
                    </div>
                    <p className="u432-nm"></p>
                  </div>
                </div>
              </div>
              <div id="pf-pages-preview" className="uploaded-pages-list"></div>
            </div>
            <div className="field">
              <label htmlFor="pf-note">Lưu ý bản V1 cho khách (tùy chọn)</label>
              <textarea className="textarea" id="pf-note" placeholder="VD: Kiểm tra giúp em đúng số hotline và kích thước mặt tiền."></textarea>
            </div>
          </div>

          <div className="form-grid-2" style={{ alignItems: "center", marginBottom: "12px" }}>
            <div className="field" style={{ marginBottom: "0" }}>
              <label htmlFor="pf-pin">Khóa link bằng PIN 4 số (tùy chọn)</label>
              <input className="input" id="pf-pin" maxLength={4} inputMode="numeric" pattern="\d{4}" placeholder="Để trống nếu không khóa" />
            </div>
            {/* Lucian UX/UI Prompt #433 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#433 */}
            <label className="u433-row u433-sw-row" htmlFor="pf-watermark" style={{ paddingTop: "16px" }}>
              <span>Phủ chữ đóng dấu bảo vệ bản vẽ</span>
              <input className="u433-in" type="checkbox" id="pf-watermark" defaultChecked />
              <span className="u433-sw" aria-hidden="true"></span>
            </label>
          </div>

          <div id="pf-clear-pin-wrap" style={{ display: "none", marginBottom: "12px" }}>
            <label className="u433-row u433-sw-row" htmlFor="pf-clear-pin">
              <span>Gỡ bỏ mã PIN hiện tại của link này</span>
              <input className="u433-in" type="checkbox" id="pf-clear-pin" />
              <span className="u433-sw" aria-hidden="true"></span>
            </label>
          </div>

          <details id="pf-more-specs" className="faq-item" style={{ marginBottom: "14px" }}>
            <summary>Quy cách in ấn, gia công, giá trị cọc &amp; lịch hẹn (tùy chọn)</summary>
            <div style={{ marginTop: "10px" }}>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="pf-category">Ngành / Loại đơn</label>
                  <select className="select" id="pf-category">
                    <option value="In ấn">In ấn / Tem nhãn / Bao bì</option>
                    <option value="Bảng hiệu">Bảng hiệu / Quảng cáo</option>
                    <option value="Thiết kế">Thiết kế đồ họa</option>
                    <option value="Thi công">Thi công / Nội thất</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="pf-due">Ngày hẹn giao / lắp</label>
                  <input className="input" id="pf-due" type="date" />
                </div>
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="pf-size">Kích thước</label>
                  <input className="input" id="pf-size" placeholder="VD: 4.5m x 1.8m / 9x13cm" />
                </div>
                <div className="field">
                  <label htmlFor="pf-qty">Số lượng</label>
                  <input className="input" id="pf-qty" placeholder="VD: 1 bảng / 2.000 tem" />
                </div>
              </div>
              <div className="field">
                <label htmlFor="pf-material">Chất liệu chính</label>
                <input className="input" id="pf-material" placeholder="VD: Decal nhựa sữa / Alu Alcorest 3mm" />
              </div>
              <div className="field">
                <label htmlFor="pf-finishing">Gia công sau in / Quy cách lắp</label>
                <input className="input" id="pf-finishing" placeholder="VD: Cán màng mờ, bế demi bo góc, đóng khoen 4 góc" />
              </div>
              <div className="field">
                <label htmlFor="pf-install-addr">Địa chỉ giao hàng / lắp đặt</label>
                <input className="input" id="pf-install-addr" placeholder="VD: 125 Lê Lợi, P. Bến Thành, Q.1" />
              </div>
              <div className="field">
                <label htmlFor="pf-internal-note">Ghi chú kỹ thuật nội bộ (chỉ xưởng xem &amp; in lệnh SX)</label>
                <input className="input" id="pf-internal-note" placeholder="VD: Bình bài khổ A3, chừa xén 3mm, file CMYK ở NAS/Đơn-12" />
              </div>
              <div id="pf-finance-wrap">
                <div className="form-grid-2">
                  <div className="field" style={{ marginBottom: "0" }}>
                    <label htmlFor="pf-total">Tổng giá trị đơn (VNĐ)</label>
                    <input className="input" id="pf-total" type="number" min="0" step="1000" inputMode="numeric" defaultValue="0" />
                    <small className="money-preview" id="pf-total-preview"></small>
                  </div>
                  <div className="field" style={{ marginBottom: "0" }}>
                    <label htmlFor="pf-deposit">Tiền cần đặt cọc (VNĐ)</label>
                    <input className="input" id="pf-deposit" onInput={studio.syncBankDepositWarning} type="number" min="0" step="1000" inputMode="numeric" defaultValue="0" />
                    <small className="money-preview" id="pf-deposit-preview"></small>
                  </div>
                </div>
                <div id="pf-bank-warn" className="callout callout-warn text-xs" style={{ display: "none", marginTop: "8px" }}>
                  Xưởng chưa cài tài khoản ngân hàng — khách chốt xong sẽ chưa thấy mã VietQR tự động (hãy vào <strong>Cài đặt &amp; Nhân sự</strong> để điền STK).
                </div>
                <div style={{ marginTop: "10px" }}>
                  <label className="u433-row u433-sw-row" htmlFor="pf-hide-price">
                    <span>Ẩn tổng giá trị đơn trên link khách xem (dành cho đơn trung gian / nhân viên duyệt hộ)</span>
                    <input className="u433-in" type="checkbox" id="pf-hide-price" />
                    <span className="u433-sw" aria-hidden="true"></span>
                  </label>
                </div>
              </div>
            </div>
          </details>

          <div className="actions-end">
            <button type="button" className="btn" data-close-modal="modal-project-form">Hủy</button>
            <button type="submit" className="btn btn-accent" id="btn-submit-pf">Tạo &amp; Lấy Link Gửi Khách</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function UploadVersion() {
  return (
    <div className="modal-backdrop" id="modal-new-version" role="dialog" aria-modal="true" aria-labelledby="nv-modal-title">
      <div className="modal">
        <div className="modal-header">
          <strong id="nv-modal-title">Tải Lên Bản Sửa Mới (Khóa bản cũ)</strong>
          <button type="button" className="btn btn-sm" data-close-modal="modal-new-version" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
        <form className="modal-body" id="form-new-version" onSubmit={studio.saveVersion}>
          <p className="text-sm text-muted" style={{ marginTop: "0" }}>
            Hỗ trợ chọn <strong>nhiều ảnh</strong> (Mặt trước/sau) hoặc <strong>file PDF nhiều trang</strong> (tối đa 20 trang). Các bản trước sẽ tự động khóa.
          </p>
          <div className="field">
            <label htmlFor="nv-file">Chọn ảnh hoặc PDF mới *</label>
            <div className="u432">
              <div className="u432-dz" tabIndex={0} role="button" aria-label="Kéo thả hoặc chọn file thiết kế bản mới">
                <input className="u432-file" id="nv-file" onChange={studio.chooseVersionFiles} type="file" accept="image/*,.pdf,application/pdf" multiple required tabIndex={-1} />
                <div className="u432-idle">
                  <div className="u432-ar" aria-hidden="true">
                    <svg viewBox="0 0 24 24"><path d="M12 16V4m0 0-4 4m4-4 4 4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>
                  </div>
                  <b>Kéo thả hoặc chọn ảnh / PDF bản mới</b>
                  <b>Thả file để cập nhật bản mới</b>
                  <small>Tối đa 20 trang/bản, ≤25MB</small>
                </div>
                <div className="u432-up" aria-hidden="true">
                  <div className="u432-st">
                    <svg className="u432-ring" viewBox="0 0 100 100"><circle className="tk" cx="50" cy="50" r="46"/><circle className="pg" cx="50" cy="50" r="46"/></svg>
                    <svg className="u432-doc" viewBox="0 0 34 42">
                      <path className="pp" d="M3 3h19l9 9v27a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/>
                      <path className="fd" d="M22 3v9h9z"/>
                      <rect className="ln" x="7" y="18" width="16" height="2" rx="1"/>
                      <rect className="ln" x="7" y="23" width="12" height="2" rx="1"/>
                      <rect className="tg" x="6" y="28" width="22" height="9" rx="2"/>
                      <text x="17" y="35" textAnchor="middle">FILE</text>
                    </svg>
                    <span className="u432-ok"><svg viewBox="0 0 16 16"><path d="M3.5 8.5 6.5 11.5 12.5 5"/></svg></span>
                  </div>
                  <p className="u432-nm"></p>
                </div>
              </div>
            </div>
            <div id="nv-pages-preview" className="uploaded-pages-list"></div>
          </div>
          <div className="field">
            <label htmlFor="nv-note">Nội dung đã sửa</label>
            <textarea className="textarea" id="nv-note" placeholder="VD: Đã sửa lại SĐT, tăng cỡ chữ tên quán và đổi sang tông xanh."></textarea>
          </div>
          <div className="actions-end">
            <button type="button" className="btn" data-close-modal="modal-new-version">Hủy</button>
            <button type="submit" className="btn btn-primary" id="btn-submit-nv">Tải lên phiên bản mới</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function CancelProject() {
  return (
    <div className="modal-backdrop" id="modal-cancel-project" role="dialog" aria-modal="true" aria-labelledby="cancel-modal-title">
      <div className="modal modal-sm">
        <div className="modal-header">
          <strong id="cancel-modal-title">Hủy Đơn Hàng (Giữ nhật ký)</strong>
          <button type="button" className="btn btn-sm" data-close-modal="modal-cancel-project" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
        <form className="modal-body" id="form-cancel-project" onSubmit={studio.cancelProject}>
          <p className="text-sm" style={{ marginTop: "0" }}>Đơn <strong id="cancel-project-name"></strong> sẽ chuyển sang trạng thái Đã hủy và khóa chỉnh sửa (vẫn giữ lại lịch sử để đối chiếu).</p>
          <div className="field">
            <label htmlFor="cancel-reason">Lý do hủy (tùy chọn)</label>
            <input className="input" id="cancel-reason" placeholder="VD: Khách đổi sang quy cách khác / dời lịch" />
          </div>
          <div className="actions-end">
            <button type="button" className="btn" data-close-modal="modal-cancel-project">Quay lại</button>
            <button type="submit" className="btn btn-danger" id="btn-submit-cancel">Xác nhận hủy đơn</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function WorkshopSettings() {
  return (
    <div className="modal-backdrop" id="modal-settings" role="dialog" aria-modal="true" aria-labelledby="settings-modal-title">
      <div className="modal modal-lg">
        <div className="modal-header">
          <strong id="settings-modal-title">Cài Đặt Xưởng, Nhân Sự &amp; Bảo Mật</strong>
          <button type="button" className="btn btn-sm" data-close-modal="modal-settings" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
        <div className="modal-body">
          <div id="owner-settings-wrap">
            <form id="form-settings" onSubmit={studio.saveSettings}>
              <div className="field">
                <label htmlFor="ws-input-name">Tên xưởng / công ty *</label>
                <input className="input" id="ws-input-name" required />
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="ws-input-phone">Số Hotline / Zalo</label>
                  <input className="input" id="ws-input-phone" />
                </div>
                <div className="field">
                  <label htmlFor="ws-input-tagline">Dòng giới thiệu ngắn</label>
                  <input className="input" id="ws-input-tagline" />
                </div>
              </div>
              <div className="kicker-label" style={{ margin: "12px 0 6px" }}>Tài khoản ngân hàng nhận cọc (VietQR)</div>
              <div className="field">
                <label htmlFor="ws-input-bank-bin">Ngân hàng</label>
                <select className="select" id="ws-input-bank-bin"></select>
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="ws-input-bank-account">Số tài khoản</label>
                  <input className="input" id="ws-input-bank-account" placeholder="VD: 0909123456" />
                </div>
                <div className="field">
                  <label htmlFor="ws-input-bank-owner">Tên chủ tài khoản</label>
                  <input className="input" id="ws-input-bank-owner" placeholder="VD: NGUYEN VAN A" />
                </div>
              </div>
              <div className="field">
                <label htmlFor="ws-input-tg-chat">Telegram Chat ID xưởng (tùy chọn — nhận báo ngay khi khách chốt / CK cọc)</label>
                <input className="input" id="ws-input-tg-chat" placeholder="VD: -100... hoặc ID Telegram cá nhân" />
              </div>
              <div className="actions-end">
                <button type="submit" className="btn btn-primary" id="btn-submit-settings">Lưu thông tin xưởng</button>
              </div>
            </form>

            {/* Quản lý nhân viên trong xưởng (Owner only) */}
            <div id="members-section" style={{ marginTop: "16px", paddingTop: "14px", borderTop: "1px solid var(--cm-line)" }}>
              <div className="kicker-label" style={{ marginBottom: "8px" }}>Tài khoản thợ / nhân viên / kế toán trong xưởng</div>
              <div id="members-list" className="log-list" style={{ marginBottom: "10px" }}></div>
              <form id="form-add-member" onSubmit={studio.addMember} className="callout callout-info">
                <div className="text-xs" style={{ fontWeight: "700", marginBottom: "8px" }}>Thêm tài khoản nhân sự mới (Tối đa 20 người đang hoạt động)</div>
                <div className="form-grid-2">
                  <div className="field">
                    <label htmlFor="mem-name">Tên hiển thị *</label>
                    <input className="input" id="mem-name" required placeholder="VD: Lan (Thu ngân)" />
                  </div>
                  <div className="field">
                    <label htmlFor="mem-email">Email đăng nhập *</label>
                    <input className="input" id="mem-email" type="email" required placeholder="lan@xuong.vn" />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="mem-role">Vai trò phân quyền</label>
                  <select className="select" id="mem-role">
                    <option value="staff">Thợ thiết kế / Kỹ thuật (tạo &amp; sửa bản vẽ, ẩn giá tiền)</option>
                    <option value="accountant">Kế toán / Thu ngân (xem giá, xác nhận cọc &amp; hoàn tất tất toán)</option>
                  </select>
                </div>
                <div className="form-grid-2" style={{ alignItems: "end" }}>
                  <div className="field" style={{ marginBottom: "0" }}>
                    <label htmlFor="mem-pass">Mật khẩu (≥6 ký tự) *</label>
                    <div className="pass-wrap">
                      <input className="input" id="mem-pass" type="password" minLength={6} required />
                      <button type="button" className="pass-toggle" data-toggle-pass="mem-pass">Hiện</button>
                    </div>
                  </div>
                  <button type="submit" className="btn btn-primary btn-sm">+ Tạo tài khoản nhân sự</button>
                </div>
              </form>
            </div>
          </div>

          <div id="staff-notice-box" className="callout callout-warn text-sm" style={{ display: "none", marginBottom: "12px" }}>
            Bạn đang đăng nhập bằng tài khoản <strong id="staff-notice-role">Nhân viên</strong>. Chỉ chủ xưởng mới có quyền sửa thông tin ngân hàng nhận cọc, quản lý nhân sự hoặc xóa xưởng.
          </div>

          <div id="account-security-box" style={{ marginTop: "16px", paddingTop: "14px", borderTop: "1px solid var(--cm-line)" }}>
            <div className="kicker-label" style={{ marginBottom: "8px" }}>Bảo mật tài khoản cá nhân</div>
            <form id="form-change-password" onSubmit={studio.changePassword} style={{ marginBottom: "14px" }}>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="cp-current">Mật khẩu hiện tại</label>
                  <div className="pass-wrap">
                    <input className="input" id="cp-current" type="password" required />
                    <button type="button" className="pass-toggle" data-toggle-pass="cp-current">Hiện</button>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="cp-next">Mật khẩu mới (≥6 ký tự)</label>
                  <div className="pass-wrap">
                    <input className="input" id="cp-next" type="password" minLength={6} required />
                    <button type="button" className="pass-toggle" data-toggle-pass="cp-next">Hiện</button>
                  </div>
                </div>
              </div>
              <button type="submit" className="btn btn-sm">Đổi mật khẩu (Không văng máy thợ khác)</button>
            </form>

            <form id="form-delete-account" onSubmit={studio.deleteAccount} className="callout callout-danger">
              <div className="text-xs text-danger" style={{ fontWeight: "700", marginBottom: "6px" }}>Xóa vĩnh viễn tài khoản xưởng &amp; toàn bộ file thiết kế</div>
              <div className="actions-row">
                <div className="pass-wrap" style={{ flex: "1", minWidth: "180px" }}>
                  <input className="input" id="del-acc-pass" type="password" aria-label="Nhập mật khẩu để xác nhận xóa xưởng" required placeholder="Nhập mật khẩu để xác nhận xóa" />
                  <button type="button" className="pass-toggle" data-toggle-pass="del-acc-pass">Hiện</button>
                </div>
                <button type="submit" className="btn btn-danger btn-sm">Xóa sạch dữ liệu</button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ShareReady() {
  return (
    <div className="modal-backdrop" id="modal-share-ready" role="dialog" aria-modal="true" aria-labelledby="share-ready-title">
      <div className="modal modal-sm">
        <div className="modal-header">
          <strong id="share-ready-title">Đã Tạo Phiếu Duyệt — Gửi Cho Khách</strong>
          <button type="button" className="btn btn-sm" data-close-modal="modal-share-ready" aria-label="Đóng hộp thoại">Đóng</button>
        </div>
        <div className="modal-body">
          <p className="text-sm" style={{ marginTop: "0" }}>Đơn <strong id="ready-project-title"></strong> đã sẵn sàng. Bấm nút bên dưới để chép tin nhắn mẫu + link gửi thẳng vào Zalo khách:</p>
          <div className="callout callout-info" style={{ marginBottom: "12px" }}>
            <code id="ready-share-url" className="text-xs break-all"></code>
          </div>
          <div className="actions-end">
            <a id="ready-open-link" className="btn" href="#" target="_blank" rel="noopener">Mở xem thử</a>
            <button type="button" className="btn btn-primary" id="btn-ready-copy-zalo" onClick={studio.copyReadyLink}>Copy tin nhắn + Link Zalo</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Upgrade() {
  return (
    <div className="modal-backdrop" id="modal-upgrade" role="dialog" aria-modal="true" aria-labelledby="upgrade-modal-title">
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
          <div className="field">
            <label>Chọn thời hạn gói muốn gia hạn</label>
            <div className="tabs" id="upg-plan-tabs">
              <button type="button" className="tab-btn active" data-upg-term="1m" onClick={() => studio.selectUpgradeTerm("1m")}>1 tháng (99k)</button>
              <button type="button" className="tab-btn" data-upg-term="6m" onClick={() => studio.selectUpgradeTerm("6m")}>6 tháng (499k)</button>
              <button type="button" className="tab-btn" data-upg-term="1y" onClick={() => studio.selectUpgradeTerm("1y")}>1 năm (890k)</button>
            </div>
          </div>
          <div id="upg-bank-box" className="callout" style={{ background: "var(--cm-surface-2)", border: "1px solid var(--cm-line)", display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap", marginBottom: "12px" }}>
            <img id="upg-qr-img" src={undefined} alt="QR ChốtMẫu Pro" className="qr-frame" style={{ width: "110px", height: "110px", padding: "4px" }} />
            <div style={{ flex: "1", minWidth: "200px" }} id="upg-bank-text" className="text-sm">
              <div>Nội dung CK: <code id="upgrade-code" className="mono">CHOTMAU</code></div>
            </div>
          </div>
          <div className="field">
            <label htmlFor="upg-phone">Số Zalo liên hệ kích hoạt nhanh *</label>
            <input className="input" id="upg-phone" required placeholder="09xx xxx xxx" />
          </div>
          <div className="field">
            <label htmlFor="upg-note">Ghi chú thêm (tùy chọn)</label>
            <input className="input" id="upg-note" placeholder="VD: Đã CK 99k / đăng ký gói 6 tháng / cần xuất hóa đơn" />
          </div>
          <div id="upg-pending-msg" className="text-sm text-success" style={{ display: "none", marginBottom: "10px", fontWeight: "600" }}></div>
          <div className="actions-end">
            <button type="button" className="btn" data-close-modal="modal-upgrade">Để sau</button>
            <button type="submit" className="btn btn-success" id="btn-submit-upgrade">Gửi yêu cầu kích hoạt Pro</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function DeleteProject() {
  return (
    <div className="modal-backdrop" id="modal-confirm-delete" role="dialog" aria-modal="true" aria-labelledby="delete-modal-title">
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
          <p className="text-sm" style={{ marginTop: "0" }}>Bạn có chắc muốn xóa hẳn đơn <strong id="del-project-name"></strong>? Nếu muốn giữ lịch sử đối chiếu, hãy dùng nút <strong>Hủy đơn</strong>.</p>
          <div className="actions-end">
            <button type="button" className="btn" data-close-modal="modal-confirm-delete">Hủy</button>
            <button type="button" className="btn btn-danger" id="btn-confirm-delete" onClick={studio.deleteProject}>Xóa vĩnh viễn</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function StudioDialogs() {
  return (
    <>
      <ProjectForm />
      <UploadVersion />
      <CancelProject />
      <WorkshopSettings />
      <ShareReady />
      <Upgrade />
      <DeleteProject />
    </>
  );
}
