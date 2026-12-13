import { Challenge } from './turnstile';
import { ThemeToggle, animateDelete } from './interactions.tsx';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { showToast } from './common.ts';
import {
  copyToClipboard,
  message,
  request,
  type Action,
  type AdminTab,
  type Dashboard,
  type Sessions,
} from './admin-data';
import { AdminOverview } from './admin-overview';
import { Billing, Workspaces, type WorkspaceFilter } from './admin-billing';
import { AdminOps, AdminSettings } from './admin-settings';

type Auth = 'loading' | 'setup' | 'login' | 'enroll' | 'recovery' | 'dashboard';

const TAB_META: Record<
  AdminTab,
  { label: string; shortLabel: string; title: string; subtitle: string; iconPath: string }
> = {
  overview: {
    label: 'Tổng quan',
    shortLabel: 'Tổng quan',
    title: 'Tổng Quan Điều Hành ChốtMẫu',
    subtitle: 'Doanh thu gói Pro, phễu chuyển đổi xưởng và hàng đợi ưu tiên',
    iconPath: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
  },
  upgrades: {
    label: 'Sổ thu Pro & payOS',
    shortLabel: 'Sổ thu',
    title: 'Yêu Cầu Nâng Cấp, payOS & Sổ Thu Pro',
    subtitle: 'Đối soát chuyển khoản VietQR, đơn thanh toán tự động và hoàn tiền 100%',
    iconPath: 'M3 7h18v12H3V7zm0 4h18M7 15h4',
  },
  workspaces: {
    label: 'Quản lý Xưởng',
    shortLabel: 'Xưởng',
    title: 'Danh Bạ Xưởng & Phân Bổ Gói',
    subtitle: 'Quản lý Free/Pro, thời hạn sử dụng, dung lượng lưu trữ và liên hệ Zalo',
    iconPath: 'M3 21h18M5 21V7l8-4v18M19 21V11l-6-4',
  },
  ops: {
    label: 'Hệ thống & Sao lưu',
    shortLabel: 'Hệ thống',
    title: 'Giám Sát Hạ Tầng, Lưu Trữ & Sao Lưu',
    subtitle: 'Kiểm tra PostgreSQL, Uploads, file mồ côi và sẵn sàng triển khai',
    iconPath: 'M4 6h16v4H4V6zm0 8h16v4H4v-4zm4-6h.01M8 16h.01',
  },
  settings: {
    label: 'Cài đặt & Bảo mật',
    shortLabel: 'Cài đặt',
    title: 'Cài Đặt Hệ Thống & Phiên Admin',
    subtitle: 'Ngân hàng nhận tiền Pro, bảng giá, Telegram và phiên 2FA đang hoạt động',
    iconPath: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.6 7.6 0 0 0-.1-1l2-1.5-2-3.5-2.3.9a7.3 7.3 0 0 0-1.7-1L15 3.5h-6l-.3 2.4a7.3 7.3 0 0 0-1.7 1l-2.3-.9-2 3.5 2 1.5a7.6 7.6 0 0 0 0 2l-2 1.5 2 3.5 2.3-.9a7.3 7.3 0 0 0 1.7 1L9 20.5h6l.3-2.4a7.3 7.3 0 0 0 1.7-1l2.3.9 2-3.5-2-1.5c.1-.3.1-.7.1-1z',
  },
};

const TAB_KEYS = Object.keys(TAB_META) as AdminTab[];

