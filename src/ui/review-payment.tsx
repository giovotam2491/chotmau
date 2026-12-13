import type { ReviewProject } from './review-model';
import {openModal} from '../studio/dialogs.tsx';
import React, { useState } from 'react';
import {
  bankNameByBin,
  buildVietQrUrl,
  copyText,
  depositStatusMeta,
  formatDateTime,
  formatVnd,
} from './common.ts';

export function Certificate({ project }: {project: ReviewProject}) {
  const approval = project.approval;
  if (!approval) return null;
  const version =
    project.versions.find((v) => v.id === project.approved_version_id) || project.versions.at(-1);
  const number = version?.version_number || 1;
  const copyCertificate = () => {
    const total = approval.total_amount > 0 ? approval.total_amount : project.total_amount;
    const deposit = approval.deposit_amount > 0 ? approval.deposit_amount : project.deposit_amount;
    const money = [
      !project.hide_price && total > 0 && 'Tổng đơn: ' + formatVnd(total),
      deposit > 0 && 'Đặt cọc: ' + formatVnd(deposit),
    ]
      .filter(Boolean)
      .join(' • ');
    copyText(
      [
        'XÁC NHẬN CHỐT MẪU [' + approval.verification_code + ']',
        'Đơn hàng: ' + project.title + ' (Bản ' + number + ')',
        'Người duyệt: ' + approval.approver_name,
        money,
        'Thời gian: ' + formatDateTime(approval.approved_at),
        window.location.href,
      ]
        .filter(Boolean)
        .join('\n'),
      'Đã copy xác nhận chốt mẫu!',
    );
  }
  return (
    <div className="cert-box" style={{ marginBottom: 16 }}>
      <h2 className="panel-title">{project.title}</h2>
      <div className="row-between" style={{ marginBottom: 8 }}>
        <div className="actions-row" style={{ gap: 8 }}>
          <strong className="text-success text-base">Phiếu xác nhận chốt mẫu</strong>
          <span className="cert-code">
            {approval.verification_code}
          </span>
        </div>
        <span className="ink-stamp">ĐÃ DUYỆT IN</span>
      </div>
      <div className="text-sm" style={{ display: 'grid', gap: 4 }}>
        <div>
          <strong>Phiên bản đã chốt:</strong> Bản V{number}
        </div>
        <div>
          <strong>Người xác nhận:</strong> {approval.approver_name}
          {approval.approver_phone && ' — ' + approval.approver_phone}
        </div>
        <div>
          <strong>Thời gian chốt:</strong> {formatDateTime(approval.approved_at)}
        </div>
        {approval.note && (
          <div>
            <strong>Ghi chú:</strong> "{approval.note}"
          </div>
        )}
      </div>
      {approval.signature_data && (
        <div style={{ marginTop: 10 }}>
          <div className="text-xs text-muted" style={{ marginBottom: 4 }}>
            Chữ ký xác nhận:
          </div>
          <img className="sig-preview" src={approval.signature_data} alt="Chữ ký xác nhận" />
        </div>
      )}
      <div className="actions-row no-print" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn-sm" id="btn-print-cert" onClick={() => window.print()}>
          In / Lưu PDF phiếu này
        </button>
        <button type="button" className="btn btn-success btn-sm" id="btn-copy-cert" onClick={copyCertificate}>
          Copy xác nhận gửi Zalo
        </button>
      </div>
      <div className="text-xs text-muted" style={{ marginTop: 8 }}>
        Thông điệp dữ liệu xác nhận nghiệm thu mẫu theo thỏa thuận giữa Xưởng và Khách hàng (
        <a href="/chinh-sach#chu-ky" target="_blank" rel="noopener">
          Xem quy định
        </a>
        ).
      </div>
    </div>
  );
}

