import { useEffect, useState, type FormEvent } from 'react';
import {
  VIETQR_BANKS,
  bankNameByBin,
  buildVietQrUrl,
  formatDateTime,
  formatVnd,
  showToast,
} from './common.ts';
import {
  describeDevice,
  formatBytes,
  message,
  request,
  type Action,
  type Sessions,
  type Settings,
  type SystemHealth,
  type Term,
} from './admin-data';

export function AdminOps({
  health: h,
  reload,
}: {
  health: SystemHealth;
  reload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState('');

  async function perform(backup: boolean) {
    setBusy(backup ? 'backup' : 'cleanup');
    try {
      if (backup) {
        const result = await request<{ backup: { sizeBytes: number } }>('/api/admin/backup', 'POST');
        showToast(`Đã sao lưu thành công (${formatBytes(result.backup.sizeBytes)})!`, 'success');
      } else {
        const result = await request<{ removedCount: number; freedBytes: number }>(
          '/api/admin/cleanup-orphans',
          'POST',
        );
        showToast(`Đã dọn ${result.removedCount} file thừa (${formatBytes(result.freedBytes)})`, 'success');
      }
      await reload();
    } catch (e) {
      showToast(message(e), 'error');
    } finally {
      setBusy('');
    }
  }

  const disk = h.disk;
  const diskText =
    disk?.freePct != null ? `${formatBytes(disk.freeBytes)} (${disk.freePct}%)` : 'Không xác định';
  const usedPct = disk?.freePct != null ? Math.max(0, Math.min(100, Math.round((100 - disk.freePct) * 10) / 10)) : null;

  const readiness = [
    {
      name: 'PostgreSQL Engine',
      ok: true,
      badge: 'Đang kết nối',
      detail: `Dung lượng DB: ${formatBytes(h.dbBytes)}`,
    },
    {
      name: 'Reverse Proxy (TRUST_PROXY)',
      ok: h.trustProxyEnabled,
      badge: h.trustProxyEnabled ? 'PROXY=1' : 'Direct',
      detail: h.trustProxyEnabled
        ? 'Nhận IP thật qua Nginx/Caddy/Cloudflare.'
        : 'Đặt TRUST_PROXY=1 khi triển khai sau reverse proxy.',
    },
    {
      name: 'Cloudflare Turnstile',
      ok: Boolean(h.turnstileEnabled),
      badge: h.turnstileEnabled ? 'Đang bật' : 'Đang tắt',
      detail: h.turnstileEnabled
        ? 'Bảo vệ đăng ký/đăng nhập chống bot.'
        : 'Chưa cấu hình TURNSTILE_SITE_KEY / SECRET / HOSTNAME.',
    },
    {
      name: 'payOS Tự Động',
      ok: Boolean(h.payosLiveEnabled),
      badge: h.payosLiveEnabled ? 'Live Bật' : 'Tạm dừng',
      detail: h.payosLiveEnabled
        ? 'Checkout & Webhook payOS sẵn sàng.'
        : 'Chờ duyệt PAYOS_LIVE_ENABLED=1 & domain HTTPS.',
    },
    {
      name: 'Bot Telegram Quản Trị',
      ok: Boolean(h.telegramConfigured),
      badge: h.telegramConfigured ? 'Sẵn sàng' : 'Chưa cài',
      detail: h.telegramConfigured
        ? 'Đã cấu hình Bot Token & Chat ID.'
        : 'Điền Token & Chat ID trong mục Cài đặt.',
    },
    {
      name: 'Sao Lưu Dữ Liệu',
      ok: h.backups.length > 0,
      badge: h.backups.length > 0 ? `${h.backups.length} bản lưu` : 'Chưa có',
      detail: h.backups[0]
        ? `Gần nhất: ${formatDateTime(h.backups[0].created_at)}`
        : 'Bấm Chạy Backup ngay để tạo snapshot đầu tiên.',
    },
  ];

  return (
    <section id="adm-tab-ops" className="adm-ops-grid">
      <div className="panel">
        <div className="panel-header">
          <div>
            <span className="panel-title">Giám Sát Hệ Thống, Dọn File &amp; Sao Lưu (Ops)</span>
            <div className="text-xs text-muted">
              Theo dõi dung lượng PostgreSQL, Uploads, file mồ côi và lịch sử snapshot
            </div>
          </div>
          <div className="actions-row">
            <button
              type="button"
              id="btn-adm-cleanup"
              className="btn btn-sm"
              disabled={!!busy}
              onClick={() => perform(false)}
            >
              {busy === 'cleanup' ? 'Đang dọn...' : 'Dọn file thừa'}
            </button>
            <button
              type="button"
              id="btn-adm-backup"
              className="btn btn-primary btn-sm"
              disabled={!!busy}
              onClick={() => perform(true)}
            >
              {busy === 'backup' ? 'Đang sao lưu...' : 'Chạy Backup ngay'}
            </button>
          </div>
        </div>

        <div id="adm-ops-box" className="panel-body">
          <div className="adm-ops-strip" style={{ marginBottom: 14 }}>
            <div className="adm-ops-cell">
              <span>Database PostgreSQL</span>
              <strong className="mono">{formatBytes(h.dbBytes)}</strong>
            </div>
            <div className="adm-ops-cell">
              <span>Thư mục ảnh Uploads</span>
              <strong className="mono">
                {h.fileCount} file • {formatBytes(h.uploadsBytes)}
              </strong>
            </div>
            <div className="adm-ops-cell">
              <span>File mồ côi chưa gắn đơn</span>
              <strong className={`mono ${h.orphanCount > 0 ? 'text-warning' : ''}`}>
                {h.orphanCount} file • {formatBytes(h.orphanBytes)}
              </strong>
            </div>
            <div className="adm-ops-cell">
              <span>Ổ đĩa trống &amp; Proxy</span>
              <strong className="mono">
                {diskText} • {h.trustProxyEnabled ? 'PROXY=1' : 'Direct'}
              </strong>
              {usedPct !== null && (
                <div className="adm-meter" style={{ marginTop: 6 }} aria-hidden="true">
                  <div
                    className={`adm-meter-fill ${usedPct >= 85 ? 'is-danger' : usedPct >= 70 ? 'is-warn' : 'is-success'}`}
                    style={{ width: `${Math.max(4, usedPct)}%` }}
                  />
                </div>
              )}
            </div>
          </div>

          {disk?.freePct != null && disk.freePct < 15 && (
            <p className="callout callout-warn text-xs">
              Cảnh báo dung lượng: Ổ đĩa chỉ còn {disk.freePct}% ({formatBytes(disk.freeBytes)}). Cần dọn file
              mồ côi hoặc mở rộng ổ đĩa VPS ngay.
            </p>
          )}
          {!h.trustProxyEnabled && (
            <p className="callout callout-warn text-xs">
              Lưu ý triển khai HTTPS/VPS sau Nginx hoặc Caddy: hãy đặt biến môi trường{' '}
              <code>TRUST_PROXY=1</code> để chặn brute-force theo đúng IP khách thay vì IP proxy.
            </p>
          )}

          <div className="kicker-label" style={{ marginTop: 6 }}>
            Ma trận sẵn sàng hạ tầng &amp; bảo mật
          </div>
          <div className="adm-readiness-grid" style={{ marginBottom: 16 }}>
            {readiness.map((item) => (
              <div key={item.name} className="adm-readiness-card">
                <div className="row-between">
                  <strong className="text-xs">{item.name}</strong>
                  <span className={`badge ${item.ok ? 'badge-approved' : 'badge-locked'}`}>{item.badge}</span>
                </div>
                <span className="text-xs text-muted">{item.detail}</span>
              </div>
            ))}
          </div>

          <div className="kicker-label">Các bản sao lưu gần nhất (tự động giữ tối đa 5 bản)</div>
          {!h.backups.length ? (
            <div className="empty-state">
              Chưa có bản sao lưu nào trong <code>DATA_DIR/backups</code>. Hãy bấm{' '}
              <strong>Chạy Backup ngay</strong>.
            </div>
          ) : (
            <div tabIndex={0} role="region" aria-label="Danh sách bản sao lưu hệ thống" className="adm-table-region">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Tên tệp sao lưu</th>
                    <th>Thời gian tạo</th>
                    <th>Dung lượng</th>
                  </tr>
                </thead>
                <tbody>
                  {h.backups.map((b) => (
                    <tr key={b.name}>
                      <td className="adm-col-primary" data-label="Tên tệp">
                        <strong className="mono text-xs">{b.name}</strong>
                      </td>
                      <td data-label="Thời gian">{formatDateTime(b.created_at)}</td>
                      <td data-label="Dung lượng">
                        <span className="badge badge-locked mono">{formatBytes(b.sizeBytes)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

const defaults = { price_1m: 99000, price_6m: 499000, price_1y: 890000 };
const pricing = [
  ['price_1m', 'adm-price-1m', 'Giá 1 tháng (VNĐ)'],
  ['price_6m', 'adm-price-6m', 'Giá 6 tháng (VNĐ)'],
  ['price_1y', 'adm-price-1y', 'Giá 1 năm (VNĐ)'],
] as const;

export function AdminSettings({
  settings,
  reload,
  sessions,
  username,
  confirm,
  onRevoked,
}: {
  settings: Settings;
  reload: () => Promise<void>;
  sessions: Sessions | null;
  username: string;
  confirm: (action: Action) => void;
  onRevoked: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(settings);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState('');
  const [previewTerm, setPreviewTerm] = useState<Term>('1m');

  useEffect(() => setDraft(settings), [settings]);

  const input = (key: keyof Settings) => ({
    value: draft[key] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setDraft({ ...draft, [key]: e.target.value }),
  });

  const owner = draft.billing_bank_owner?.trim() || 'CHOTMAU';
  const account = draft.billing_bank_account?.trim();
  const previewAmount = Number(draft[`price_${previewTerm}`] || defaults[`price_${previewTerm}`]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy('save');
    try {
      const body = { ...draft };
      for (const [key] of pricing) body[key] = Number(draft[key] || defaults[key]);
      await request('/api/admin/settings', 'PUT', body);
      showToast('Đã lưu cài đặt ngân hàng Pro & Telegram!', 'success');
      await reload();
    } catch (e) {
      showToast(message(e), 'error');
    } finally {
      setBusy('');
    }
  }

  async function testTelegram() {
    setBusy('test');
    try {
      const result = await request<{ sent: boolean; reason?: string }>('/api/admin/telegram/test', 'POST');
      showToast(
        result.sent ? 'Đã gửi tin nhắn test Telegram thành công!' : result.reason || 'Chưa gửi được Telegram',
        result.sent ? 'success' : 'error',
      );
    } catch (e) {
      showToast(message(e), 'error');
    } finally {
      setBusy('');
    }
  }

  const recoveryRemaining = sessions?.recoveryRemaining;

  return (
    <section id="adm-tab-settings" className="adm-settings-grid">
      <div className="panel">
        <div className="panel-header">
          <div>
            <span className="panel-title">Cài Đặt Ngân Hàng Thu Tiền Pro &amp; Telegram</span>
            <div className="text-xs text-muted">
              Cấu hình tài khoản nhận VietQR, bảng giá gói Pro và thông báo Telegram công ty
            </div>
          </div>
        </div>
        <form className="panel-body" id="form-admin-settings" onSubmit={save}>
          <div className="adm-form-2">
            <div className="field">
              <label htmlFor="adm-bank-bin">Ngân hàng nhận tiền Pro</label>
              <select className="select" id="adm-bank-bin" {...input('billing_bank_bin')}>
                <option value="">-- Chưa cấu hình STK công ty --</option>
                {VIETQR_BANKS.map((bank) => (
                  <option key={bank.bin} value={bank.bin}>
                    {bank.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="adm-bank-account">Số tài khoản nhận tiền Pro</label>
              <input
                className="input mono"
                id="adm-bank-account"
                placeholder="VD: 0909xxxxxx"
                {...input('billing_bank_account')}
              />
            </div>
          </div>

          <div className="adm-form-2">
            <div className="field">
              <label htmlFor="adm-bank-owner">Tên chủ tài khoản</label>
              <input
                className="input"
                id="adm-bank-owner"
                placeholder="VD: NGUYEN VAN A"
                {...input('billing_bank_owner')}
              />
            </div>
            <div className="field">
              <label htmlFor="adm-support-phone">Số Zalo / Hotline hỗ trợ công ty</label>
              <input
                className="input mono"
                id="adm-support-phone"
                placeholder="0909 123 456"
                {...input('support_phone')}
              />
            </div>
          </div>

          <div
            id="adm-qr-preview"
            className="callout callout-info"
            style={{ marginBottom: 14, display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}
          >
            {draft.billing_bank_bin && account ? (
              <>
                <img
                  className="qr-frame"
                  alt="Xem trước VietQR thu phí Pro"
                  style={{ width: 92, height: 92, padding: 4 }}
                  src={buildVietQrUrl({
                    bankBin: draft.billing_bank_bin,
                    accountNo: account,
                    accountName: owner,
                    amount: previewAmount,
                    info: `CHOTMAU DEMO ${previewTerm.toUpperCase()}`,
                  })}
                />
                <div className="text-xs" style={{ flex: 1, minWidth: 180 }}>
                  <div className="row-between" style={{ marginBottom: 4 }}>
                    <strong>Xem trước mã VietQR thu Gói Pro</strong>
                    <div className="adm-cell-actions">
                      {(['1m', '6m', '1y'] as const).map((term) => (
                        <button
                          key={term}
                          type="button"
                          className={`btn adm-btn-xs ${previewTerm === term ? 'btn-primary' : ''}`}
                          onClick={() => setPreviewTerm(term)}
                        >
                          {term.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    Ngân hàng: <strong>{bankNameByBin(draft.billing_bank_bin)}</strong> • STK:{' '}
                    <strong className="mono">{account}</strong>
                  </div>
                  <div>
                    Chủ TK: <strong>{owner}</strong> • Số tiền mẫu:{' '}
                    <strong className="mono">{formatVnd(previewAmount)}</strong>
                  </div>
                </div>
              </>
            ) : (
              <span className="text-xs">
                Chưa cấu hình STK nhận tiền Pro. Điền Ngân hàng + Số tài khoản ở trên để xem trước mã VietQR.
              </span>
            )}
          </div>

          <div className="adm-price-grid" style={{ marginBottom: 14 }}>
            {pricing.map(([key, id, label]) => (
              <div key={key} className="field" style={{ marginBottom: 0 }}>
                <label htmlFor={id}>{label}</label>
                <input className="input mono" id={id} type="number" min="1000" step="1000" {...input(key)} />
              </div>
            ))}
          </div>

          <div
            className="adm-form-2"
            style={{ borderTop: '1px solid var(--cm-line)', paddingTop: 14, marginTop: 4 }}
          >
            <div className="field">
              <label htmlFor="adm-tg-token">Telegram Bot Token (dùng cho Admin &amp; Xưởng)</label>
              <div className="pass-wrap">
                <input
                  className="input"
                  id="adm-tg-token"
                  type={visible ? 'text' : 'password'}
                  autoComplete="off"
                  placeholder="123456:ABC-DEF..."
                  {...input('telegram_bot_token')}
                />
                <button
                  className="pass-toggle"
                  type="button"
                  aria-pressed={visible}
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? 'Ẩn' : 'Hiện'}
                </button>
              </div>
            </div>
            <div className="field">
              <label htmlFor="adm-tg-chat">Telegram Chat ID công ty</label>
              <input
                className="input mono"
                id="adm-tg-chat"
                placeholder="-100... hoặc ID cá nhân"
                {...input('telegram_chat_id')}
              />
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--cm-line)', paddingTop: 14, marginTop: 6 }}>
            <div className="kicker-label" style={{ marginBottom: 4 }}>
              Thông Tin Pháp Nhân &amp; Liên Hệ Pháp Lý (Hiển thị Chân trang &amp; Trang Chính sách)
            </div>
            <p className="text-xs text-muted" style={{ marginTop: 0, marginBottom: 12 }}>
              Chưa bắt buộc ngay — điền trước khi nộp Thông báo Bộ Công Thương hoặc bật payOS Live.
            </p>
            <div className="adm-form-2">
              <div className="field">
                <label htmlFor="adm-legal-name">Tên doanh nghiệp / Hộ kinh doanh</label>
                <input
                  className="input"
                  id="adm-legal-name"
                  placeholder="VD: Công ty TNHH ChốtMẫu / Hộ KD ..."
                  {...input('legal_entity_name')}
                />
              </div>
              <div className="field">
                <label htmlFor="adm-legal-tax">Mã số thuế / Số ĐKKD &amp; Nơi cấp</label>
                <input
                  className="input mono"
                  id="adm-legal-tax"
                  placeholder="VD: 03xxxxxxxx - Sở KH&ĐT TP.HCM"
                  {...input('legal_tax_id')}
                />
              </div>
            </div>
            <div className="adm-form-2">
              <div className="field">
                <label htmlFor="adm-legal-rep">Người đại diện pháp luật / Chủ hộ KD</label>
                <input
                  className="input"
                  id="adm-legal-rep"
                  placeholder="VD: Nguyễn Văn A"
                  {...input('legal_representative')}
                />
              </div>
              <div className="field">
                <label htmlFor="adm-legal-email">Email tiếp nhận khiếu nại &amp; dữ liệu cá nhân</label>
                <input
                  className="input"
                  id="adm-legal-email"
                  type="email"
                  placeholder="VD: hotro@chotmau.vn"
                  {...input('legal_email')}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="adm-legal-address">Địa chỉ trụ sở chính</label>
              <input
                className="input"
                id="adm-legal-address"
                placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành phố"
                {...input('legal_address')}
              />
            </div>
          </div>

          <div className="actions-end">
            <button type="button" className="btn" id="btn-test-tg" disabled={!!busy} onClick={testTelegram}>
              {busy === 'test' ? 'Đang gửi...' : 'Gửi tin test Telegram'}
            </button>
            <button type="submit" className="btn btn-primary" id="btn-submit-adm-settings" disabled={!!busy}>
              {busy === 'save' ? 'Đang lưu...' : 'Lưu cài đặt hệ thống'}
            </button>
          </div>
        </form>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <span className="panel-title">Bảo Mật Tài Khoản &amp; Phiên Đăng Nhập</span>
            <div className="text-xs text-muted">
              Quản trị viên đang hoạt động, mã dự phòng 2FA và thiết bị đang đăng nhập
            </div>
          </div>
        </div>
        <div className="panel-body">
          <div className="adm-ops-strip" style={{ marginBottom: 14 }}>
            <div className="adm-ops-cell">
              <span>Tài khoản Admin</span>
              <strong className="mono">{username || 'CEO / Admin'}</strong>
            </div>
            <div className="adm-ops-cell">
              <span>Chuẩn xác thực</span>
              <strong>Argon2id + TOTP 2FA</strong>
            </div>
            <div className="adm-ops-cell">
              <span>Mã dự phòng còn lại</span>
              <strong className={`mono ${recoveryRemaining !== undefined && recoveryRemaining <= 2 ? 'text-warning' : 'text-success'}`}>
                {recoveryRemaining !== undefined ? `${recoveryRemaining} / 6 mã` : 'Đang kiểm tra'}
              </strong>
            </div>
          </div>

          {recoveryRemaining !== undefined && recoveryRemaining <= 2 && (
            <div className="callout callout-warn text-xs">
              Còn ít mã dự phòng khôi phục 2FA ({recoveryRemaining} mã). Hãy giữ chắc thiết bị xác thực TOTP chính.
            </div>
          )}

          <div className="kicker-label">Thiết bị đang giữ phiên Admin ({sessions?.sessions.length || 0})</div>
          <div id="admin-sessions">
            {!sessions?.sessions.length ? (
              <div className="text-xs text-muted">Chưa ghi nhận phiên hoạt động nào.</div>
            ) : (
              sessions.sessions.map((s) => {
                const isCurrent = s.id === sessions.current;
                return (
                  <div key={s.id} className="adm-session-item">
                    <div style={{ minWidth: 0, flex: '1 1 180px' }}>
                      <div className="actions-row">
                        <strong className="text-sm">{describeDevice(s.device)}</strong>
                        <span className={`badge ${isCurrent ? 'badge-approved' : 'badge-locked'}`}>
                          {isCurrent ? 'Phiên hiện tại' : 'Thiết bị khác'}
                        </span>
                      </div>
                      <div className="adm-cell-sub">
                        Đăng nhập: {new Date(s.created).toLocaleString('vi-VN')}
                        {s.expires ? ` • Hết hạn: ${new Date(s.expires).toLocaleDateString('vi-VN')}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      data-revoke={s.id}
                      onClick={() =>
                        confirm({
                          title: isCurrent ? 'Thu hồi phiên hiện tại' : 'Thu hồi phiên thiết bị',
                          description: isCurrent
                            ? 'Phiên hiện tại sẽ bị đăng xuất ngay lập tức và yêu cầu nhập lại TOTP 2FA.'
                            : 'Thiết bị này sẽ phải đăng nhập lại bằng mật khẩu và mã TOTP 2FA.',
                          run: async () => {
                            await request('/api/admin/sessions', 'DELETE', { id: s.id });
                            await onRevoked();
                          },
                        })
                      }
                    >
                      Thu hồi phiên
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
