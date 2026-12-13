import React, { useLayoutEffect } from 'react';
import { DialogBackdrop, useActiveDialog } from '../studio/dialogs.tsx';
import { createPortal } from 'react-dom';

export function ReviewDialogs({
  submitPin,
  submitApproval,
  submitDeposit,
  clearSignature,
  signatureProps,
  busy,
  error,
  versionNumber,
  openPins,
  projectTitle, pageCount, pinError,
  clientName,
  clientPhone,
}: ReturnType<typeof import('./review-forms').useReviewForms> & {
  projectTitle: string; pageCount: number; versionNumber?: number; openPins: number; clientName: string; clientPhone: string;
}) {
  const active = useActiveDialog();
  useLayoutEffect(() => {
    if (active === 'modal-approve') clearSignature();
  }, [active]);
  return createPortal(
    <>
      <DialogBackdrop
        id="modal-add-pin"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-pin-modal-title"
      >
        <div className="modal modal-sm">
          <div className="modal-header">
            <strong id="add-pin-modal-title">Ghi chú chỗ cần sửa</strong>
            <button
              type="button"
              className="btn btn-sm"
              data-close-modal="modal-add-pin"
              aria-label="Đóng hộp thoại"
            >
              Đóng
            </button>
          </div>
          <form
            className="modal-body"
            key={String(active === 'modal-add-pin')}
            id="form-add-pin"
            onSubmit={submitPin}
          >
            <div className="field">
              <label htmlFor="pin-author">Tên của bạn *</label>
              <input
                className="input"
                id="pin-author"
                name="authorName"
                defaultValue={clientName}
                required
                placeholder="VD: Chị Lan / Anh Minh"
              />
            </div>
            <div className="field">
              <label htmlFor="pin-content">Nội dung cần chỉnh sửa tại vị trí đã chọn *</label>
              <textarea
                className="textarea"
                id="pin-content"
                name="content"
                required
                placeholder="VD: Sửa số điện thoại thành 0988..., tăng cỡ chữ to hơn một chút."
              />
            </div>
            {pinError && <p id="pin-submit-error" className="field-error" role="alert">{pinError}</p>}
            <p className="text-xs text-muted" style={{ marginTop: 0, marginBottom: 10 }}>
              Tên và nội dung góp ý được lưu để xưởng chỉnh sửa bản vẽ theo{' '}
              <a href="/chinh-sach#bao-mat" target="_blank" rel="noopener">Chính sách dữ liệu</a>.
            </p>
            <div className="actions-end">
              <button type="button" className="btn" data-close-modal="modal-add-pin">
                Hủy
              </button>
              <button type="submit" className="btn btn-primary" id="btn-submit-pin" disabled={Boolean(busy)}>
                Gửi yêu cầu sửa
              </button>
            </div>
          </form>
        </div>
      </DialogBackdrop>

      <DialogBackdrop
        id="modal-approve"
        role="dialog"
        aria-modal="true"
        aria-labelledby="approve-modal-title"
      >
        <div className="modal">
          <div className="modal-header">
            <strong id="approve-modal-title">Xác Nhận Chốt Duyệt In</strong>
            <button
              type="button"
              className="btn btn-sm"
              data-close-modal="modal-approve"
              aria-label="Đóng hộp thoại"
            >
              Đóng
            </button>
          </div>
          <form
            className="modal-body"
            key={String(active === 'modal-approve')}
            id="form-approve"
            onSubmit={submitApproval}
            noValidate
          >
            <div className="callout callout-warn text-sm" style={{ marginBottom: '12px' }}>
              <div id="approval-context"><strong>{projectTitle}</strong> · {pageCount} mặt · {openPins} góp ý còn mở</div>
              Sau khi bấm chốt, <strong id="approve-ver-label">Bản {versionNumber}</strong> sẽ được{' '}
              <strong>khóa mẫu</strong> để xưởng đưa vào sản xuất / cắt CNC / in ấn theo đúng bản này.
            </div>

            <div className="checklist-box">
              <div className="kicker-label">Kiểm tra &amp; xác nhận trước khi chốt (đánh dấu đủ 4 ô):</div>
              <label className="checklist-item">
                <input type="checkbox" className="chk-prepress" name="prepress" />
                <span>
                  Đã kiểm tra kỹ <strong>chính tả, số điện thoại &amp; địa chỉ</strong> trên mẫu.
                </span>
              </label>
              <label className="checklist-item">
                <input type="checkbox" className="chk-prepress" name="prepress" />
                <span>
                  Đã xác nhận đúng <strong>kích thước, chất liệu &amp; số lượng</strong> đặt làm.
                </span>
              </label>
              <label className="checklist-item">
                <input type="checkbox" className="chk-prepress" name="prepress" />
                <span>
                  Đồng ý khóa mẫu này làm căn cứ sản xuất (mọi thay đổi sau đó tính phí phát sinh riêng).
                </span>
              </label>
              <div className="checklist-item">
                <input type="checkbox" id="chk-prepress-consent" className="chk-prepress" name="prepress" />
                <span>
                  <label htmlFor="chk-prepress-consent" style={{ cursor: 'pointer' }}>
                    Đồng ý xử lý họ tên, SĐT, chữ ký vẽ tay làm thông điệp dữ liệu chốt mẫu theo{' '}
                  </label>
                  <a href="/chinh-sach#chu-ky" target="_blank" rel="noopener">
                    Điều khoản &amp; Bảo mật dữ liệu
                  </a>
                  <label htmlFor="chk-prepress-consent" style={{ cursor: 'pointer' }}>.</label>
                </span>
              </div>
            </div>
            <div
              className="field-error"
              id="checklist-error"
              hidden={error !== 'checklist'}
              style={{ marginBottom: '10px' }}
            >
              Vui lòng đánh dấu xác nhận đủ 4 mục kiểm tra &amp; đồng ý dữ liệu trước khi chốt mẫu.
            </div>

            <div
              id="approve-open-pins-warn"
              className="callout callout-danger text-sm"
              hidden={!openPins}
              style={{ marginBottom: '12px' }}
            >
              Hiện còn {openPins} góp ý chưa đánh dấu Đã sửa trên Bản {versionNumber}.
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="apr-name">Họ tên người duyệt *</label>
                <input
                  className="input"
                  id="apr-name"
                  name="approverName"
                  defaultValue={clientName}
                  required
                  placeholder="VD: Nguyễn Thị Lan"
                />
              </div>
              <div className="field">
                <label htmlFor="apr-phone">Số điện thoại xác nhận</label>
                <input
                  className="input"
                  id="apr-phone"
                  name="approverPhone"
                  defaultValue={clientPhone}
                  placeholder="09xx xxx xxx"
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="apr-note">Lời nhắn thêm cho xưởng (tùy chọn)</label>
              <input className="input" id="apr-note" name="note" placeholder="VD: Giao trước 17h thứ Sáu." />
            </div>
            <div className="field">
              <div className="row-between" style={{ marginBottom: '6px' }}>
                <label id="sig-label" style={{ margin: '0' }}>
                  Chữ ký xác nhận (vẽ bằng ngón tay hoặc chuột)
                </label>
                <button type="button" className="btn btn-sm" id="btn-clear-sig" onClick={clearSignature}>
                  Ký lại
                </button>
              </div>
              <div className="sig-wrap">
                <canvas
                  {...signatureProps}
                  className="sig-canvas"
                  id="sig-canvas"
                  aria-labelledby="sig-label"
                ></canvas>
              </div>
              <div className="field-error" id="sig-error" hidden={error !== 'signature'}>
                Vui lòng vẽ chữ ký tay rõ nét vào khung chữ ký trước khi chốt.
              </div>
            </div>
            <div className="actions-end">
              <button type="button" className="btn" data-close-modal="modal-approve">
                Kiểm tra lại
              </button>
              <button
                type="submit"
                className="btn btn-success"
                id="btn-submit-approve"
                disabled={Boolean(busy)}
              >
                Ký Chốt &amp; Khóa Bản In
              </button>
            </div>
          </form>
        </div>
      </DialogBackdrop>

      <DialogBackdrop
        id="modal-report-deposit"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dep-modal-title"
      >
        <div className="modal modal-sm">
          <div className="modal-header">
            <strong id="dep-modal-title">Báo Đã Chuyển Khoản Cọc</strong>
            <button
              type="button"
              className="btn btn-sm"
              data-close-modal="modal-report-deposit"
              aria-label="Đóng hộp thoại"
            >
              Đóng
            </button>
          </div>
          <form
            className="modal-body"
            key={String(active === 'modal-report-deposit')}
            id="form-report-deposit"
            onSubmit={submitDeposit}
          >
            <p className="text-sm text-muted" style={{ marginTop: '0' }}>
              Sau khi bấm gửi, xưởng sẽ kiểm tra tài khoản và đưa đơn vào sản xuất ngay.
            </p>
            <div className="field">
              <label htmlFor="dep-note">Ghi chú giao dịch (tùy chọn)</label>
              <input className="input" id="dep-note" name="note" placeholder="VD: Đã CK từ VCB lúc 10:30" />
            </div>
            <div className="actions-end">
              <button type="button" className="btn" data-close-modal="modal-report-deposit">
                Hủy
              </button>
              <button
                type="submit"
                className="btn btn-success"
                id="btn-submit-report-dep"
                disabled={Boolean(busy)}
              >
                Xác nhận đã chuyển khoản
              </button>
            </div>
          </form>
        </div>
      </DialogBackdrop>
    </>,
    document.body,
  );
}
