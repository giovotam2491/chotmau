import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { formatVnd, showToast } from '/js/common.js?v=15';
import { formatBytes, message, request, type Action, type Dashboard, type Sessions } from './admin-data';
import { Billing, Workspaces } from './admin-billing';
import { AdminSettings } from './admin-settings';

type Auth = 'loading' | 'setup' | 'login' | 'enroll' | 'recovery' | 'dashboard';
function Stripe() {
  return (
    <div className="cmyk-bar" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}

function Header({
  authenticated,
  refresh,
  logout,
}: {
  authenticated: boolean;
  refresh: () => void;
  logout: () => void;
}) {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  function toggle() {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('chotmau_theme', next);
    } catch {}
    setDark(!dark);
  }
  return (
    <>
      <a className="skip-link" href="#admin-main">
        Bỏ qua điều hướng
      </a>
      <header className="topbar">
        <Stripe />
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-badge" aria-hidden="true">
              CM
            </div>
            <div>
              <div className="brand-title">ChốtMẫu • Cổng Điều Hành CEO &amp; Ops</div>
              <div className="brand-sub">
                Quản lý xưởng, sổ thu tiền Pro, phân quyền, sao lưu &amp; giám sát hệ thống
              </div>
            </div>
          </div>
          <div className="actions-row">
            <a className="btn btn-sm" href="/">
              Trang chủ ChốtMẫu
            </a>
            {authenticated && (
              <>
                <button className="btn btn-sm" id="btn-admin-refresh" onClick={refresh}>
                  Làm mới
                </button>
                <button className="btn btn-danger btn-sm" id="btn-admin-logout" onClick={logout}>
                  Đăng xuất Admin
                </button>
              </>
            )}
            {/* Lucian UX/UI Prompt #219 · MIT License (c) 2026 Seokwoooo */}
            <button
              className="ux u219-tg"
              data-theme-toggle=""
              aria-label={dark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
              aria-pressed={dark}
              onClick={toggle}
            >
              <svg className="u219-sun" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="3" fill="currentColor" />
                <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                  <path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
                </g>
              </svg>
              <svg className="u219-moon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M13.5 9.8A5.6 5.6 0 0 1 6.2 2.5a5.6 5.6 0 1 0 7.3 7.3z" fill="currentColor" />
              </svg>
            </button>
          </div>
        </div>
      </header>
    </>
  );
}

function Login({
  stage,
  setStage,
  check,
}: {
  stage: Auth;
  setStage: (stage: Auth) => void;
  check: () => Promise<void>;
}) {
  const [enrollment, setEnrollment] = useState<{ token: string; secret: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const username = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (stage === 'enroll') username.current?.focus();
  }, [stage]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    setBusy(true);
    try {
      if (stage === 'setup') {
        const result = await request<{ token: string; secret: string }>('/api/admin/setup', 'POST', fields);
        form.reset();
        setEnrollment(result);
        setStage('enroll');
      } else {
        const result = await request<{ recovery?: string[] }>(
          enrollment ? '/api/admin/enroll' : '/api/admin/login',
          'POST',
          { ...fields, token: enrollment?.token || '' },
        );
        form.reset();
        setEnrollment(null);
        if (result.recovery) {
          setCodes(result.recovery);
          setStage('recovery');
        } else await check();
      }
    } catch (e) {
      showToast(message(e), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div id="admin-login-box" className="panel panel-narrow panel-ticket">
      <Stripe />
      <div className="panel-header">
        <span className="panel-title">Đăng Nhập Quản Trị Công Ty</span>
      </div>
      {stage === 'setup' && (
        <form key="setup" id="admin-setup" className="panel-body" onSubmit={submit}>
          <p>Thiết lập tài khoản chủ sở hữu bằng khóa trong ADMIN_KEY hoặc data/.admin_key trên máy chủ.</p>
          <label className="field">
            Khóa thiết lập
            <input className="input" name="key" type="password" autoComplete="off" required />
          </label>
          <button className="btn btn-primary" disabled={busy}>
            Bắt đầu thiết lập
          </button>
        </form>
      )}
      {(stage === 'login' || stage === 'enroll') && (
        <form key="login" className="panel-body" id="form-admin-login" onSubmit={submit}>
          {enrollment && (
            <p id="admin-enroll-help">
              Trong ứng dụng xác thực, thêm tài khoản ChốtMẫu, chọn khóa theo thời gian và nhập khóa này:{' '}
              <code id="admin-seed">{enrollment.secret}</code>
            </p>
          )}
          <label className="field">
            Tên đăng nhập
            <input
              ref={username}
              className="input"
              name="username"
              autoComplete="username"
              maxLength={100}
              required
            />
          </label>
          <label className="field">
            Mật khẩu
            <input
              className="input"
              name="password"
              type="password"
              autoComplete={enrollment ? 'new-password' : 'current-password'}
              minLength={enrollment ? 12 : undefined}
              maxLength={256}
              required
            />
          </label>
          <label className="field">
            Mã xác thực
            <input className="input mono" name="code" autoComplete="one-time-code" required />
          </label>
          <p className="text-xs text-muted">
            Dùng mã 6 số từ ứng dụng xác thực. Nếu mất thiết bị, bạn có thể nhập một mã dự phòng.
          </p>
          <button className="btn btn-primary" id="btn-admin-login" disabled={busy}>
            {enrollment ? 'Tạo tài khoản quản trị' : 'Đăng nhập'}
          </button>
        </form>
      )}
      {stage === 'recovery' && (
        <section className="panel-body" id="admin-recovery">
          <strong>Lưu mã dự phòng</strong>
          <p>Mỗi mã dùng được một lần cùng với mật khẩu. Lưu các mã ở nơi riêng tư trước khi tiếp tục.</p>
          <pre id="admin-recovery-codes">{codes.join('\n')}</pre>
          <button
            className="btn btn-primary"
            id="admin-recovery-done"
            onClick={async () => {
              setCodes([]);
              await check();
            }}
          >
            Đã lưu mã · Vào Admin
          </button>
        </section>
      )}
    </div>
  );
}
function Confirm({ action, close }: { action: Action; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const ref = String(new FormData(e.currentTarget).get('reference') || '').trim();
    if (action.payment && !ref) {
      setError('Nhập mã giao dịch trên sao kê.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await action.run(ref);
      close();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      id="modal-adm-confirm"
      className="modal-backdrop open"
      style={{
        width: '100%',
        maxWidth: 'none',
        height: '100%',
        maxHeight: 'none',
        border: 0,
        color: 'inherit',
        margin: 0,
      }}
      aria-labelledby="adm-confirm-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.currentTarget === e.target && !busy) close();
      }}
    >
      <form className="modal modal-sm" onSubmit={submit}>
        <div className="modal-header">
          <strong id="adm-confirm-title">{action.title}</strong>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={close}
            aria-label="Đóng hộp thoại"
          >
            Đóng
          </button>
        </div>
        <div className="modal-body">
          <p id="adm-confirm-desc" className="text-sm">
            {action.description}
          </p>
          {action.payment && (
            <label id="adm-reference-field">
              Mã giao dịch trên sao kê ngân hàng
              <input
                name="reference"
                id="adm-bank-reference"
                maxLength={100}
                autoComplete="off"
                placeholder="Nhập mã giao dịch đã nhận tiền"
                autoFocus
                required
              />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="actions-end">
            <button type="button" className="btn" onClick={close} disabled={busy}>
              Hủy
            </button>
            <button
              id="btn-adm-confirm-ok"
              className={`btn ${action.payment ? 'btn-success' : 'btn-danger'}`}
              disabled={busy}
            >
              {busy ? 'Đang thực hiện...' : action.payment ? 'Đã nhận tiền · Kích hoạt Pro' : 'Xác nhận'}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
function Overview({ stats: s }: { stats: Dashboard['stats'] }) {
  return (
    <section className="stats-grid" aria-label="Tổng quan tài chính và hệ thống">
      {[
        ['Tổng Xưởng Thật', 'ws', s.totalWorkspaces, 'pending', s.pendingUpgrades + ' chờ duyệt Pro', '', ''],
        [
          'Xưởng Đang Pro',
          'pro',
          s.proWorkspaces,
          'expiring',
          s.expiringPro + ' sắp hết hạn (≤7d)',
          'stat-approved',
          'text-success',
        ],
        [
          'Doanh Thu Tháng',
          'rev',
          formatVnd(s.monthlyRevenue),
          'total-rev',
          'Lũy kế: ' + formatVnd(s.totalRevenue),
          'stat-changes',
          'stat-value-sm text-primary',
        ],
        [
          'Đơn / Dung Lượng',
          'storage',
          s.totalProjects + ' đơn • ' + formatBytes(s.storageBytes),
          'orphans',
          s.orphanCount + ' file thừa (' + formatBytes(s.orphanBytes) + ')',
          '',
          'stat-value-sm',
        ],
      ].map(([title, id, value, subId, subtitle, cardClass, valueClass]) => (
        <div key={id} className={`stat-card ${cardClass}`}>
          <div className="stat-label">{title}</div>
          <div className={`stat-value ${valueClass}`} id={'adm-stat-' + id}>
            {value}
          </div>
          <div className="text-xs text-muted" id={'adm-stat-' + subId}>
            {subtitle}
          </div>
        </div>
      ))}
    </section>
  );
}

function Admin() {
  const [stage, setStage] = useState<Auth>('loading');
  const [data, setData] = useState<Dashboard | null>(null);
  const [sessions, setSessions] = useState<Sessions | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [tab, setTab] = useState('upgrades');
  const [error, setError] = useState('');
  const generation = useRef(0);
  async function load() {
    const id = ++generation.current;
    const [overview, devices] = await Promise.all([
      request<Dashboard>('/api/admin/dashboard'),
      request<Sessions>('/api/admin/sessions'),
    ]);
    if (id === generation.current) {
      setData(overview);
      setSessions(devices);
      setError('');
    }
  }
  async function check() {
    ++generation.current;
    try {
      const info = await request<{ authenticated: boolean; configured: boolean }>('/api/admin/me');
      setError('');
      if (info.authenticated) {
        setStage('dashboard');
        await load();
      } else {
        setData(null);
        setSessions(null);
        setAction(null);
        setTab('upgrades');
        setStage(info.configured ? 'login' : 'setup');
      }
    } catch (e) {
      setError(message(e));
    }
  }
  useEffect(() => {
    void check();
    return () => {
      ++generation.current;
    };
  }, []);
  async function logout() {
    try {
      await request('/api/admin/logout', 'POST');
      ++generation.current;
      setData(null);
      setSessions(null);
      setStage('loading');
      showToast('Đã đăng xuất Admin');
      await check();
    } catch (e) {
      showToast(message(e), 'error');
    }
  }
  const authenticated = stage === 'dashboard';
  const props = data && { data, confirm: setAction, reload: load };
  return (
    <>
      <Header authenticated={authenticated} refresh={() => check()} logout={logout} />
      <main className="container" id="admin-main">
        {error && (
          <div role="alert" className="callout callout-warn">
            {error}{' '}
            <button className="btn btn-sm" onClick={check}>
              Thử lại
            </button>
          </div>
        )}
        {(stage === 'loading' || (authenticated && !data)) && !error && (
          <p role="status">Đang tải trang quản trị…</p>
        )}
        {!authenticated && stage !== 'loading' && <Login stage={stage} setStage={setStage} check={check} />}
        {authenticated && data && props && (
          <div id="admin-dashboard">
            <details className="panel panel-body">
              <summary>Thiết bị đang đăng nhập</summary>
              <div id="admin-sessions">
                {sessions?.sessions.map((s) => (
                  <div key={s.id} className="field">
                    <strong>{s.id === sessions.current ? 'Phiên hiện tại' : 'Thiết bị khác'}</strong>
                    <small>
                      {s.device} · Đăng nhập {new Date(s.created).toLocaleString('vi-VN')}
                    </small>
                    <button
                      className="btn btn-sm"
                      data-revoke={s.id}
                      onClick={() =>
                        setAction({
                          title: 'Thu hồi phiên',
                          description: 'Thiết bị này sẽ phải đăng nhập lại.',
                          run: async () => {
                            await request('/api/admin/sessions', 'DELETE', { id: s.id });
                            await check();
                          },
                        })
                      }
                    >
                      Thu hồi phiên
                    </button>
                  </div>
                ))}
              </div>
            </details>
            <Overview stats={data.stats} />
            <div
              id="admin-tabs"
              className="tabs"
              aria-label="Danh mục quản trị"
              style={{ maxWidth: 660, marginBottom: 14 }}
            >
              {[
                [
                  'upgrades',
                  '1. Yêu cầu & Sổ thu Pro' +
                    (data.stats.pendingUpgrades ? ` (${data.stats.pendingUpgrades})` : ''),
                ],
                ['workspaces', '2. Danh sách Xưởng'],
                ['settings', '3. Hệ thống, Backup & Cài đặt'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  data-adm-tab={key}
                  aria-pressed={key === tab}
                  className={`tab-btn ${key === tab ? 'active' : ''}`}
                  onClick={() => setTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div hidden={tab !== 'upgrades'}>
              <Billing {...props} />
            </div>
            <div hidden={tab !== 'workspaces'}>
              <Workspaces {...props} />
            </div>
            <div hidden={tab !== 'settings'}>
              <AdminSettings settings={data.settings} health={data.systemHealth} reload={load} />
            </div>
          </div>
        )}
      </main>
      {action && <Confirm action={action} close={() => setAction(null)} />}
    </>
  );
}
createRoot(document.getElementById('admin-root')!).render(<Admin />);