export function Deposit({ project }: {project: ReviewProject}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const ws = project.workspace;
  if (!['approved', 'completed'].includes(project.status) || !(project.deposit_amount > 0)) return null;
  const info = 'COC ' + (project.approval?.verification_code || project.share_token.toUpperCase());
  const meta = depositStatusMeta(project.deposit_amount, project.deposit_status);
  const hasBank = Boolean(ws.bank_bin && ws.bank_account);
  const qr =
    hasBank ?
    buildVietQrUrl({
      bankBin: ws.bank_bin,
      accountNo: ws.bank_account,
      accountName: ws.bank_owner,
      amount: project.deposit_amount,
      info,
    }) : '';
  const rows: [string, React.ReactNode, string, string, string, string][] = [
    [
      'Số tài khoản',
      ws.bank_account,
      'btn-copy-stk',
      'Sao chép STK',
      ws.bank_account,
      'Đã sao chép số tài khoản!',
    ],
    [
      'Số tiền cần chuyển',
      formatVnd(project.deposit_amount),
      'btn-copy-amt',
      'Sao chép số tiền',
      String(project.deposit_amount),
      'Đã sao chép số tiền cọc!',
    ],
    [
      'Nội dung CK bắt buộc',
      <code className="mono">{info}</code>,
      'btn-copy-nd',
      'Sao chép ND',
      info,
      'Đã sao chép nội dung chuyển khoản!',
    ],
  ];
  return (
    <div className="deposit-card no-print">
      <div className="row-between">
        <strong className="text-base">ĐẶT CỌC SẢN XUẤT{hasBank && ' QUA VIETQR'}</strong>
        {meta && <span className={'badge ' + meta.cls}>{meta.label}</span>}
      </div>
      {hasBank ? (
        <>
          <p className="text-sm">
            Cọc <strong>{formatVnd(project.deposit_amount)}</strong> cho đơn <strong>{project.title}</strong>
          </p>
          <div className="deposit-grid">
            <div className="qr-frame">
              {failedUrl === qr ? (
                <div
                  id="vietqr-fallback"
                  className="text-xs text-muted"
                  style={{ padding: 12, textAlign: 'center' }}
                >
                  Không tải được ảnh QR — vui lòng dùng nút Sao chép STK &amp; Nội dung CK bên cạnh.
                </div>
              ) : (
                <img id="vietqr-img" src={qr} alt="Mã VietQR đặt cọc" onError={() => setFailedUrl(qr)} />
              )}
            </div>
            <div>
              <div className="copy-row">
                <div>
                  <div className="text-xs text-muted">Ngân hàng</div>
                  <strong>{bankNameByBin(ws.bank_bin)}</strong>
                </div>
                <span className="text-sm text-muted">{ws.bank_owner || ws.name}</span>
              </div>
              {rows.map(([name, value, id, label, text, toast]) => (
                <div className="copy-row" key={id}>
                  <div>
                    <div className="text-xs text-muted">{name}</div>
                    <strong className="mono">{value}</strong>
                  </div>
                  <button type="button" className="btn btn-sm" id={id} onClick={() => copyText(text, toast)}>
                    {label}
                  </button>
                </div>
              ))}
              {project.deposit_status === 'confirmed' ? (
                <div className="text-sm text-success" style={{ fontWeight: 700 }}>
                  Xưởng đã xác nhận nhận tiền cọc và đưa đơn vào sản xuất.
                </div>
              ) : project.deposit_status === 'reported_paid' ? (
                <div className="text-sm text-warning" style={{ fontWeight: 700 }}>
                  Đã gửi báo chuyển khoản — đang chờ xưởng xác nhận nhận tiền.
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-accent btn-block"
                  id="btn-open-report-deposit"
                  style={{ marginTop: 6 }}
                  onClick={() => {
                    openModal('modal-report-deposit');
                  }}
                >
                  Tôi đã chuyển khoản đặt cọc
                </button>
              )}
            </div>
          </div>
        </>
      ) : (
        <p className="text-sm">
          Đơn {project.title}. Vui lòng liên hệ Zalo xưởng{' '}
          {ws.phone ? (
            <a href={'tel:' + ws.phone.replace(/\s+/g, '')} className="text-primary">
              {ws.phone}
            </a>
          ) : (
            'qua điện thoại'
          )}{' '}
          để nhận số tài khoản chuyển cọc <strong>{formatVnd(project.deposit_amount)}</strong> (Nội dung:{' '}
          <code className="mono">{info}</code>).
        </p>
      )}
    </div>
  );
}
