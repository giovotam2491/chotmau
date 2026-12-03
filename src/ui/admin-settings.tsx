import { useEffect, useState, type FormEvent } from 'react';
import {
  VIETQR_BANKS,
  bankNameByBin,
  buildVietQrUrl,
  formatDateTime,
  formatVnd,
  showToast,
} from '/js/common.js?v=15';
import { formatBytes, message, request, type Settings, type SystemHealth } from './admin-data';

function Ops({ health: h, reload }: { health: SystemHealth; reload: () => Promise<void> }) {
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
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div className="panel-header">
        <span className="panel-title">Giám Sát Hệ Thống, Dọn File &amp; Sao Lưu (Ops)</span>
        <div className="actions-row">
          <button
            id="btn-adm-cleanup"
            className="btn btn-sm"
            disabled={!!busy}
            onClick={() => perform(false)}
          >
            {busy === 'cleanup' ? 'Đang dọn...' : 'Dọn file thừa'}
          </button>
          <button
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
        <div className="summary-strip" style={{ marginBottom: 12 }}>
          {[
            ['Database SQLite (+WAL)', formatBytes(h.dbBytes)],
            ['Thư mục ảnh Uploads', `${h.fileCount} file • ${formatBytes(h.uploadsBytes)}`],
            ['File mồ côi chưa gắn đơn', `${h.orphanCount} file • ${formatBytes(h.orphanBytes)}`],
            ['Ổ đĩa trống & Proxy', `${diskText} • ${h.trustProxyEnabled ? 'PROXY=1' : 'Direct'}`],
          ].map(([label, value]) => (
            <div key={label} className="summary-strip-item">
              <span>{label}</span>
              <strong className="mono">{value}</strong>
            </div>
          ))}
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
        <div className="kicker-label">Các bản sao lưu gần nhất (tự động giữ tối đa 5 bản)</div>
        <div className="log-list">
          {!h.backups.length && (
            <div className="text-xs text-muted">
              Chưa có bản sao lưu nào trong <code>DATA_DIR/backups</code>. Hãy bấm{' '}
              <strong>Chạy Backup ngay</strong>.
            </div>
          )}
          {h.backups.map((b) => (
            <div className="copy-row" key={b.name}>
              <div>
                <strong className="mono text-xs">{b.name}</strong>
                <span className="text-xs text-muted"> • {formatDateTime(b.created_at)}</span>
              </div>
              <span className="badge badge-locked mono">{formatBytes(b.sizeBytes)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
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
  health,
  reload,
}: {
  settings: Settings;
  health: SystemHealth;
  reload: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(settings);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState('');
  useEffect(() => setDraft(settings), [settings]);
  const input = (key: keyof Settings) => ({
    value: draft[key] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setDraft({ ...draft, [key]: e.target.value }),
  });
  const owner = draft.billing_bank_owner?.trim() || 'CHOTMAU';
  const account = draft.billing_bank_account?.trim();
  const amount = Number(draft.price_1m || defaults.price_1m);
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
  return (
    <section id="adm-tab-settings">
      <Ops health={health} reload={reload} />
      <div className="panel">
        <div className="panel-header">
          <span className="panel-title">Cài Đặt Ngân Hàng Thu Tiền Pro &amp; Thông Báo Telegram</span>
        </div>
        <form className="panel-body" id="form-admin-settings" onSubmit={save}>
          <div className="form-grid-2">
            <label className="field" htmlFor="adm-bank-bin">
              Ngân hàng nhận tiền Pro
              <select className="select" id="adm-bank-bin" {...input('billing_bank_bin')}>
                <option value="">-- Chưa cấu hình STK công ty --</option>
                {VIETQR_BANKS.map((bank) => (
                  <option key={bank.bin} value={bank.bin}>
                    {bank.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field" htmlFor="adm-bank-account">
              Số tài khoản nhận tiền Pro
              <input
                className="input"
                id="adm-bank-account"
                placeholder="VD: 0909xxxxxx"
                {...input('billing_bank_account')}
              />
            </label>
          </div>
          <div className="form-grid-2">
            <label className="field" htmlFor="adm-bank-owner">
              Tên chủ tài khoản
              <input
                className="input"
                id="adm-bank-owner"
                placeholder="VD: NGUYEN VAN A"
                {...input('billing_bank_owner')}
              />
            </label>
            <label className="field" htmlFor="adm-support-phone">
              Số Zalo / Hotline hỗ trợ công ty
              <input
                className="input"
                id="adm-support-phone"
                placeholder="0909 123 456"
                {...input('support_phone')}
              />
            </label>
          </div>
          <div
            id="adm-qr-preview"
            className="callout callout-info"
            style={{ marginBottom: 14, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
          >
            {draft.billing_bank_bin && account ? (
              <>
                <img
                  className="qr-frame"
                  alt="Xem trước VietQR thu phí Pro"
                  style={{ width: 88, height: 88, padding: 4 }}
                  src={buildVietQrUrl({
                    bankBin: draft.billing_bank_bin,
                    accountNo: account,
                    accountName: owner,
                    amount,
                    info: 'CHOTMAU DEMO 1M',
                  })}
                />
                <div className="text-xs">
                  <strong>Xem trước mã VietQR thu Gói Pro (1 tháng)</strong>
                  <div>
                    Ngân hàng: <strong>{bankNameByBin(draft.billing_bank_bin)}</strong> • STK:{' '}
                    <strong className="mono">{account}</strong>
                  </div>
                  <div>
                    Chủ TK: <strong>{owner}</strong> • Số tiền mẫu:{' '}
                    <strong className="mono">{formatVnd(amount)}</strong>
                  </div>
                </div>
              </>
            ) : (
              <span className="text-xs">
                Chưa cấu hình STK nhận tiền Pro. Điền Ngân hàng + Số tài khoản ở trên để xem trước mã VietQR.
              </span>
            )}
          </div>
          <div
            style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10 }}
          >
            {pricing.map(([key, id, label]) => (
              <label key={key} className="field" htmlFor={id}>
                {label}
                <input className="input" id={id} type="number" min="1000" step="1000" {...input(key)} />
              </label>
            ))}
          </div>
          <div
            className="form-grid-2"
            style={{ borderTop: '1px solid var(--cm-line)', paddingTop: 12, marginTop: 4 }}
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
            <label className="field" htmlFor="adm-tg-chat">
              Telegram Chat ID công ty
              <input
                className="input"
                id="adm-tg-chat"
                placeholder="-100... hoặc ID cá nhân"
                {...input('telegram_chat_id')}
              />
            </label>
          </div>
          <div className="actions-end">
            <button type="button" className="btn" id="btn-test-tg" disabled={!!busy} onClick={testTelegram}>
              Gửi tin test Telegram
            </button>
            <button className="btn btn-primary" id="btn-submit-adm-settings" disabled={!!busy}>
              Lưu cài đặt hệ thống
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