function readInitialTab(): AdminTab {
  const hash = window.location.hash.replace(/^#/, '') as AdminTab;
  return TAB_KEYS.includes(hash) ? hash : 'overview';
}

function NavIcon({ path }: { path: string }) {
  return (
    <svg className="adm-icon-16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

function downloadRecoveryFile(codes: string[]) {
  const content = [
    'ChốtMẫu Admin — Mã Dự Phòng Khôi Phục 2FA',
    `Tạo lúc: ${new Date().toLocaleString('vi-VN')}`,
    'Mỗi mã chỉ sử dụng được một lần cùng mật khẩu quản trị:',
    '',
    ...codes.map((c, idx) => `${idx + 1}. ${c}`),
    '',
  ].join('\n');
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'chotmau-admin-recovery.txt';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  const [round, setRound] = useState(0);
  const [enrollment, setEnrollment] = useState<{ token: string; secret: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [showPass, setShowPass] = useState(false);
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
        } else {
          await check();
        }
      }
    } catch (err) {
      showToast(message(err), 'error');
    } finally {
      setRound((n) => n + 1);
      setBusy(false);
    }
  }

  const stageLabel =
    stage === 'setup'
      ? 'Thiết lập lần đầu'
      : stage === 'enroll'
        ? 'Kích hoạt 2FA'
        : stage === 'recovery'
          ? 'Mã dự phòng'
          : 'Xác thực 2 lớp';
  const stageSubtitle =
    stage === 'setup'
      ? 'Nhập khóa quản trị máy chủ để khởi tạo tài khoản chủ sở hữu.'
      : stage === 'enroll'
        ? 'Liên kết ứng dụng xác thực TOTP và tạo mật khẩu quản trị.'
        : stage === 'recovery'
          ? 'Lưu trữ bộ mã dùng một lần trước khi truy cập bảng điều hành.'
          : 'Đăng nhập cổng điều hành ChốtMẫu bằng mật khẩu và mã TOTP.';

  return (
    <div className="adm-auth-shell">
      <a className="skip-link" href="#admin-main">
        Bỏ qua điều hướng
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-badge" aria-hidden="true">
              CM
            </div>
            <div>
              <div className="brand-title">ChốtMẫu • Cổng Điều Hành CEO &amp; Ops</div>
              <div className="brand-sub">Xác thực đa lớp chuẩn Enterprise</div>
            </div>
          </div>
          <div className="actions-row">
            <a className="btn btn-sm" href="/">
              Trang chủ ChốtMẫu
            </a>
            {/* Lucian UX/UI Prompt #219 · MIT License (c) 2026 Seokwoooo */}
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="adm-auth-main" id="admin-main">
        <div id="admin-login-box" className="panel adm-auth-card">
          <div className="cmyk-bar" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="adm-auth-head">
            <div className="adm-auth-brand">
              <div className="adm-shield" aria-hidden="true">
                <svg className="adm-icon-18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2l7 4v6c0 5-3.5 9.3-7 10-3.5-.7-7-5-7-10V6l7-4z" />
                  <path d="M9.5 12l1.8 1.8 3.5-3.6" />
                </svg>
              </div>
              <div>
                <h1 className="adm-auth-title">Đăng Nhập Quản Trị Công Ty</h1>
                <p className="adm-auth-sub">{stageSubtitle}</p>
              </div>
            </div>
            <span className="badge badge-pending">{stageLabel}</span>
          </div>

          {stage === 'setup' && (
            <form key="setup" id="admin-setup" className="panel-body" onSubmit={submit}>
              <div className="callout text-xs">
                Thiết lập tài khoản chủ sở hữu bằng khóa trong <code>ADMIN_KEY</code> hoặc <code>data/.admin_key</code> trên máy chủ.
              </div>
              <div className="field">
                <label htmlFor="adm-setup-key">Khóa thiết lập máy chủ</label>
                <div className="pass-wrap">
                  <input
                    id="adm-setup-key"
                    className="input mono"
                    name="key"
                    type={showKey ? 'text' : 'password'}
                    autoComplete="off"
                    placeholder="Nhập ADMIN_KEY..."
                    required
                  />
                  <button
                    type="button"
                    className="pass-toggle"
                    aria-pressed={showKey}
                    onClick={() => setShowKey((v) => !v)}
                  >
                    {showKey ? 'Ẩn' : 'Hiện'}
                  </button>
                </div>
              </div>
              <Challenge key={round} action="admin_setup" />
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? 'Đang kiểm tra khóa...' : 'Bắt đầu thiết lập'}
              </button>
            </form>
          )}

          {(stage === 'login' || stage === 'enroll') && (
            <form key="login" className="panel-body" id="form-admin-login" onSubmit={submit}>
              {enrollment && (
                <div id="admin-enroll-help">
                  <p className="text-xs text-muted" style={{ marginTop: 0 }}>
                    Trong ứng dụng xác thực (Google Authenticator / 1Password / Bitwarden), thêm tài khoản ChốtMẫu, chọn khóa theo thời gian và nhập khóa sau:
                  </p>
                  <div className="adm-seed-box">
                    <code id="admin-seed">{enrollment.secret}</code>
                    <button
                      type="button"
                      className="btn adm-btn-xs"
                      onClick={() => copyToClipboard(enrollment.secret, 'khóa TOTP')}
                    >
                      Chép khóa
                    </button>
                  </div>
                </div>
              )}

              <div className="field">
                <label htmlFor="adm-login-user">Tên đăng nhập</label>
                <input
                  id="adm-login-user"
                  ref={username}
                  className="input"
                  name="username"
                  autoComplete="username"
                  maxLength={100}
                  placeholder="ceo"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="adm-login-pass">Mật khẩu {enrollment ? '(tối thiểu 12 ký tự)' : ''}</label>
                <div className="pass-wrap">
                  <input
                    id="adm-login-pass"
                    className="input"
                    name="password"
                    type={showPass ? 'text' : 'password'}
                    autoComplete={enrollment ? 'new-password' : 'current-password'}
                    minLength={enrollment ? 12 : undefined}
                    maxLength={256}
                    required
                  />
                  <button
                    type="button"
                    className="pass-toggle"
                    aria-pressed={showPass}
                    onClick={() => setShowPass((v) => !v)}
                  >
                    {showPass ? 'Ẩn' : 'Hiện'}
                  </button>
                </div>
              </div>

              <div className="field">
                <label htmlFor="adm-login-code">Mã xác thực (TOTP 6 số hoặc mã dự phòng)</label>
                <input
                  id="adm-login-code"
                  className="input mono"
                  name="code"
                  autoComplete="one-time-code"
                  placeholder="000000"
                  required
                />
              </div>

              <p className="text-xs text-muted" style={{ marginTop: 0 }}>
                Dùng mã 6 số từ ứng dụng xác thực. Nếu mất thiết bị, bạn có thể nhập một mã dự phòng dùng 1 lần.
              </p>

              <Challenge key={round} action={enrollment ? 'admin_enroll' : 'admin_login'} />
              <button type="submit" className="btn btn-primary btn-block" id="btn-admin-login" disabled={busy}>
                {busy
                  ? 'Đang xác thực...'
                  : enrollment
                    ? 'Tạo tài khoản quản trị'
                    : 'Đăng nhập vào bảng điều hành'}
              </button>
            </form>
          )}

          {stage === 'recovery' && (
            <section className="panel-body" id="admin-recovery">
              <strong>Lưu bộ mã dự phòng khẩn cấp</strong>
              <p className="text-xs text-muted" style={{ marginBottom: 8 }}>
                Mỗi mã dùng được một lần cùng với mật khẩu. Lưu các mã ở nơi riêng tư hoặc trình quản lý mật khẩu trước khi tiếp tục.
              </p>
              <pre id="admin-recovery-codes" className="adm-recovery-grid">
                {codes.join('\n')}
              </pre>
              <div className="actions-row" style={{ marginBottom: 12 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => copyToClipboard(codes.join('\n'), 'toàn bộ mã dự phòng')}
                >
                  Sao chép tất cả
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => downloadRecoveryFile(codes)}
                >
                  Tải tệp .txt
                </button>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-block"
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
      </main>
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
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      id="modal-adm-confirm"
      className="modal-backdrop open"
      {...({ closedby: busy ? 'none' : 'any' } as Record<string, string>)}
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
          <p id="adm-confirm-desc" className="text-sm" style={{ marginTop: 0 }}>
            {action.description}
          </p>
          {(action.payment || action.referenceLabel) && (
            <div className="field" id="adm-reference-field">
              <label htmlFor="adm-bank-reference">
                {action.referenceLabel || 'Mã giao dịch trên sao kê ngân hàng'}
              </label>
              <input
                className="input mono"
                name="reference"
                id="adm-bank-reference"
                maxLength={100}
                autoComplete="off"
                placeholder="VD: FT26340123456"
                autoFocus
                required
              />
            </div>
          )}
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
          <div className="actions-end" style={{ marginTop: 12 }}>
            <button type="button" className="btn" onClick={close} disabled={busy}>
              Hủy
            </button>
            <button
              type="submit"
              id="btn-adm-confirm-ok"
              onClick={animateDelete}
              className={`btn ${action.payment ? 'btn-success' : 'btn-danger'}`}
              disabled={busy}
            >
              {busy
                ? 'Đang thực hiện...'
                : action.submitLabel || (action.payment ? 'Đã nhận tiền · Kích hoạt Pro' : 'Xác nhận')}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}

function Admin() {
  const [stage, setStage] = useState<Auth>('loading');
  const [username, setUsername] = useState('');
  const [data, setData] = useState<Dashboard | null>(null);
  const [sessions, setSessions] = useState<Sessions | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [tab, setTab] = useState<AdminTab>(readInitialTab);
  const [wsFilterReq, setWsFilterReq] = useState<{ value: WorkspaceFilter; nonce: number } | undefined>(undefined);
  const [lastSyncedAt, setLastSyncedAt] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);

  useEffect(() => {
    document.body.classList.add('adm-body');
    return () => document.body.classList.remove('adm-body');
  }, []);

  function navigate(nextTab: AdminTab, filter?: WorkspaceFilter) {
    setTab(nextTab);
    if (filter) {
      setWsFilterReq({ value: filter, nonce: Date.now() });
    }
    try {
      window.history.replaceState(null, '', `#${nextTab}`);
    } catch {}
  }

  async function load() {
    const id = ++generation.current;
    setRefreshing(true);
    try {
      const [overview, devices] = await Promise.all([
        request<Dashboard>('/api/admin/dashboard'),
        request<Sessions>('/api/admin/sessions'),
      ]);
      if (id === generation.current) {
        setData(overview);
        setSessions(devices);
        setLastSyncedAt(new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        setError('');
      }
    } finally {
      if (id === generation.current) setRefreshing(false);
    }
  }

  async function check() {
    ++generation.current;
    try {
      const info = await request<{ authenticated: boolean; configured: boolean; username?: string | null }>('/api/admin/me');
      setError('');
      if (info.authenticated) {
        setUsername(info.username || '');
        setStage('dashboard');
        await load();
      } else {
        setUsername('');
        setData(null);
        setSessions(null);
        setAction(null);
        setStage(info.configured ? 'login' : 'setup');
      }
    } catch (err) {
      setError(message(err));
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
      setUsername('');
      setData(null);
      setSessions(null);
      setStage('loading');
      showToast('Đã đăng xuất Admin');
      await check();
    } catch (err) {
      showToast(message(err), 'error');
    }
  }

  if (stage === 'loading') {
    return (
      <div className="adm-auth-shell">
        <main className="adm-auth-main" id="admin-main">
          {error ? (
            <div role="alert" className="callout callout-warn">
              {error}{' '}
              <button type="button" className="btn btn-sm" onClick={check}>
                Thử lại
              </button>
            </div>
          ) : (
            <div className="panel panel-body" role="status">
              Đang kiểm tra phiên quản trị ChốtMẫu…
            </div>
          )}
        </main>
      </div>
    );
  }

  if (stage !== 'dashboard') {
    return <Login stage={stage} setStage={setStage} check={check} />;
  }

  const activeMeta = TAB_META[tab];
  const props = data ? { data, confirm: setAction, reload: load } : null;
  const tabCount = (key: AdminTab): number | null => {
    if (!data) return null;
    if (key === 'upgrades') return data.stats.pendingUpgrades || null;
    if (key === 'workspaces') return data.stats.totalWorkspaces;
    return null;
  };

  return (
    <>
      <a className="skip-link" href="#admin-main">
        Bỏ qua điều hướng
      </a>
      <div className="adm-app-shell">
        <aside className="adm-sidebar" aria-label="Điều hướng quản trị">
          <div className="adm-sidebar-top">
            <div className="adm-sidebar-brand">
              <div className="brand-badge" aria-hidden="true">
                CM
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="brand-title">ChốtMẫu Admin</div>
                <div className="brand-sub">Cổng Điều Hành CEO &amp; Ops</div>
              </div>
            </div>

            <div>
              <div className="adm-nav-group-label">Điều hành công ty</div>
              <nav className="adm-nav-list">
                {TAB_KEYS.map((key) => {
                  const meta = TAB_META[key];
                  const count = tabCount(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      data-adm-tab={key}
                      aria-current={tab === key ? 'page' : undefined}
                      className={`adm-nav-btn ${tab === key ? 'active' : ''}`}
                      onClick={() => navigate(key)}
                    >
                      <span className="adm-nav-btn-label">
                        <NavIcon path={meta.iconPath} />
                        <span>{meta.label}</span>
                      </span>
                      {count !== null && <span className="adm-nav-count">{count}</span>}
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>

          <div className="adm-sidebar-foot">
            <div className="adm-account-card">
              <div style={{ minWidth: 0 }}>
                <div className="adm-account-name">{username || 'CEO / Admin'}</div>
                <div className="adm-account-meta">2FA TOTP • Đã xác thực</div>
              </div>
              <span className="badge badge-approved">Live</span>
            </div>
            <div className="actions-row">
              <a className="btn btn-sm" style={{ flex: 1 }} href="/">
                Trang chủ
              </a>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                style={{ flex: 1 }}
                id="btn-admin-logout"
                onClick={logout}
              >
                Đăng xuất
              </button>
            </div>
          </div>
        </aside>

        <div className="adm-workspace">
          <header className="adm-header">
            <div className="adm-header-inner">
              <div className="adm-header-title-wrap">
                <div className="adm-mobile-badge adm-mobile-only" aria-hidden="true">
                  CM
                </div>
                <div style={{ minWidth: 0 }}>
                  <h1 className="adm-page-title">{activeMeta.title}</h1>
                  <p className="adm-page-sub">{activeMeta.subtitle}</p>
                </div>
              </div>

              <div className="adm-header-actions">
                {lastSyncedAt && (
                  <span className="adm-sync-pill adm-hide-mobile" title="Thời điểm đồng bộ dữ liệu gần nhất">
                    <span className="adm-live-dot" aria-hidden="true" />
                    Cập nhật {lastSyncedAt}
                  </span>
                )}
                <a className="btn btn-sm adm-mobile-only" href="/">
                  Trang chủ
                </a>
                <button
                  type="button"
                  className="btn btn-sm"
                  id="btn-admin-refresh"
                  disabled={refreshing}
                  onClick={() => void check()}
                >
                  {refreshing ? 'Đang tải…' : 'Làm mới'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm adm-mobile-only"
                  onClick={logout}
                >
                  Thoát
                </button>
                {/* Lucian UX/UI Prompt #219 · MIT License (c) 2026 Seokwoooo */}
                <ThemeToggle />
              </div>
            </div>
          </header>

          <main className="adm-content" id="admin-main">
            {error && (
              <div role="alert" className="callout callout-warn">
                {error}{' '}
                <button type="button" className="btn btn-sm" onClick={check}>
                  Thử lại
                </button>
              </div>
            )}

            {!data && !error && (
              <p role="status" className="panel panel-body">
                Đang nạp dữ liệu điều hành ChốtMẫu…
              </p>
            )}

            {data && props && (
              <div id="admin-dashboard">
                <div hidden={tab !== 'overview'}>
                  <AdminOverview {...props} onNavigate={navigate} />
                </div>
                <div hidden={tab !== 'upgrades'}>
                  <Billing {...props} />
                </div>
                <div hidden={tab !== 'workspaces'}>
                  <Workspaces {...props} requestedFilter={wsFilterReq} />
                </div>
                <div hidden={tab !== 'ops'}>
                  <AdminOps health={data.systemHealth} reload={load} />
                </div>
                <div hidden={tab !== 'settings'}>
                  <AdminSettings
                    settings={data.settings}
                    reload={load}
                    sessions={sessions}
                    username={username}
                    confirm={setAction}
                    onRevoked={check}
                  />
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

      <nav className="adm-mobile-nav" aria-label="Menu nhanh quản trị">
        {TAB_KEYS.map((key) => {
          const meta = TAB_META[key];
          const count = key === 'upgrades' && data?.stats.pendingUpgrades ? data.stats.pendingUpgrades : 0;
          return (
            <button
              key={key}
              type="button"
              data-adm-tab-mobile={key}
              aria-current={tab === key ? 'page' : undefined}
              className={`adm-mob-btn ${tab === key ? 'active' : ''}`}
              onClick={() => navigate(key)}
            >
              <NavIcon path={meta.iconPath} />
              <span>{meta.shortLabel}</span>
              {count > 0 && <span className="adm-mob-badge">{count}</span>}
            </button>
          );
        })}
      </nav>

      {action && <Confirm action={action} close={() => setAction(null)} />}
    </>
  );
}

createRoot(document.getElementById('admin-root')!).render(<Admin />);
