import type { ReviewProject, DesignVersion } from './review-model';
import { formatVnd, formatDateTime } from './common.ts';
export function icon(name: string, extraClass = '') {
  const cls = `icon ${extraClass}`.trim();
  const paths: Record<string, React.ReactNode> = {
    lock: (
      <>
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </>
    ),
    shield: (
      <>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    check: <path d="M20 6 9 17l-5-5" />,
    pin: (
      <>
        <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z" />
        <circle cx="12" cy="11" r="2.2" />
      </>
    ),
    printer: (
      <>
        <path d="M6 9V3h12v6" />
        <rect x="6" y="14" width="12" height="7" />
        <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      </>
    ),
    copy: (
      <>
        <rect x="9" y="9" width="13" height="13" rx="2" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
      </>
    ),
    external: (
      <>
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        <path d="M15 3h6v6" />
        <path d="M10 14 21 3" />
      </>
    ),
    plus: (
      <>
        <path d="M12 5v14" />
        <path d="M5 12h14" />
      </>
    ),
    layers: (
      <>
        <path d="m12 2 9 4.5-9 4.5-9-4.5L12 2z" />
        <path d="m3 11.5 9 4.5 9-4.5" />
        <path d="m3 16.5 9 4.5 9-4.5" />
      </>
    ),
    qr: (
      <>
        <rect x="3" y="3" width="7" height="7" />
        <rect x="14" y="3" width="7" height="7" />
        <rect x="3" y="14" width="7" height="7" />
        <path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2" />
      </>
    ),
    arrowRight: (
      <>
        <path d="M5 12h14" />
        <path d="m13 6 6 6-6 6" />
      </>
    ),
    chevronDown: <path d="m6 9 6 6 6-6" />,
    edit: (
      <>
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
      </>
    ),
    list: (
      <>
        <path d="M8 6h13" />
        <path d="M8 12h13" />
        <path d="M8 18h13" />
        <path d="M3 6h.01" />
        <path d="M3 12h.01" />
        <path d="M3 18h.01" />
      </>
    ),
  };
  const body = paths[name] || paths.check;
  return (
    <svg
      className={cls}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {body}
    </svg>
  );
}

/* Lucian UX/UI Prompt #440 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#440 */
export function renderEmpty(title: string, subtitle = '') {
  return (
    <div className="u440 empty-svg-wrap">
      <svg className="u440-il" viewBox="0 0 160 120" fill="none" aria-hidden="true">
        <ellipse className="sh" cx="80" cy="114" rx="48" ry="5" />
        <path className="sp" d="M138 22l1.8 4.4 4.4 1.8-4.4 1.8-1.8 4.4-1.8-4.4-4.4-1.8 4.4-1.8z" />
        <path className="sp" d="M20 40l1.4 3.4 3.4 1.4-3.4 1.4-1.4 3.4-1.4-3.4-3.4-1.4 3.4-1.4z" />
        <path className="sp" d="M128 70l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z" />
        <g className="fol">
          <path
            className="bk"
            d="M28 34a8 8 0 0 1 8-8h22a6 6 0 0 1 4.6 2.2l4.6 5.8H124a8 8 0 0 1 8 8v58a8 8 0 0 1-8 8H36a8 8 0 0 1-8-8z"
          />
          <g className="doc" style={{ opacity: '1', transform: 'translateY(-8px) rotate(-3deg)' }}>
            <rect className="p" x="50" y="24" width="60" height="58" rx="6" />
            <rect className="hd" x="57" y="31" width="20" height="5" rx="2.5" />
            <rect className="ln" x="57" y="42" width="44" height="3.5" rx="1.75" />
            <rect className="ln" x="57" y="50" width="36" height="3.5" rx="1.75" />
          </g>
          <path
            className="fr"
            d="M22 56a8 8 0 0 1 8-8h100a8 8 0 0 1 8 8.6l-4.4 44a8 8 0 0 1-8 7.4H34.4a8 8 0 0 1-8-7.4z"
          />
          <path className="fh" d="M30 48h100a8 8 0 0 1 8 8.6l-.3 3H22.1l-.1-3.6A8 8 0 0 1 30 48z" />
        </g>
      </svg>
      <div className="u440-title">{title}</div>
      {subtitle ? <div className="u440-sub">{subtitle}</div> : ''}
    </div>
  );
}

export function renderSpecTable(project: ReviewProject, { includeInternal = false, hideFinance = false } = {}) {
  const canShowTotal = !hideFinance && (includeInternal || !project.hide_price);
  const rawTotal = project.approval && project.approval.total_amount > 0 ? project.approval.total_amount : project.total_amount;
  const total = canShowTotal ? rawTotal : 0;
  const deposit = hideFinance
    ? 0
    : project.approval && project.approval.deposit_amount > 0
      ? project.approval.deposit_amount
      : project.deposit_amount;
  const remaining = total > 0 && deposit > 0 ? Math.max(0, total - deposit) : 0;

  const rows: ([string, React.ReactNode] | null)[] = [
    ['Hạng mục', project.title],
    ['Khách hàng', `${project.client_name}${project.client_phone ? ` — ${project.client_phone}` : ''}`],
    project.spec_size ? ['Kích thước', project.spec_size] : null,
    project.spec_material ? ['Chất liệu', project.spec_material] : null,
    project.spec_quantity ? ['Số lượng', project.spec_quantity] : null,
    project.spec_finishing ? ['Gia công', project.spec_finishing] : null,
    project.install_address ? ['Địa chỉ giao/lắp', project.install_address] : null,
    total > 0 ? ['Tổng giá trị', <strong>{formatVnd(total)}</strong>] : null,
    deposit > 0 ? ['Yêu cầu đặt cọc', <strong>{formatVnd(deposit)}</strong>] : null,
    remaining > 0 ? ['Còn lại khi giao', <strong>{formatVnd(remaining)}</strong>] : null,
    project.due_date ? ['Hẹn giao / Lắp', project.due_date] : null,
    includeInternal && project.internal_note
      ? ['Lưu ý nội bộ xưởng', <strong className="text-danger">{project.internal_note}</strong>]
      : null,
  ];

  return (
    <table className="spec-table">
      <tbody>
        {rows.filter(row => row !== null).map(([k, v]) => (
          <tr key={k}>
            <th>{k}</th>
            <td>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function renderPrintNotes(
  project: ReviewProject,
  version: DesignVersion | undefined,
  {
    includeInternal = false,
    hideFinance = false,
    watermarkText = '',
    workspaceName = '',
    workspacePhone = '',
  } = {},
) {
  const pages = version?.pages?.length
    ? version.pages
    : version?.image_path
      ? [{ id: `pg_${version.id}_1`, page_number: 1, label: 'Trang 1', image_path: version.image_path }]
      : [];
  const pageMap = new Map(pages.map((p) => [p.id, p.label]));
  const anns = version?.annotations || [];

  const watermarkHtml = watermarkText ? (
    <div className="watermark-overlay">
      {Array.from({ length: 9 }).map((_, i) => (
        <span key={i}>{watermarkText}</span>
      ))}
    </div>
  ) : (
    ''
  );

  const pagesPrintHtml = pages.map((pg, idx) => {
    const pageAnns = anns.filter((a) => !a.page_id || a.page_id === pg.id);
    const pinsHtml = pageAnns.map((a) => (
      <span
        key={a.id}
        className="pin-marker"
        style={{ '--pin-x': `${a.x_percent}%`, '--pin-y': `${a.y_percent}%` }}
      >
        {a.pin_number}
      </span>
    ));
    return (
      <div key={pg.id} className="print-page-card">
        <div className="print-page-title">
          <span>
            Mặt / Trang {idx + 1}/{pages.length}: {pg.label || `Trang ${idx + 1}`}
          </span>
          <span>
            Bản V{version?.version_number || 1} ({pageAnns.length} ghim)
          </span>
        </div>
        <div className="print-artwork-wrap">
          <img className="print-artwork-img" src={pg.image_path} alt={pg.label} />
          {watermarkHtml}
          {pinsHtml}
        </div>
      </div>
    );
  });

  const notesRows =
    anns.length === 0 ? (
      <div className="text-xs text-muted">Không có ghi chú chỉnh sửa bổ sung trên bản này.</div>
    ) : (
      anns.map((a) => {
        const pgLabel = pageMap.get(a.page_id) ? ` [${pageMap.get(a.page_id)}]` : '';
        const stateText = a.status === 'resolved' ? 'Đã sửa' : 'Lưu ý';
        const repliesHtml = (a.replies || []).map((r) => (
          <div key={r.id} className="ann-reply-item">
            <strong>{r.author_name}:</strong> {r.content}
          </div>
        ));
        return (
          <div key={a.id} className="log-item">
            <strong>
              #{a.pin_number}
              {pgLabel} ({a.author_name} — {stateText}):
            </strong>{' '}
            {a.content}
            {repliesHtml}
          </div>
        );
      })
    );

  const sigImg = project.approval?.signature_data ? (
    <img src={project.approval.signature_data} alt="Chữ ký khách" className="sig-preview-print" />
  ) : (
    ''
  );

  const wsTitle = workspaceName || project.workspace?.name || 'Xưởng ChốtMẫu';
  const wsTel = workspacePhone || project.workspace?.phone || '';
  const stampLabel =
    project.status === 'approved' || project.status === 'completed' ? 'ĐÃ DUYỆT IN' : 'BẢN XEM MẪU';

  return (
    <div className="print-only print-work-order">
      <div className="print-header">
        <div>
          <div className="panel-title">{wsTitle}</div>
          {wsTel ? <div className="text-xs">Hotline: {wsTel}</div> : ''}
          <div className="text-xs">
            Đơn hàng: <strong>{project.title}</strong> | Bản V{version?.version_number || 1} ({pages.length}{' '}
            mặt/trang)
          </div>
        </div>
        <div>
          <span className="ink-stamp">{stampLabel}</span>
          {project.approval?.verification_code ? (
            <div className="text-xs">
              Mã xác thực: <strong>{project.approval.verification_code}</strong>
            </div>
          ) : (
            ''
          )}
          {project.approval?.approved_at ? (
            <div className="text-xs">Duyệt lúc: {formatDateTime(project.approval.approved_at)}</div>
          ) : (
            ''
          )}
        </div>
      </div>

      {renderSpecTable(project, { includeInternal, hideFinance })}
      {pagesPrintHtml}

      <div className="print-notes">
        <div className="kicker-label">Danh sách ghi chú & trao đổi ({anns.length})</div>
        {notesRows}
      </div>
      <div className="print-signoff">
        <div className="print-sign-box">
          <div className="text-xs">
            <strong>KHÁCH HÀNG XÁC NHẬN CHỐT IN</strong>
          </div>
          <div className="text-xs">{project.approval?.approver_name || project.client_name}</div>
          {sigImg}
        </div>
        <div className="print-sign-box">
          <div className="text-xs">
            <strong>THỢ ĐỨNG MÁY / GIA CÔNG KÝ NHẬN</strong>
          </div>
          <div className="text-xs text-muted">
            Kiểm tra đúng bản V{version?.version_number || 1} ({pages.length} trang) & quy cách trước khi
            cắt/in
          </div>
        </div>
      </div>
    </div>
  );
}

export function resolveComparisonPair(versions: DesignVersion[], current?: DesignVersion | null) {
  if (!current || versions.length < 2) return null;
  const idx = versions.findIndex((v) => v.id === current.id);
  if (idx === -1) return null;
  const older = idx > 0 ? versions[idx - 1] : versions[0];
  const newer = idx > 0 ? current : versions[versions.length - 1];
  if (!older || !newer || older.id === newer.id) return null;
  return { older, newer };
}

export function VersionCompareBox({
  older,
  newer,
  pageIndex = 0,
  watermarkText = '',
  onClose,
}: {
  older: DesignVersion;
  newer: DesignVersion;
  pageIndex?: number;
  watermarkText?: string;
  onClose: () => void;
}) {
  const safeIdx = Math.max(0, pageIndex);
  const olderPages = older.pages?.length ? older.pages : [{ label: 'Trang 1', image_path: older.image_path }];
  const newerPages = newer.pages?.length ? newer.pages : [{ label: 'Trang 1', image_path: newer.image_path }];
  const olderPage = olderPages[Math.min(safeIdx, olderPages.length - 1)] || olderPages[0];
  const newerPage = newerPages[Math.min(safeIdx, newerPages.length - 1)] || newerPages[0];
  const blockContext = watermarkText ? (e: React.MouseEvent) => e.preventDefault() : undefined;

  return (
    <div className="version-compare-box no-print" id="version-compare-box">
      <div className="version-compare-head">
        <span>
          Đối chiếu trước / sau: <strong>Bản V{older.version_number}</strong> ↔{' '}
          <strong>Bản V{newer.version_number}</strong>
          {newerPage?.label ? ` · ${newerPage.label}` : ''}
        </span>
        <button type="button" className="btn btn-sm version-compare-close" onClick={onClose} aria-label="Đóng khung so sánh">
          ✕ Đóng
        </button>
      </div>
      <div className="version-compare-grid">
        <div className="version-compare-col">
          <div className="version-compare-label">
            <span>
              Bản {older.version_number} · {olderPage?.label || 'Mặt 1'}
            </span>
            <span className="badge badge-locked">{older.is_locked ? 'Đã khóa' : 'Bản cũ'}</span>
          </div>
          <div className="version-compare-frame" onContextMenu={blockContext}>
            <img
              src={olderPage.image_path}
              alt={`Bản ${older.version_number} - ${olderPage?.label || 'Mặt 1'}`}
              draggable={false}
            />
            {watermarkText && (
              <div className="watermark-overlay">
                {Array.from({ length: 9 }, (_, i) => (
                  <span key={i}>{watermarkText}</span>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="version-compare-col">
          <div className="version-compare-label">
            <span>
              Bản {newer.version_number} · {newerPage?.label || 'Mặt 1'}
            </span>
            <span className="badge badge-approved">Bản cập nhật</span>
          </div>
          <div className="version-compare-frame" onContextMenu={blockContext}>
            <img
              src={newerPage.image_path}
              alt={`Bản ${newer.version_number} - ${newerPage?.label || 'Mặt 1'}`}
              draggable={false}
            />
            {watermarkText && (
              <div className="watermark-overlay">
                {Array.from({ length: 9 }, (_, i) => (
                  <span key={i}>{watermarkText}</span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
