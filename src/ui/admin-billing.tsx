import { SegmentedTabs } from './interactions.tsx';
import { useEffect, useState } from 'react';
import { formatDateTime, formatVnd, showToast } from './common.ts';
import {
  copyToClipboard,
  daysByTerm,
  formatBytes,
  request,
  zaloUrl,
  type Action,
  type Dashboard,
  type PayosOrder,
  type Term,
  type Transaction,
  type Upgrade,
  type Workspace,
} from './admin-data';

export interface BillingProps {
  data: Dashboard;
  confirm: (action: Action) => void;
  reload: () => Promise<void>;
}

export function approveSubscription(
  { data, confirm, reload }: BillingProps,
  id: string,
  term: Term,
  source?: Upgrade,
) {
  const pending = data.upgradeRequests.find((row) => row.workspace_id === id && row.status === 'pending');
  if (pending && pending.id !== source?.id) {
    showToast('Xưởng có yêu cầu chờ duyệt. Hãy đối soát trong mục yêu cầu nâng cấp.', 'error');
    return;
  }
  const amount = Number(source?.amount ?? data.settings[`price_${term}`]);
  const days = daysByTerm[term];
  const name = source?.workspace_name ?? data.workspaces.find((row) => row.id === id)?.name;
  confirm({
    title: 'Đối soát khoản thu Pro',
    description: `Xưởng ${name} · ${days} ngày · ${formatVnd(amount)}. ${source ? 'Nội dung chuyển khoản: ' + source.transfer_code + '. ' : ''}Kiểm tra số tiền trên sao kê trước khi ghi sổ.`,
    payment: true,
    run: async (bankReference) => {
      await request(`/api/admin/workspaces/${encodeURIComponent(id)}/subscription`, 'POST', {
        action: 'activate_pro',
        days,
        term,
        amount,
        requestId: source?.id ?? null,
        bankReference,
      });
      showToast(`Đã ghi nhận ${formatVnd(amount)} và cộng ${days} ngày Pro cho ${name}.`, 'success');
      await reload();
    },
  });
}

type UpgradeStatusFilter = 'all' | 'pending' | 'approved' | 'rejected';
type PayosFilter = 'all' | 'PENDING' | 'PAID' | 'REFUNDED' | 'CLOSED';
type TxFilter = 'all' | 'pro' | 'refund' | 'set_free';

function payosStatusBadge(status: string) {
  if (status === 'PAID') return { cls: 'badge-approved', label: 'Đã thanh toán' };
  if (status === 'PENDING') return { cls: 'badge-pending', label: 'Chờ thanh toán' };
  if (status === 'REFUNDED') return { cls: 'badge-cancelled', label: 'Đã hoàn tiền' };
  if (status === 'CANCELLED') return { cls: 'badge-locked', label: 'Đã hủy' };
  if (status === 'EXPIRED') return { cls: 'badge-locked', label: 'Hết hạn' };
  return { cls: 'badge-changes', label: status || 'Lỗi' };
}

