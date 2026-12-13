import { formatVnd } from './common.ts';
import {
  formatBytes,
  formatCompactVnd,
  zaloUrl,
  type AdminTab,
  type Dashboard,
} from './admin-data';
import { approveSubscription, type BillingProps, type WorkspaceFilter } from './admin-billing';

interface OverviewProps extends BillingProps {
  onNavigate: (tab: AdminTab, filter?: WorkspaceFilter) => void;
}

function RevenueChart({ data }: { data: Dashboard }) {
  const months = data.revenueByMonth && data.revenueByMonth.length ? data.revenueByMonth : [];
  const maxVal = Math.max(100_000, ...months.map((m) => Math.max(m.gross, m.net)));
  const totalGross6m = months.reduce((sum, m) => sum + m.gross, 0);
  const totalRefund6m = months.reduce((sum, m) => sum + m.refunded, 0);
  const totalTx6m = months.reduce((sum, m) => sum + m.txCount, 0);

  const chartLeft = 18;
  const chartRight = 542;
  const chartTop = 28;
  const chartBottom = 172;
  const plotHeight = chartBottom - chartTop;
  const slotWidth = months.length ? (chartRight - chartLeft) / months.length : 80;

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <span className="panel-title">Doanh Thu Pro 6 Tháng Gần Nhất</span>
          <div className="text-xs text-muted">Theo dõi doanh thu gộp và thực thu ròng sau hoàn tiền</div>
        </div>
        <div className="adm-chart-legend" aria-hidden="true">
          <span className="adm-legend-item">
            <i className="adm-legend-swatch" style={{ background: 'color-mix(in srgb, var(--cm-accent) 28%, transparent)' }} />
            Thu gộp
          </span>
          <span className="adm-legend-item">
            <i className="adm-legend-swatch" style={{ background: 'var(--cm-accent)' }} />
            Thực thu ròng
          </span>
        </div>
      </div>
      <div className="panel-body">
        <div className="adm-chart-wrap">
          <svg
            className="adm-chart-svg"
            viewBox="0 0 560 210"
            role="img"
            aria-label="Biểu đồ doanh thu 6 tháng gần nhất"
          >
            {[0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = chartBottom - plotHeight * ratio;
              return (
                <line
                  key={ratio}
                  x1={chartLeft}
                  y1={y}
                  x2={chartRight}
                  y2={y}
                  stroke="var(--cm-line)"
                  strokeDasharray="3 4"
                />
              );
            })}
            <line x1={chartLeft} y1={chartBottom} x2={chartRight} y2={chartBottom} stroke="var(--cm-line-2)" />

            {months.map((m, idx) => {
              const cx = chartLeft + slotWidth * idx + slotWidth / 2;
              const barW = Math.min(26, slotWidth * 0.28);
              const grossH = m.gross > 0 ? Math.max(4, Math.round((m.gross / maxVal) * plotHeight)) : 2;
              const netVal = Math.max(0, m.net);
              const netH = netVal > 0 ? Math.max(4, Math.round((netVal / maxVal) * plotHeight)) : 2;
              const topY = Math.min(chartBottom - grossH, chartBottom - netH) - 7;
              return (
                <g key={m.month}>
                  <rect
                    x={cx - barW - 2}
                    y={chartBottom - grossH}
                    width={barW}
                    height={grossH}
                    rx={4}
                    fill="color-mix(in srgb, var(--cm-accent) 30%, transparent)"
                  />
                  <rect
                    x={cx + 2}
                    y={chartBottom - netH}
                    width={barW}
                    height={netH}
                    rx={4}
                    fill={m.net < 0 ? 'var(--cm-danger)' : 'var(--cm-accent)'}
                  />
                  <text
                    x={cx}
                    y={Math.max(14, topY)}
                    textAnchor="middle"
                    fill="var(--cm-ink-2)"
                    fontSize="10"
                    fontWeight="700"
                    fontFamily="var(--cm-font-mono)"
                  >
                    {m.refunded > 0
                      ? `${formatCompactVnd(m.net)}/${formatCompactVnd(m.gross)}`
                      : formatCompactVnd(m.net)}
                  </text>
                  <text
                    x={cx}
                    y={chartBottom + 20}
                    textAnchor="middle"
                    fill="var(--cm-ink)"
                    fontSize="11.5"
                    fontWeight="700"
                  >
                    {m.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="adm-mini-strip">
          <div className="adm-mini-cell">
            <span>Tổng thu 6 tháng</span>
            <strong>{formatVnd(totalGross6m)}</strong>
          </div>
          <div className="adm-mini-cell">
            <span>Hoàn tiền 6 tháng</span>
            <strong className={totalRefund6m > 0 ? 'text-danger' : ''}>{formatVnd(totalRefund6m)}</strong>
          </div>
          <div className="adm-mini-cell">
            <span>Giao dịch Pro 6T</span>
            <strong>{totalTx6m} GD</strong>
          </div>
        </div>
      </div>
    </div>
  );
}

function ConversionFunnel({
  data,
  onNavigate,
}: {
  data: Dashboard;
  onNavigate: (tab: AdminTab, filter?: WorkspaceFilter) => void;
}) {
  const s = data.stats;
  const total = Math.max(1, s.totalWorkspaces);
  const freeCount = s.freeWorkspaces ?? Math.max(0, s.totalWorkspaces - s.proWorkspaces - (s.suspendedWorkspaces || 0));
  const expiredCount = s.expiredProWorkspaces ?? 0;
  const suspendedCount = s.suspendedWorkspaces ?? 0;

  const rows: Array<{
    label: string;
    count: number;
    tone: string;
    filter: WorkspaceFilter;
  }> = [
    { label: 'Free đang hoạt động', count: freeCount, tone: '', filter: 'free' },
    { label: 'Đang gói Pro trả phí', count: s.proWorkspaces, tone: 'is-success', filter: 'pro' },
    { label: 'Pro sắp hết hạn (≤7 ngày)', count: s.expiringPro, tone: 'is-warn', filter: 'expiring' },
    { label: 'Pro đã hết hạn', count: expiredCount, tone: 'is-danger', filter: 'expired' },
  ];
  if (suspendedCount > 0) {
    rows.push({ label: 'Đang tạm khóa', count: suspendedCount, tone: 'is-muted', filter: 'suspended' });
  }

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <span className="panel-title">Phễu Chuyển Đổi &amp; Giữ Chân Xưởng</span>
          <div className="text-xs text-muted">
            Tỷ lệ chuyển đổi Pro: <strong className="mono">{s.conversionRatePct ?? 0}%</strong> trên {s.totalWorkspaces} xưởng thật
          </div>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => onNavigate('workspaces', 'all')}
        >
          Mở danh bạ
        </button>
      </div>
      <div className="panel-body">
        <div className="adm-funnel-list">
          {rows.map((row) => {
            const pct = s.totalWorkspaces > 0 ? Math.round((row.count / total) * 100) : 0;
            return (
              <div key={row.label} className="adm-funnel-item">
                <div className="adm-funnel-head">
                  <button
                    type="button"
                    className="adm-link-btn"
                    style={{ color: 'var(--cm-ink)' }}
                    onClick={() => onNavigate('workspaces', row.filter)}
                  >
                    {row.label}
                  </button>
                  <span className="mono text-xs">
                    <strong>{row.count}</strong> xưởng ({pct}%)
                  </span>
                </div>
                <div className="adm-meter" aria-hidden="true">
                  <div
                    className={`adm-meter-fill ${row.tone}`}
                    style={{ width: `${row.count > 0 ? Math.max(4, pct) : 0}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="adm-mini-strip">
          <div className="adm-mini-cell">
            <span>Đơn đã duyệt</span>
            <strong className="text-success">{s.approvedProjects ?? 0}</strong>
          </div>
          <div className="adm-mini-cell">
            <span>Chờ khách duyệt</span>
            <strong className="text-primary">{s.pendingReviewProjects ?? 0}</strong>
          </div>
          <div className="adm-mini-cell">
            <span>Yêu cầu sửa</span>
            <strong className="text-warning">{s.changesRequestedProjects ?? 0}</strong>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AdminOverview(props: OverviewProps) {
  const { data, onNavigate } = props;
  const s = data.stats;
  const prevRev = s.previousMonthRevenue ?? 0;
  const revDiffPct =
    prevRev > 0
      ? Math.round(((s.monthlyRevenue - prevRev) / prevRev) * 100)
      : s.monthlyRevenue > 0
        ? 100
        : 0;

  const pendingUpgrades = data.upgradeRequests.filter((r) => r.status === 'pending');
  const expiringList = data.workspaces.filter((w) => !w.is_demo && w.expiring_soon);
  const opsAlerts: Array<{ id: string; title: string; detail: string; urgent?: boolean }> = [];
  if (!data.systemHealth.backups.length) {
    opsAlerts.push({
      id: 'no-backup',
      title: 'Chưa có bản sao lưu dữ liệu nào',
      detail: 'Chạy Backup PostgreSQL & Uploads để bảo vệ dữ liệu xưởng.',
      urgent: true,
    });
  }
  if (data.systemHealth.disk?.freePct != null && data.systemHealth.disk.freePct < 15) {
    opsAlerts.push({
      id: 'low-disk',
      title: `Dung lượng ổ đĩa thấp (${data.systemHealth.disk.freePct}%)`,
      detail: `Còn trống ${formatBytes(data.systemHealth.disk.freeBytes)}. Cần dọn file hoặc mở rộng ổ đĩa.`,
      urgent: true,
    });
  }
  if (s.orphanCount > 0) {
    opsAlerts.push({
      id: 'orphans',
      title: `Có ${s.orphanCount} file ảnh mồ côi chưa gắn đơn`,
      detail: `Có thể giải phóng ${formatBytes(s.orphanBytes)} trong mục Hệ thống & Sao lưu.`,
    });
  }

  return (
    <section id="adm-tab-overview" aria-label="Tổng quan điều hành">
      <div className="adm-kpi-grid" aria-label="Tổng quan tài chính và hệ thống">
        <article className="adm-kpi-card is-accent">
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Doanh Thu Tháng</span>
            <span className="adm-kpi-icon is-primary" aria-hidden="true">
              <svg className="adm-icon-16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
              </svg>
            </span>
          </div>
          <div className="adm-kpi-value-row">
            <div className="adm-kpi-value text-primary" id="adm-stat-rev">
              {formatVnd(s.monthlyRevenue)}
            </div>
            <span className={`badge ${revDiffPct >= 0 ? 'badge-approved' : 'badge-changes'} mono`}>
              {prevRev === 0 && s.monthlyRevenue > 0
                ? 'Mới tháng này'
                : `${revDiffPct >= 0 ? '+' : ''}${revDiffPct}% vs T-1`}
            </span>
          </div>
          <div className="adm-kpi-sub">
            <span id="adm-stat-total-rev">
              Lũy kế: {formatVnd(s.totalRevenue)} • MRR: {formatVnd(s.estimatedMrr ?? 0)}
            </span>
          </div>
        </article>

        <article className="adm-kpi-card is-success">
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Xưởng Đang Pro</span>
            <span className="adm-kpi-icon is-success" aria-hidden="true">
              <svg className="adm-icon-16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" />
              </svg>
            </span>
          </div>
          <div className="adm-kpi-value-row">
            <div className="adm-kpi-value text-success" id="adm-stat-pro">
              {s.proWorkspaces}
            </div>
            <span className="badge badge-approved mono">{s.conversionRatePct ?? 0}% chuyển đổi</span>
          </div>
          <div className="adm-kpi-sub">
            <button
              type="button"
              className="adm-link-btn"
              id="adm-stat-expiring"
              style={{ color: s.expiringPro > 0 ? 'var(--color-warning-text)' : 'var(--cm-ink-2)' }}
              onClick={() => onNavigate('workspaces', 'expiring')}
            >
              {s.expiringPro} sắp hết hạn (≤7d)
            </button>
          </div>
        </article>

        <article className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Tổng Xưởng Thật</span>
            <span className="adm-kpi-icon" aria-hidden="true">
              <svg className="adm-icon-16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4" />
              </svg>
            </span>
          </div>
          <div className="adm-kpi-value-row">
            <div className="adm-kpi-value" id="adm-stat-ws">
              {s.totalWorkspaces}
            </div>
            <span className="badge badge-locked mono">
              {s.freeWorkspaces ?? 0} Free • {s.suspendedWorkspaces ?? 0} Khóa
            </span>
          </div>
          <div className="adm-kpi-sub">
            <button
              type="button"
              className="adm-link-btn"
              id="adm-stat-pending"
              onClick={() => onNavigate('upgrades')}
            >
              {s.pendingUpgrades} chờ duyệt Pro
              {(s.pendingPayosOrders ?? 0) > 0 ? ` • ${s.pendingPayosOrders} payOS chờ` : ''}
            </button>
          </div>
        </article>

        <article className={`adm-kpi-card ${s.orphanCount > 0 ? 'is-warn' : ''}`}>
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Đơn / Dung Lượng</span>
            <span className="adm-kpi-icon" aria-hidden="true">
              <svg className="adm-icon-16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <ellipse cx="12" cy="5" rx="9" ry="3" />
                <path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5" />
                <path d="M3 12c0 1.7 4 3 9 3s9-1.3 9-3" />
              </svg>
            </span>
          </div>
          <div className="adm-kpi-value-row">
            <div className="adm-kpi-value" id="adm-stat-storage" style={{ fontSize: 'clamp(17px, 1.8vw, 21px)' }}>
              {s.totalProjects} đơn • {formatBytes(s.storageBytes)}
            </div>
          </div>
          <div className="adm-kpi-sub">
            <button
              type="button"
              className="adm-link-btn"
              id="adm-stat-orphans"
              style={{ color: s.orphanCount > 0 ? 'var(--color-warning-text)' : 'var(--cm-ink-2)' }}
              onClick={() => onNavigate('ops')}
            >
              {s.orphanCount} file thừa ({formatBytes(s.orphanBytes)})
            </button>
          </div>
        </article>
      </div>

      <div className="adm-overview-grid">
        <RevenueChart data={data} />
        <ConversionFunnel data={data} onNavigate={onNavigate} />
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <span className="panel-title">Hàng Đợi Ưu Tiên Điều Hành</span>
            <div className="text-xs text-muted">
              Các yêu cầu thu tiền, xưởng sắp hết hạn và cảnh báo vận hành cần xử lý ngay
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => onNavigate('upgrades')}>
            Xem toàn bộ Sổ thu
          </button>
        </div>
        <div className="panel-body">
          {!pendingUpgrades.length && !expiringList.length && !opsAlerts.length ? (
            <div className="callout callout-info" style={{ marginBottom: 0 }}>
              Mọi chỉ số vận hành ổn định — Không có yêu cầu nâng cấp tồn đọng hay cảnh báo hạ tầng nào.
            </div>
          ) : (
            <div className="adm-priority-list">
              {pendingUpgrades.slice(0, 3).map((req) => {
                const phone = req.contact_phone || req.workspace_phone;
                const zalo = zaloUrl(phone);
                return (
                  <div key={req.id} className="adm-priority-item is-urgent">
                    <div>
                      <div className="actions-row">
                        <span className="badge badge-changes">Chờ duyệt Pro</span>
                        <strong className="text-sm">{req.workspace_name}</strong>
                        <code className="text-xs mono">{req.transfer_code}</code>
                      </div>
                      <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                        Gói {(req.term || '1m').toUpperCase()} • {formatVnd(req.amount)} • SĐT: {phone || '—'}
                      </div>
                    </div>
                    <div className="adm-cell-actions">
                      {zalo && (
                        <a className="btn adm-btn-xs" href={zalo} target="_blank" rel="noopener noreferrer">
                          Nhắn Zalo
                        </a>
                      )}
                      <button
                        type="button"
                        className="btn btn-success adm-btn-xs"
                        onClick={() => approveSubscription(props, req.workspace_id, req.term, req)}
                      >
                        Đối soát &amp; Duyệt
                      </button>
                    </div>
                  </div>
                );
              })}

              {expiringList.slice(0, 2).map((ws) => {
                const zalo = zaloUrl(ws.phone);
                return (
                  <div key={ws.id} className="adm-priority-item is-warn">
                    <div>
                      <div className="actions-row">
                        <span className="badge badge-changes">Sắp hết hạn Pro</span>
                        <strong className="text-sm">{ws.name}</strong>
                        <span className="text-xs mono">Còn {ws.days_remaining} ngày</span>
                      </div>
                      <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                        {ws.owner_email} • SĐT: {ws.phone || '—'} • {ws.active_projects} đơn hiệu lực
                      </div>
                    </div>
                    <div className="adm-cell-actions">
                      {zalo && (
                        <a className="btn adm-btn-xs" href={zalo} target="_blank" rel="noopener noreferrer">
                          Zalo gia hạn
                        </a>
                      )}
                      <button
                        type="button"
                        className="btn adm-btn-xs btn-primary"
                        onClick={() => approveSubscription(props, ws.id, '1m')}
                      >
                        +30 ngày Pro
                      </button>
                    </div>
                  </div>
                );
              })}

              {opsAlerts.slice(0, 2).map((alert) => (
                <div key={alert.id} className={`adm-priority-item ${alert.urgent ? 'is-warn' : ''}`}>
                  <div>
                    <div className="actions-row">
                      <span className={`badge ${alert.urgent ? 'badge-changes' : 'badge-locked'}`}>Hệ thống</span>
                      <strong className="text-sm">{alert.title}</strong>
                    </div>
                    <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                      {alert.detail}
                    </div>
                  </div>
                  <button type="button" className="btn adm-btn-xs" onClick={() => onNavigate('ops')}>
                    Kiểm tra Ops
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
