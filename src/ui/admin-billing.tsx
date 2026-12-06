import { SegmentedTabs } from './interactions.tsx';
import { useState } from 'react';
import { formatDateTime, formatVnd, showToast } from './common.ts';
import {
  daysByTerm,
  formatBytes,
  request,
  type Action,
  type Dashboard,
  type Term,
  type Transaction,
  type Upgrade,
  type Workspace,
} from './admin-data';

interface Props {
  data: Dashboard;
  confirm: (action: Action) => void;
  reload: () => Promise<void>;
}

function approve({ data, confirm, reload }: Props, id: string, term: Term, source?: Upgrade) {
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

export function Billing(props: Props) {
  const { data, confirm, reload } = props;
  const refundedIds = new Set(
    data.billingTransactions
      .filter((row) => row.term === 'refund')
      .map((row) => row.transfer_code.replace(/^REFUND\s+/, ''))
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
  return (
    <section id="adm-tab-upgrades">
      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-header">
          <span className="panel-title">Yêu Cầu Nâng Cấp Pro &amp; Gia Hạn</span>
        </div>
        <div className="panel-body" id="adm-upgrade-list">
          {!data.upgradeRequests.length && (
            <div className="empty-state">Chưa có yêu cầu nâng cấp Pro nào.</div>
          )}
          {data.upgradeRequests.map((row) => (
            <div key={row.id} className={`adm-req-card ${row.status === 'pending' ? 'is-pending' : ''}`}>
              <div className="adm-card-grid">
                <div>
                  <div className="actions-row">
                    <strong className="text-base">{row.workspace_name}</strong>
                    {row.term && (
                      <span className="badge badge-locked mono">
                        {row.term.toUpperCase()}
                        {row.amount > 0 && ` • ${formatVnd(row.amount)}`}
                      </span>
                    )}
                    <code className="text-xs mono">
                      {row.transfer_code || `CHOTMAU ${(row.workspace_slug || '').toUpperCase()}`}
                    </code>
                  </div>
                  <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                    Zalo: <strong>{row.contact_phone || row.workspace_phone || '—'}</strong> • Email:{' '}
                    {row.owner_email} • Lúc: {formatDateTime(row.updated_at || row.created_at)}
                  </div>
                  {row.note && (
                    <div className="text-sm" style={{ marginTop: 5 }}>
                      Ghi chú: "{row.note}"
                    </div>
                  )}
                </div>
                <span
                  className={`badge ${row.status === 'approved' ? 'badge-approved' : row.status === 'rejected' ? 'badge-cancelled' : 'badge-changes'}`}
                >
                  {row.status === 'approved'
                    ? 'Đã kích hoạt'
                    : row.status === 'rejected'
                      ? 'Đã từ chối'
                      : 'Chờ xử lý'}
                </span>
              </div>
              {row.status === 'pending' && (
                <div className="actions-row" style={{ marginTop: 8 }}>
                  <button
                    className="btn btn-success btn-sm"
                    data-sub-ws={row.workspace_id}
                    data-request-id={row.id}
                    data-sub-term={row.term}
                    onClick={() => approve(props, row.workspace_id, row.term, row)}
                  >
                    Đối soát và duyệt Pro
                  </button>
                  <button
                    className="btn btn-danger btn-sm"
                    data-reject-req={row.id}
                    onClick={() => reject(row)}
                  >
                    Từ chối
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="panel">
        <div className="panel-header">
          <span className="panel-title">Sổ Giao Dịch Thu Tiền Gói Pro</span>
          <a className="btn btn-sm" href="/api/admin/export/transactions.csv" target="_blank" rel="noopener">
            Xuất CSV Giao dịch
          </a>
        </div>
        <div className="panel-body" id="adm-tx-list">
          {!data.billingTransactions.length && (
            <div className="empty-state">Chưa ghi nhận giao dịch gia hạn / kích hoạt Pro nào.</div>
          )}
          {data.billingTransactions.map((row) => {
            const free = row.term === 'set_free';
            const refund = row.term === 'refund';
            const canRefund = row.amount > 0 && !free && !refund && !refundedIds.has(row.id);
            return (
              <div key={row.id} className="adm-ws-card">
                <div className="adm-card-grid">
                  <div>
                    <div className="actions-row">
                      <strong className="text-sm">{row.workspace_name}</strong>
                      <span className={`badge mono ${free || refund ? 'badge-cancelled' : 'badge-approved'}`}>
                        {free ? 'Hạ về Free' : refund ? `Hoàn tiền • ${row.days}d` : `${(row.term || '1m').toUpperCase()} • +${row.days}d`}
                      </span>
                      {row.bank_reference && (
                        <span className="text-xs">
                          Mã ngân hàng <strong className="mono">{row.bank_reference}</strong>
                        </span>
                      )}
                      {row.transfer_code && <code className="text-xs mono">{row.transfer_code}</code>}
                    </div>
                    <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                      {row.owner_email} • Duyệt bởi: <strong>{row.actor || 'Admin'}</strong> •{' '}
                      {formatDateTime(row.created_at)}
                      {row.note && ` • "${row.note}"`}
                    </div>
                  </div>
                  <div className="actions-row">
                    <strong className={`mono ${free ? 'text-muted' : refund ? 'text-danger' : 'text-success'}`}>
                      {free ? '0đ' : refund ? formatVnd(row.amount) : '+' + formatVnd(row.amount)}
                    </strong>
                    {canRefund && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        data-refund-tx={row.id}
                        onClick={() => refundTx(row)}
                      >
                        Hoàn tiền
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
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
type Filter = keyof typeof filters;
function matches(w: Workspace, filter: Filter, query: string) {
  const include = {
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
export function Workspaces(props: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const list = props.data.workspaces.filter((w) => matches(w, filter, search.trim().toLowerCase()));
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
        <span className="panel-title">Danh Sách Toàn Bộ Xưởng</span>
        <div className="actions-row">
          <SegmentedTabs id="adm-ws-filter-tabs" aria-label="Lọc trạng thái xưởng">
            {(Object.keys(filters) as Filter[]).map((key) => (
              <button
                key={key}
                className={`tab-btn ${key === filter ? 'active' : ''}`}
                aria-pressed={key === filter}
                data-adm-filter={key}
                onClick={() => setFilter(key)}
              >
                {filters[key]}
              </button>
            ))}
          </SegmentedTabs>
          <input
            className="input"
            id="adm-ws-search"
            type="search"
            aria-label="Tìm tên xưởng, email, slug, SĐT"
            placeholder="Tìm xưởng, email, SĐT..."
            style={{ width: 200 }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button
            className="btn btn-sm"
            id="btn-clear-ws-search"
            onClick={() => {
              setFilter('all');
              setSearch('');
            }}
          >
            Xóa lọc
          </button>
          <a className="btn btn-sm" href="/api/admin/export/workspaces.csv" target="_blank" rel="noopener">
            Xuất CSV
          </a>
        </div>
      </div>
      <div className="panel-body" id="adm-ws-list">
        {!list.length && <div className="empty-state">Không có xưởng nào khớp bộ lọc.</div>}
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
          return (
            <div key={w.id} className="adm-ws-card">
              <div className="adm-card-grid">
                <div>
                  <div className="actions-row">
                    <strong className="text-base">{w.name}</strong>
                    <span className="text-xs text-muted">({w.slug})</span>
                  </div>
                  <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                    Email: <strong>{w.owner_email}</strong> • SĐT: {w.phone || '—'} • Đơn:{' '}
                    <strong>{w.active_projects}</strong> ({w.total_projects} tổng) • Nhân sự:{' '}
                    {w.active_members} • Dung lượng: <strong>{formatBytes(w.storage_bytes)}</strong> • VietQR:{' '}
                    {w.bank_configured ? 'Đã cài' : 'Chưa'}
                    {w.plan_expires_at && (
                      <>
                        {' '}
                        • Hạn Pro: <strong>{formatDateTime(w.plan_expires_at)}</strong>
                      </>
                    )}
                  </div>
                </div>
                <span className={`badge badge-${cls}`}>{label}</span>
              </div>
              {!w.is_demo && (
                <div className="actions-row" style={{ marginTop: 8 }}>
                  {terms.map((term) => (
                    <button
                      key={term}
                      className={`btn btn-sm ${term === '1m' ? 'btn-success' : ''}`}
                      data-sub-ws={w.id}
                      data-sub-term={term}
                      onClick={() => approve(props, w.id, term)}
                    >
                      {{ '1m': '+30 ngày Pro', '6m': '+6 tháng', '1y': '+1 năm' }[term]}
                    </button>
                  ))}
                  {w.raw_plan === 'pro' && (
                    <button
                      className="btn btn-danger btn-sm"
                      data-set-free={w.id}
                      onClick={() => changePlan(w, true)}
                    >
                      Hạ về Free
                    </button>
                  )}
                  <button
                    className={`btn btn-sm ${w.is_suspended ? 'btn-primary' : 'btn-danger'}`}
                    data-suspend-ws={w.id}
                    onClick={() => changePlan(w, false)}
                  >
                    {w.is_suspended ? 'Mở khóa xưởng' : 'Tạm khóa'}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