export function Billing(props: BillingProps) {
  const { data, confirm, reload } = props;
  const [reqFilter, setReqFilter] = useState<UpgradeStatusFilter>('all');
  const [reqQuery, setReqQuery] = useState('');
  const [payosFilter, setPayosFilter] = useState<PayosFilter>('all');
  const [txFilter, setTxFilter] = useState<TxFilter>('all');
  const [txQuery, setTxQuery] = useState('');

  const refundedIds = new Set(
    data.billingTransactions
      .filter((row) => row.term === 'refund')
      .map((row) => row.transfer_code.replace(/^REFUND\s+/, '')),
  );

  const refundTx = (row: Transaction) =>
    confirm({
      title: 'Hoàn tiền giao dịch Pro',
      description: `Xác nhận hoàn 100% ${formatVnd(row.amount)} cho "${row.workspace_name}" và trừ ${row.days} ngày sử dụng Pro?`,
      referenceLabel: 'Mã giao dịch hoàn tiền trên sao kê',
      submitLabel: 'Xác nhận hoàn 100%',
      run: async (bankReference) => {
        await request(`/api/admin/transactions/${encodeURIComponent(row.id)}/refund`, 'POST', {
          bankReference,
        });
        showToast('Đã hoàn tiền và cập nhật hạn gói cho xưởng.', 'success');
        await reload();
      },
    });

  const reject = (row: Upgrade) =>
    confirm({
      title: 'Từ chối yêu cầu nâng cấp',
      description: `Xác nhận từ chối yêu cầu kích hoạt Gói Pro của "${row.workspace_name}"?`,
      run: async () => {
        await request(`/api/admin/upgrade-requests/${encodeURIComponent(row.id)}/reject`, 'POST');
        showToast('Đã từ chối yêu cầu');
        await reload();
      },
    });

  const qReq = reqQuery.trim().toLowerCase();
  const filteredRequests = data.upgradeRequests.filter((row) => {
    if (reqFilter !== 'all' && row.status !== reqFilter) return false;
    if (!qReq) return true;
    return [row.workspace_name, row.transfer_code, row.contact_phone, row.workspace_phone, row.owner_email]
      .some((v) => String(v || '').toLowerCase().includes(qReq));
  });

  const payosOrders: PayosOrder[] = data.payosOrders || [];
  const filteredPayos = payosOrders.filter((row) => {
    if (payosFilter === 'all') return true;
    if (payosFilter === 'CLOSED') return ['CANCELLED', 'EXPIRED', 'FAILED'].includes(row.status);
    return row.status === payosFilter;
  });

  const qTx = txQuery.trim().toLowerCase();
  const filteredTx = data.billingTransactions.filter((row) => {
    if (txFilter === 'pro' && (row.term === 'refund' || row.term === 'set_free')) return false;
    if (txFilter === 'refund' && row.term !== 'refund') return false;
    if (txFilter === 'set_free' && row.term !== 'set_free') return false;
    if (!qTx) return true;
    return [row.workspace_name, row.owner_email, row.bank_reference, row.transfer_code, row.actor]
      .some((v) => String(v || '').toLowerCase().includes(qTx));
  });
  const filteredNet = filteredTx.reduce((sum, row) => sum + Number(row.amount || 0), 0);

  return (
    <section id="adm-tab-upgrades">
      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-header">
          <div>
            <span className="panel-title">Yêu Cầu Nâng Cấp Pro &amp; Gia Hạn VietQR</span>
            <div className="text-xs text-muted">
              Đối soát sao kê ngân hàng và kích hoạt cộng ngày Pro cho xưởng
            </div>
          </div>
          <div className="adm-toolbar-group">
            <input
              type="search"
              className="input adm-search-input"
              aria-label="Tìm yêu cầu nâng cấp"
              placeholder="Tìm xưởng, mã CK, SĐT..."
              value={reqQuery}
              onChange={(e) => setReqQuery(e.target.value)}
            />
          </div>
        </div>
        <div className="panel-body">
          <div className="adm-toolbar">
            <div className="tabs" role="group" aria-label="Lọc trạng thái yêu cầu nâng cấp">
              {(
                [
                  ['all', `Tất cả (${data.upgradeRequests.length})`],
                  ['pending', `Chờ xử lý (${data.stats.pendingUpgrades})`],
                  ['approved', 'Đã kích hoạt'],
                  ['rejected', 'Đã từ chối'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`tab-btn ${reqFilter === key ? 'active' : ''}`}
                  aria-pressed={reqFilter === key}
                  onClick={() => setReqFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div id="adm-upgrade-list">
            {!filteredRequests.length ? (
              <div className="empty-state">
                {data.upgradeRequests.length
                  ? 'Không có yêu cầu nâng cấp nào khớp bộ lọc.'
                  : 'Chưa có yêu cầu nâng cấp Pro nào.'}
              </div>
            ) : (
              <div tabIndex={0} role="region" aria-label="Danh sách yêu cầu nâng cấp Pro" className="adm-table-region">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Xưởng &amp; Liên hệ</th>
                      <th>Gói &amp; Số tiền</th>
                      <th>Mã chuyển khoản</th>
                      <th>Thời gian &amp; Ghi chú</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRequests.map((row) => {
                      const phone = row.contact_phone || row.workspace_phone;
                      const zalo = zaloUrl(phone);
                      const transferCode = row.transfer_code || `CHOTMAU ${(row.workspace_slug || '').toUpperCase()}`;
                      return (
                        <tr key={row.id} className={row.status === 'pending' ? 'is-pending' : ''}>
                          <td className="adm-col-primary" data-label="Xưởng">
                            <div className="adm-cell-main">{row.workspace_name}</div>
                            <div className="adm-cell-sub">
                              {phone ? <strong>{phone}</strong> : 'Chưa có SĐT'} • {row.owner_email}
                            </div>
                          </td>
                          <td data-label="Gói">
                            <span className="badge badge-locked mono">
                              {(row.term || '1m').toUpperCase()}
                              {row.amount > 0 && ` • ${formatVnd(row.amount)}`}
                            </span>
                          </td>
                          <td data-label="Mã CK">
                            <div className="adm-cell-actions">
                              <code className="text-xs mono">{transferCode}</code>
                              <button
                                type="button"
                                className="btn adm-btn-xs"
                                onClick={() => copyToClipboard(transferCode, 'mã chuyển khoản')}
                              >
                                Chép
                              </button>
                            </div>
                          </td>
                          <td data-label="Chi tiết">
                            <div className="text-xs">{formatDateTime(row.updated_at || row.created_at)}</div>
                            {row.note && <div className="adm-cell-sub">"{row.note}"</div>}
                          </td>
                          <td data-label="Trạng thái">
                            <span
                              className={`badge ${row.status === 'approved' ? 'badge-approved' : row.status === 'rejected' ? 'badge-cancelled' : 'badge-changes'}`}
                            >
                              {row.status === 'approved'
                                ? 'Đã kích hoạt'
                                : row.status === 'rejected'
                                  ? 'Đã từ chối'
                                  : 'Chờ xử lý'}
                            </span>
                          </td>
                          <td className="adm-col-actions" data-label="Thao tác">
                            <div className="adm-cell-actions">
                              {row.status === 'pending' && (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-success adm-btn-xs"
                                    data-sub-ws={row.workspace_id}
                                    data-request-id={row.id}
                                    data-sub-term={row.term}
                                    onClick={() => approveSubscription(props, row.workspace_id, row.term, row)}
                                  >
                                    Đối soát và duyệt Pro
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger adm-btn-xs"
                                    data-reject-req={row.id}
                                    onClick={() => reject(row)}
                                  >
                                    Từ chối
                                  </button>
                                </>
                              )}
                              {zalo && (
                                <a
                                  className="btn adm-btn-xs"
                                  href={zalo}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  Nhắn Zalo
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-header">
          <div className="actions-row">
            <span className="panel-title">Đơn Thanh Toán Tự Động payOS</span>
            <span className={`badge ${data.systemHealth.payosLiveEnabled ? 'badge-approved' : 'badge-locked'}`}>
              {data.systemHealth.payosLiveEnabled ? 'payOS Live Đang Bật' : 'Tạm dừng (PAYOS_LIVE_ENABLED=0)'}
            </span>
          </div>
          <div className="tabs" role="group" aria-label="Lọc trạng thái đơn payOS">
            {(
              [
                ['all', `Tất cả (${payosOrders.length})`],
                ['PENDING', 'Chờ TT'],
                ['PAID', 'Đã TT'],
                ['REFUNDED', 'Hoàn tiền'],
                ['CLOSED', 'Hủy/Hết hạn'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`tab-btn ${payosFilter === key ? 'active' : ''}`}
                aria-pressed={payosFilter === key}
                onClick={() => setPayosFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="panel-body" id="adm-payos-list">
          {!filteredPayos.length ? (
            <div className="empty-state">
              {payosOrders.length
                ? 'Không có đơn payOS nào khớp bộ lọc.'
                : 'Chưa có đơn payOS tự động. Khi bật PAYOS_LIVE_ENABLED=1, các link checkout từ Studio sẽ hiển thị tại đây.'}
            </div>
          ) : (
            <div tabIndex={0} role="region" aria-label="Danh sách đơn payOS" className="adm-table-region">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Mã đơn payOS</th>
                    <th>Xưởng</th>
                    <th>Kỳ hạn</th>
                    <th>Số tiền</th>
                    <th>Trạng thái</th>
                    <th>Tạo / Thanh toán</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPayos.map((order) => {
                    const meta = payosStatusBadge(order.status);
                    return (
                      <tr key={order.order_code} className={order.status === 'PENDING' ? 'is-pending' : ''}>
                        <td className="adm-col-primary" data-label="Mã đơn">
                          <code className="text-xs mono">#{order.order_code}</code>
                        </td>
                        <td data-label="Xưởng">
                          <div className="adm-cell-main">{order.workspace_name}</div>
                          <div className="adm-cell-sub">{order.owner_email}</div>
                        </td>
                        <td data-label="Kỳ hạn">
                          <span className="badge badge-locked mono">
                            {String(order.term).toUpperCase()} • {order.days}d
                          </span>
                        </td>
                        <td data-label="Số tiền">
                          <strong className="mono">{formatVnd(order.amount)}</strong>
                        </td>
                        <td data-label="Trạng thái">
                          <span className={`badge ${meta.cls}`}>{meta.label}</span>
                        </td>
                        <td data-label="Thời gian">
                          <div className="text-xs">{formatDateTime(order.created_at)}</div>
                          {order.paid_at && (
                            <div className="adm-cell-sub">TT: {formatDateTime(order.paid_at)}</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <span className="panel-title">Sổ Giao Dịch Thu Tiền &amp; Hoàn Tiền Gói Pro</span>
            <div className="text-xs text-muted">
              Tổng ròng đang hiển thị: <strong className="mono">{formatVnd(filteredNet)}</strong> ({filteredTx.length} bút toán)
            </div>
          </div>
          <a className="btn btn-sm" href="/api/admin/export/transactions.csv" target="_blank" rel="noopener">
            Xuất CSV Giao dịch
          </a>
        </div>
        <div className="panel-body">
          <div className="adm-toolbar">
            <div className="tabs" role="group" aria-label="Lọc loại giao dịch">
              {(
                [
                  ['all', `Tất cả (${data.billingTransactions.length})`],
                  ['pro', 'Thu phí Pro'],
                  ['refund', 'Hoàn tiền'],
                  ['set_free', 'Hạ Free'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`tab-btn ${txFilter === key ? 'active' : ''}`}
                  aria-pressed={txFilter === key}
                  onClick={() => setTxFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="search"
              className="input adm-search-input"
              aria-label="Tìm giao dịch theo xưởng, mã ngân hàng, người duyệt"
              placeholder="Tìm xưởng, mã NH, người duyệt..."
              value={txQuery}
              onChange={(e) => setTxQuery(e.target.value)}
            />
          </div>

          <div id="adm-tx-list">
            {!filteredTx.length ? (
              <div className="empty-state">
                {data.billingTransactions.length
                  ? 'Không có giao dịch nào khớp bộ lọc.'
                  : 'Chưa ghi nhận giao dịch gia hạn / kích hoạt Pro nào.'}
              </div>
            ) : (
              <div tabIndex={0} role="region" aria-label="Sổ giao dịch thu tiền Pro" className="adm-table-region">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Xưởng</th>
                      <th>Loại / Kỳ hạn</th>
                      <th>Mã đối soát NH &amp; CK</th>
                      <th>Duyệt &amp; Thời gian</th>
                      <th>Số tiền</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTx.map((row) => {
                      const free = row.term === 'set_free';
                      const refund = row.term === 'refund';
                      const canRefund = row.amount > 0 && !free && !refund && !refundedIds.has(row.id);
                      return (
                        <tr key={row.id}>
                          <td className="adm-col-primary" data-label="Xưởng">
                            <div className="adm-cell-main">{row.workspace_name}</div>
                            <div className="adm-cell-sub">{row.owner_email}</div>
                          </td>
                          <td data-label="Kỳ hạn">
                            <span className={`badge mono ${free || refund ? 'badge-cancelled' : 'badge-approved'}`}>
                              {free
                                ? 'Hạ về Free'
                                : refund
                                  ? `Hoàn tiền • ${row.days}d`
                                  : `${(row.term || '1m').toUpperCase()} • +${row.days}d`}
                            </span>
                          </td>
                          <td data-label="Mã đối soát">
                            <div className="adm-cell-actions">
                              {row.bank_reference ? (
                                <strong className="mono text-xs">{row.bank_reference}</strong>
                              ) : (
                                <span className="text-xs text-muted">—</span>
                              )}
                              {row.transfer_code && <code className="text-xs mono">{row.transfer_code}</code>}
                            </div>
                            {row.note && <div className="adm-cell-sub">"{row.note}"</div>}
                          </td>
                          <td data-label="Thời gian">
                            <div className="text-xs">
                              <strong>{row.actor || 'Admin'}</strong>
                            </div>
                            <div className="adm-cell-sub">{formatDateTime(row.created_at)}</div>
                          </td>
                          <td data-label="Số tiền">
                            <strong className={`mono ${free ? 'text-muted' : refund ? 'text-danger' : 'text-success'}`}>
                              {free ? '0đ' : refund ? formatVnd(row.amount) : `+${formatVnd(row.amount)}`}
                            </strong>
                          </td>
                          <td className="adm-col-actions" data-label="Thao tác">
                            {canRefund ? (
                              <button
                                type="button"
                                className="btn btn-danger adm-btn-xs"
                                data-refund-tx={row.id}
                                onClick={() => refundTx(row)}
                              >
                                Hoàn tiền
                              </button>
                            ) : (
                              <span className="text-xs text-muted">
                                {refundedIds.has(row.id) ? 'Đã hoàn' : '—'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

const filters = {
  all: 'Tất cả',
  free: 'Free',
  pro: 'Pro',
  expiring: 'Sắp hết hạn',
  suspended: 'Đang khóa',
  expired: 'Hết hạn',
};
export type WorkspaceFilter = keyof typeof filters;

type SortKey = 'newest' | 'expiring' | 'storage' | 'projects';

function matches(w: Workspace, filter: WorkspaceFilter, query: string) {
  const include: Record<WorkspaceFilter, boolean> = {
    all: true,
    free: w.plan === 'free' && !w.plan_expired && !w.is_demo && !w.is_suspended,
    pro: w.plan === 'pro' && !w.is_suspended,
    expiring: w.expiring_soon,
    suspended: w.is_suspended,
    expired: w.plan_expired,
  };
  return (
    include[filter] &&
    [w.name, w.owner_email, w.slug, w.phone].some((field) => (field || '').toLowerCase().includes(query))
  );
}

const terms: Term[] = ['1m', '6m', '1y'];
const FREE_STORAGE_QUOTA = 100 * 1024 * 1024;

export function Workspaces(props: BillingProps & { requestedFilter?: { value: WorkspaceFilter; nonce: number } }) {
  const [filter, setFilter] = useState<WorkspaceFilter>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('newest');

  useEffect(() => {
    if (props.requestedFilter) {
      setFilter(props.requestedFilter.value);
    }
  }, [props.requestedFilter]);

  const countByFilter = (Object.keys(filters) as WorkspaceFilter[]).reduce<Record<WorkspaceFilter, number>>(
    (acc, key) => {
      acc[key] = props.data.workspaces.filter((w) => matches(w, key, '')).length;
      return acc;
    },
    { all: 0, free: 0, pro: 0, expiring: 0, suspended: 0, expired: 0 },
  );

  const list = [...props.data.workspaces]
    .filter((w) => matches(w, filter, search.trim().toLowerCase()))
    .sort((a, b) => {
      if (sortBy === 'storage') return b.storage_bytes - a.storage_bytes;
      if (sortBy === 'projects') return b.total_projects - a.total_projects;
      if (sortBy === 'expiring') {
        const ad = a.days_remaining ?? 99999;
        const bd = b.days_remaining ?? 99999;
        return ad - bd;
      }
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });

  const changePlan = (w: Workspace, downgrade: boolean) => {
    const suspended = !w.is_suspended;
    props.confirm({
      title: downgrade
        ? 'Hạ xưởng về gói Free'
        : suspended
          ? 'Tạm khóa tài khoản xưởng'
          : 'Mở khóa tài khoản xưởng',
      description: downgrade
        ? `Xác nhận chuyển "${w.name}" từ Gói Pro về gói Free (giới hạn 5 đơn mới)?`
        : suspended
          ? `Xưởng "${w.name}" sẽ bị ngắt toàn bộ phiên đăng nhập và chặn mở link duyệt mẫu đến khi mở khóa lại.`
          : `Cho phép "${w.name}" hoạt động trở lại bình thường?`,
      run: async () => {
        await request(
          `/api/admin/workspaces/${encodeURIComponent(w.id)}/${downgrade ? 'subscription' : 'suspend'}`,
          'POST',
          downgrade ? { action: 'set_free' } : { suspended },
        );
        showToast(
          downgrade ? 'Đã chuyển xưởng về gói Free' : suspended ? 'Đã tạm khóa xưởng' : 'Đã mở khóa xưởng',
        );
        await props.reload();
      },
    });
  };

  return (
    <section className="panel" id="adm-tab-workspaces">
      <div className="panel-header" style={{ flexWrap: 'wrap' }}>
        <div>
          <span className="panel-title">Danh Sách Toàn Bộ Xưởng ({list.length})</span>
          <div className="text-xs text-muted">
            Quản lý gói Free/Pro, hạn sử dụng, dung lượng lưu trữ và liên hệ Zalo từng xưởng
          </div>
        </div>
        <div className="adm-toolbar-group">
          <select
            className="select"
            aria-label="Sắp xếp danh sách xưởng"
            style={{ width: 'auto', minHeight: 36 }}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
          >
            <option value="newest">Mới tạo gần đây</option>
            <option value="expiring">Hạn Pro gần nhất</option>
            <option value="storage">Dung lượng cao nhất</option>
            <option value="projects">Nhiều đơn nhất</option>
          </select>
          <a className="btn btn-sm" href="/api/admin/export/workspaces.csv" target="_blank" rel="noopener">
            Xuất CSV
          </a>
        </div>
      </div>

      <div className="panel-body">
        <div className="adm-toolbar">
          <SegmentedTabs id="adm-ws-filter-tabs" aria-label="Lọc trạng thái xưởng">
            {(Object.keys(filters) as WorkspaceFilter[]).map((key) => (
              <button
                key={key}
                type="button"
                className={`tab-btn ${key === filter ? 'active' : ''}`}
                aria-pressed={key === filter}
                data-adm-filter={key}
                onClick={() => setFilter(key)}
              >
                {filters[key]} ({countByFilter[key]})
              </button>
            ))}
          </SegmentedTabs>
          <div className="adm-toolbar-group">
            <input
              className="input adm-search-input"
              id="adm-ws-search"
              type="search"
              aria-label="Tìm tên xưởng, email, slug, SĐT"
              placeholder="Tìm xưởng, email, SĐT..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-sm"
              id="btn-clear-ws-search"
              onClick={() => {
                setFilter('all');
                setSearch('');
              }}
            >
              Xóa lọc
            </button>
          </div>
        </div>

        <div id="adm-ws-list">
          {!list.length ? (
            <div className="empty-state">Không có xưởng nào khớp bộ lọc.</div>
          ) : (
            <div tabIndex={0} role="region" aria-label="Bảng danh sách xưởng" className="adm-table-region">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Xưởng &amp; Liên hệ</th>
                    <th>Gói &amp; Thời hạn</th>
                    <th>Đơn &amp; Nhân sự</th>
                    <th>Lưu trữ &amp; VietQR</th>
                    <th>Điều chỉnh gói &amp; Khóa</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((w) => {
                    const cls = w.is_demo
                      ? 'approved'
                      : w.is_suspended
                        ? 'cancelled'
                        : w.plan === 'pro'
                          ? 'approved'
                          : w.plan_expired
                            ? 'changes'
                            : 'pending';
                    const label = w.is_demo
                      ? 'Demo (Mở)'
                      : w.is_suspended
                        ? 'Đang tạm khóa'
                        : w.plan === 'pro'
                          ? 'Pro' + (w.days_remaining ? ` • Còn ${w.days_remaining}d` : '')
                          : w.plan_expired
                            ? 'Pro hết hạn'
                            : 'Free (≤5 đơn)';
                    const zalo = zaloUrl(w.phone);
                    const storagePct = Math.min(100, Math.round((w.storage_bytes / FREE_STORAGE_QUOTA) * 100));
                    return (
                      <tr key={w.id} className={w.expiring_soon ? 'is-pending' : ''}>
                        <td className="adm-col-primary" data-label="Xưởng">
                          <div className="adm-cell-main">
                            {w.name} <span className="text-xs text-muted">({w.slug})</span>
                          </div>
                          <div className="adm-cell-sub">{w.owner_email}</div>
                          <div className="adm-cell-actions" style={{ marginTop: 4 }}>
                            <span className="text-xs mono">{w.phone || 'Chưa có SĐT'}</span>
                            {w.phone && (
                              <button
                                type="button"
                                className="btn adm-btn-xs"
                                onClick={() => copyToClipboard(w.phone, 'SĐT xưởng')}
                              >
                                Chép
                              </button>
                            )}
                            {zalo && (
                              <a
                                className="btn adm-btn-xs"
                                href={zalo}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                Zalo
                              </a>
                            )}
                          </div>
                        </td>
                        <td data-label="Gói">
                          <span className={`badge badge-${cls}`}>{label}</span>
                          {w.plan_expires_at && (
                            <div className="adm-cell-sub">
                              Hạn: <strong>{formatDateTime(w.plan_expires_at)}</strong>
                            </div>
                          )}
                        </td>
                        <td data-label="Đơn / Nhân sự">
                          <div className="mono text-xs">
                            <strong>{w.active_projects}</strong> hiệu lực / {w.total_projects} tổng
                          </div>
                          <div className="adm-cell-sub">{w.active_members} nhân sự hoạt động</div>
                        </td>
                        <td data-label="Lưu trữ">
                          <div className="mono text-xs">
                            <strong>{formatBytes(w.storage_bytes)}</strong>
                            {w.plan !== 'pro' && !w.is_demo && ` / 100 MB`}
                          </div>
                          <div className="adm-meter" style={{ marginTop: 4, maxWidth: 130 }} aria-hidden="true">
                            <div
                              className={`adm-meter-fill ${storagePct >= 90 ? 'is-danger' : storagePct >= 70 ? 'is-warn' : ''}`}
                              style={{ width: `${Math.max(4, storagePct)}%` }}
                            />
                          </div>
                          <div className="adm-cell-sub">
                            VietQR: <strong>{w.bank_configured ? 'Đã cài' : 'Chưa cài'}</strong>
                          </div>
                        </td>
                        <td className="adm-col-actions" data-label="Thao tác">
                          {w.is_demo ? (
                            <span className="text-xs text-muted">Xưởng Demo dùng chung</span>
                          ) : (
                            <div className="adm-cell-actions">
                              {terms.map((term) => (
                                <button
                                  key={term}
                                  type="button"
                                  className={`btn adm-btn-xs ${term === '1m' ? 'btn-success' : ''}`}
                                  data-sub-ws={w.id}
                                  data-sub-term={term}
                                  onClick={() => approveSubscription(props, w.id, term)}
                                >
                                  {{ '1m': '+30 ngày Pro', '6m': '+6 tháng', '1y': '+1 năm' }[term]}
                                </button>
                              ))}
                              {w.raw_plan === 'pro' && (
                                <button
                                  type="button"
                                  className="btn btn-danger adm-btn-xs"
                                  data-set-free={w.id}
                                  onClick={() => changePlan(w, true)}
                                >
                                  Hạ về Free
                                </button>
                              )}
                              <button
                                type="button"
                                className={`btn adm-btn-xs ${w.is_suspended ? 'btn-primary' : 'btn-danger'}`}
                                data-suspend-ws={w.id}
                                onClick={() => changePlan(w, false)}
                              >
                                {w.is_suspended ? 'Mở khóa xưởng' : 'Tạm khóa'}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
