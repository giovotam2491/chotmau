import * as studio from '../studio/studio.jsx';
import { createContext, useContext, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react';

const navigation = [
  ['so-sanh', 'So sánh'],
  ['tinh-nang', 'Tính năng'],
  ['quy-trinh', 'Quy trình'],
  ['bang-gia', 'Bảng giá'],
  ['hoi-dap', 'Hỏi đáp'],
];

type AuthTab = 'login' | 'register';
const AuthContext = createContext<{
  tab: AuthTab;
  select: (tab: AuthTab) => void;
  jump: (tab: AuthTab) => void;
} | null>(null);

export function LandingHeader() {
  const auth = useContext(AuthContext)!;
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  function jumpTo(target: string) {
    setOpen(false);
    document.getElementById(target)?.click();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      toggle.current?.focus({ preventScroll: true });
    }
  }

  return (
    <header className={open ? "topbar u412-open" : "topbar"} id="landing-topbar" onKeyDown={onKeyDown}>
      <div className="cmyk-bar" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div className="topbar-inner">
        <div className="brand">
          <div className="brand-badge" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>
            </svg>
          </div>
          <div>
            <div className="brand-title">ChốtMẫu</div>
            <div className="brand-sub">Duyệt maket &amp; lệnh sản xuất</div>
          </div>
        </div>
        <nav className="landing-nav hide-mobile" aria-label="Điều hướng trang chủ">
          {navigation.map(([id, title]) => <a key={id} href={`#${id}`}>{title}</a>)}
        </nav>
        <div className="actions-row">
          <button type="button" className="btn btn-sm hide-mobile" id="btn-open-login" onClick={() => auth.jump("login")}>Đăng nhập</button>
          <button type="button" className="btn btn-accent btn-sm hide-mobile" id="btn-hero-create" onClick={() => auth.jump("register")}>Tạo xưởng miễn phí</button>
          {/* Lucian UX/UI Prompt #219 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#219 */}
          <button type="button" className="ux u219-tg" data-theme-toggle="" aria-label="Chuyển giao diện Sáng / Tối" aria-pressed="false">
            <svg className="u219-sun" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="currentColor"/><g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1"/></g></svg>
            <svg className="u219-moon" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 9.8A5.6 5.6 0 0 1 6.2 2.5a5.6 5.6 0 1 0 7.3 7.3z" fill="currentColor"/></svg>
          </button>
          <button className="u412-bg" type="button" ref={toggle}
            aria-controls="u412-mobile-nav" aria-expanded={open}
            aria-label={open ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
            onClick={() => setOpen(!open)}><i></i><i></i></button>
        </div>
      </div>
      {/* Lucian UX/UI Prompt #412 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#412 */}
      <nav className="u412-sh" id="u412-mobile-nav" aria-label="Menu di động" inert={!open}>
        <div>
          <ul className="u412-ln">
            {navigation.map(([id, title], index) => (
              <li key={id} style={{ '--i': index } as CSSProperties}>
                <a href={`#${id}`} onClick={() => setOpen(false)}>
                  {title}<svg viewBox="0 0 14 14" aria-hidden="true"><path d="m5.5 3 4 4-4 4"/></svg>
                </a>
              </li>
            ))}
          </ul>
          <div className="u412-mobile-actions">
            <button type="button" className="u412-go u412-go-sec" onClick={() => jumpTo('btn-open-login')} style={{ "--i": "5" } as CSSProperties}>Đăng nhập</button>
            <button type="button" className="u412-go" onClick={() => jumpTo('btn-hero-create')} style={{ "--i": "6" } as CSSProperties}>Tạo xưởng</button>
          </div>
        </div>
      </nav>
      <div className="scroll-cmyk-progress" id="scroll-cmyk-progress" aria-hidden="true"></div>
    </header>
  );
}

function DemoButton({ hero = false }: { hero?: boolean }) {
  const [pending, setPending] = useState(false);

  async function enter() {
    if (pending) return;
    setPending(true);
    try {
      await studio.enterDemo();
    } finally {
      setPending(false);
    }
  }

  const label = pending ? 'Đang mở Xưởng Demo...' : hero ? 'Dùng thử Xưởng Demo ngay' : 'Dùng thử Xưởng Demo';
  if (!hero) return (
    <button type="button" className="btn btn-sm" id="btn-login-demo-quick" onClick={enter} disabled={pending}>{label}</button>
  );
  return (
    <button type="button" className="u002-btn" id="btn-demo-login" onClick={enter} disabled={pending}>
    <span className="u002-fill" aria-hidden="true"></span>
    <span className="u002-txt u002-label">{label}</span>
    <span className="u002-orb" aria-hidden="true">
      <svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6"/></svg>
      <svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6"/></svg>
    </span>
  </button>
  );
}

export function Hero() {
  return (
    <section className="hero-light-band" aria-label="Giới thiệu ChốtMẫu">
      <div className="landing-wrap">
        <section className="landing-hero">
          <div>
            {/* Lucian UX/UI Prompt #419 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#419 */}
            <h1 className="hero-title u419-title" data-enter="" data-delay="45" data-l1="Khóa bản vẽ trước khi cắt máy," data-l2="thu cọc ngay khi khách ký chốt.">
              Khóa bản vẽ trước khi cắt máy, thu cọc ngay khi khách ký chốt.
            </h1>
            <p className="hero-sub" data-enter="" data-delay="90">
              Gửi 1 đường link qua Zalo để khách chạm ảnh hoặc PDF nhiều trang ghim chỗ sửa, ký tay khóa bản in và quét VietQR đặt cọc.
            </p>
            <div className="actions-row" data-enter="" data-delay="135">
              {/* Lucian UX/UI Prompt #002 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#002 */}
              <div className="u002" data-state="idle">
                <span className="u002-glow" aria-hidden="true"></span>
                <div className="u002-mag">
                  <DemoButton hero />
                </div>
              </div>
              <a href="/p/demo-tem-caphe" className="btn">Xem phiếu đã chốt →</a>
            </div>
            <div className="hero-facts-inline" data-enter="" data-delay="135">
              <span>Mở thẳng trên Zalo</span>
              <span>Khóa PIN 4 số</span>
              <span>In Lệnh SX khổ A4</span>
              <a href="#auth-card" id="btn-zalo-support-hero">Zalo hỗ trợ cài mẫu</a>
            </div>
          </div>

          {/* Interactive Live Proof Frame (Figma/Linear App Window) */}
          <aside className="sample-ticket" data-enter="" data-delay="90" aria-label="Mô phỏng phiếu duyệt tương tác">
            <div className="cmyk-bar" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
            <div className="window-chrome">
              <div className="actions-row" style={{ gap: "10px" }}>
                <span className="window-dots" aria-hidden="true"><i></i><i></i><i></i></span>
                <span>chotmau.vn/p/tra-sua-may</span>
              </div>
              <span className="ink-stamp pending" id="hero-ink-stamp">CHỜ DUYỆT</span>
            </div>

            <div className="sample-ticket-body">
              <div className="row-between" style={{ marginBottom: "10px", gap: "8px" }}>
                <div>
                  <div className="kicker-label" style={{ marginBottom: "2px" }}>Bản 2 (2 mặt)</div>
                  <strong className="text-base">Bảng hiệu Alu Trà Sữa Mây (4.5m × 1.8m)</strong>
                </div>
                <div className="actions-row" style={{ flexShrink: "0" }}>
                  <button type="button" className="btn btn-sm" id="hero-toggle-3d" aria-pressed="false" aria-controls="hero-proof-stage" title="Bật/tắt chế độ xem 3D">3D</button>
                </div>
              </div>

              <div className="interactive-proof-bar">
                <span className="text-muted text-xs" id="hero-proof-hint" aria-live="polite">Chạm ghim #1, #2 hoặc bấm lên bảng để ghim thử</span>
                <div className="actions-row">
                  <button type="button" className="btn btn-sm" id="hero-toggle-pins" aria-pressed="false">Ẩn ghim</button>
                  <button type="button" className="btn btn-sm btn-success" id="hero-sign-qr-btn">Ký chốt thử</button>
                </div>
              </div>

              <div id="hero-proof-stage">
                <div className="hero-proof-board" id="hero-proof-board">
                  <canvas className="hero-prepress-canvas" id="hero-prepress-canvas" aria-hidden="true" tabIndex={-1}></canvas>
                  <span className="crop-mark crop-tl" aria-hidden="true"></span>
                  <span className="crop-mark crop-tr" aria-hidden="true"></span>
                  <span className="crop-mark crop-bl" aria-hidden="true"></span>
                  <span className="crop-mark crop-br" aria-hidden="true"></span>
                  <div className="watermark-overlay" id="hero-wm-overlay" aria-hidden="true">
                    <span>MẪU DUYỆT</span><span>MẪU DUYỆT</span><span>MẪU DUYỆT</span>
                    <span>MẪU DUYỆT</span><span>MẪU DUYỆT</span><span>MẪU DUYỆT</span>
                    <span>MẪU DUYỆT</span><span>MẪU DUYỆT</span><span>MẪU DUYỆT</span>
                  </div>
                  <img className="hero-sign-face" id="hero-sign-face" src="/artwork/may-tea.svg" width="1500" height="600" alt="Bảng hiệu Trà Sữa Mây nền xanh trà, biểu tượng mặt trời trên đồi và chữ Mây màu kem" draggable="false" />
                  <button type="button" className="pin-marker draft" data-hero-pin="1" style={{ "--pin-x": "84%", "--pin-y": "28%" } as CSSProperties} aria-label="Xem ghim #1">1</button>
                  <button type="button" className="pin-marker studio" data-hero-pin="2" style={{ "--pin-x": "18%", "--pin-y": "74%" } as CSSProperties} aria-label="Xem ghim #2">2</button>
                </div>
                <div className="hero-3d-wrap" id="hero-3d-wrap" hidden></div>
              </div>

              <div className="hero-proof-popover" id="hero-proof-popover">
                <span id="hero-popover-text"><strong>#1 Chị Lan (Khách):</strong> Sửa số hotline trên mặt tiền và đẩy cỡ chữ tên quán lớn hơn giúp chị.</span>
                <span className="badge badge-changes" id="hero-popover-badge">Đang xử lý</span>
              </div>

              <div className="hero-mini-qr" id="hero-mini-qr" hidden>
                <div className="actions-row" style={{ gap: "10px", flexWrap: "nowrap" }}>
                  <div className="hero-mini-qr-badge" aria-hidden="true">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v7M14 20h3M17 17h3"/>
                    </svg>
                  </div>
                  <div>
                    <div className="text-xs" style={{ fontWeight: "700", color: "var(--cm-mint)" }}>Đã khóa bản V2 &amp; bật VietQR thu cọc</div>
                    <div className="text-xs text-muted mono">MB Bank • 2.600.000đ • CK COC TRA SUA MAY</div>
                  </div>
                </div>
                <span className="badge badge-approved">Sẵn sàng cọc</span>
              </div>

              <div className="hero-spec-bar">
                <span>Chất liệu: <strong>Alu 3mm + Mica 3D</strong> • Tổng: <strong className="mono">5.200.000đ</strong></span>
                <button type="button" className="btn-inline-link text-xs" id="hero-toggle-wm">Watermark: Bật</button>
              </div>
            </div>
          </aside>
        </section>
      </div>
    </section>
  );
}

export function Comparison() {
  return (
    <section className="band-tint" id="so-sanh">
      <div className="landing-wrap">
        <div className="section-head" data-enter="" data-delay="0">
          <h2 className="section-title">Chấm dứt duyệt miệng trên Zalo. <span className="muted">Khóa chứng cứ trước khi xuất kẽm.</span></h2>
        </div>

        <div className="compare-grid">
          <div className="compare-card bad" data-enter="" data-delay="0">
            <div className="row-between" style={{ marginBottom: "10px" }}>
              <strong className="text-base text-danger">Cách cũ: Nhắn tin qua Zalo</strong>
              <span className="badge badge-cancelled">Dễ đền đơn</span>
            </div>
            <ul className="compare-list">
              <li>Tin nhắn trôi mất, khách dặn sửa 3 chỗ nhưng thợ dễ sót 1 chỗ.</li>
              <li>In sai bản V1 cũ rồi khó đối chất vì không có chữ ký chốt bản vẽ.</li>
              <li>Gửi ảnh gốc dễ bị mang sang xưởng khác báo giá lại hoặc quên cọc.</li>
            </ul>
          </div>

          <div className="compare-card good" data-enter="" data-delay="45">
            <div className="row-between" style={{ marginBottom: "10px" }}>
              <strong className="text-base text-success">Cách mới: Phiếu Duyệt ChốtMẫu</strong>
              <span className="badge badge-approved">Khóa bản in</span>
            </div>
            <ul className="compare-list">
              <li>Bản V1 tự khóa ngay khi tải V2, thợ chỉ xuất kẽm đúng bản mới nhất.</li>
              <li>Ghim tọa độ trực tiếp lên ảnh/PDF + đánh dấu 3 cam kết + chữ ký tay.</li>
              <li>Chốt xong tự bật VietQR thu cọc đúng STK xưởng và in Lệnh SX khổ A4.</li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Features() {
  return (
    <section className="section-block" id="tinh-nang">
      <div className="section-head" data-enter="" data-delay="0">
        <h2 className="section-title">Công cụ chuyên biệt cho xưởng in. <span className="muted">Đầy đủ từ tách PDF tới đối soát tiền cọc.</span></h2>
      </div>

          {/* Lucian UX/UI Prompt #414 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#414 */}
          <div className="u414" data-enter="" data-delay="0">
            <div className="u414-pl" role="region" aria-label="Thông báo ChốtMẫu">
              <button className="u414-sp" type="button" tabIndex={-1} aria-label="Hiện thông báo nổi bật"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.2c.4 3.4 2 5 5.4 5.4v.2c-3.4.4-5 2-5.4 5.4h-.2c-.4-3.4-2-5-5.4-5.4v-.2C5.8 6.2 7.4 4.6 7.8 1.2z"/><path d="M13 10.6c.15 1.2.75 1.8 1.95 1.95-1.2.15-1.8.75-1.95 1.95-.15-1.2-.75-1.8-1.95-1.95 1.2-.15 1.8-.75 1.95-1.95z"/></svg></button>
              <div className="u414-bd">
                <div className="u414-msgs">
                  <a className="u414-m is-on" href="#quy-trinh"><span>Tách file PDF tới 20 trang/bản</span><b>Xem quy trình <i aria-hidden="true">→</i></b></a>
                  <a className="u414-m" href="#auth-card"><span>Khóa link bằng PIN 4 số &amp; Watermark</span><b>Bảo mật <i aria-hidden="true">→</i></b></a>
                  <a className="u414-m" href="/p/demo-tem-caphe"><span>Ký chốt xong bật VietQR thu cọc ngay</span><b>Xem mẫu <i aria-hidden="true">→</i></b></a>
                </div>
                <button className="u414-x" type="button" aria-label="Thu gọn thông báo"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3 3 9"/></svg></button>
              </div>
            </div>
          </div>
      <div className="bento-grid">
        <article className="bento-card bento-span-4" data-enter="" data-delay="0">
          <div>
            <div className="bento-kicker">01 • MULTI-PAGE PREPRESS</div>
            <h3 className="bento-title">Tách PDF 20 trang &amp; Ghim tọa độ đa mặt</h3>
            <p className="bento-desc">Tự động tách từng trang catalogue, menu hay file 2 mặt ngay trên trình duyệt. Khách chạm đúng tọa độ cần chỉnh sửa, thợ theo dõi tiến độ từng ghim mà không sót chi tiết.</p>
          </div>
          <div className="u214 u214-t">
            <div className="row-between" style={{ marginBottom: "10px" }}>
              <span className="mono text-xs" style={{ fontWeight: "700" }}>CATALOGUE_V2.PDF • 6/20 TRANG</span>
              <span className="badge badge-pending">2 ghim đang mở</span>
            </div>
            <div className="u214-br" aria-hidden="true">
              <i style={{ "--i": "0", "--h": ".55" } as CSSProperties}></i><i style={{ "--i": "1", "--h": ".92" } as CSSProperties}></i><i style={{ "--i": "2", "--h": ".70" } as CSSProperties}></i><i style={{ "--i": "3", "--h": "1" } as CSSProperties}></i><i style={{ "--i": "4", "--h": ".64" } as CSSProperties}></i><i style={{ "--i": "5", "--h": ".82" } as CSSProperties}></i>
            </div>
          </div>
        </article>

        <article className="bento-card bento-span-2" data-enter="" data-delay="45">
          <div>
            <div className="bento-kicker">02 • BẢO VỆ FILE GỐC</div>
            <h3 className="bento-title">Khóa PIN 4 số &amp; Watermark</h3>
            <p className="bento-desc">Chống tải trộm maket mang đi nơi khác báo giá; chặn truy cập URL ảnh trực tiếp từ máy chủ.</p>
          </div>
          <div className="u214 u214-t">
            <div className="row-between">
              <div className="u214-sh" aria-hidden="true">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
              </div>
              <span className="mono" style={{ fontSize: "16px", fontWeight: "800", letterSpacing: "0.28em" }}>••••</span>
            </div>
          </div>
        </article>

        <article className="bento-card bento-span-2" data-enter="" data-delay="0">
          <div>
            <div className="bento-kicker">03 • THU CỌC TỨC THÌ</div>
            <h3 className="bento-title">VietQR Tự Động</h3>
            <p className="bento-desc">Khách ký xong là hiện ngay mã VietQR điền sẵn số tiền cọc &amp; nội dung đối soát.</p>
          </div>
          <div className="bento-mini row-between">
            <span className="mono" style={{ fontWeight: "700" }}>MB • 2.600.000đ</span>
            <span className="badge badge-approved">Tự điền STK</span>
          </div>
        </article>

        <article className="bento-card bento-span-2" data-enter="" data-delay="45">
          <div>
            <div className="bento-kicker">04 • PHÂN QUYỀN 3 VAI TRÒ</div>
            <h3 className="bento-title">Chủ / Kế toán / Thợ</h3>
            <p className="bento-desc">Tài khoản Thợ bị ẩn hoàn toàn giá tiền từ API; Kế toán xem giá và xác nhận tiền cọc.</p>
          </div>
          <div className="u214 u214-t">
            <div className="row-between">
              <div className="u214-av" aria-hidden="true"><i></i><i></i><i></i></div>
              <span className="text-xs" style={{ fontWeight: "700" }}>Owner • Kế toán • Thợ</span>
            </div>
          </div>
        </article>

        <article className="bento-card bento-span-2" data-enter="" data-delay="90">
          <div>
            <div className="bento-kicker">05 • XƯỞNG SẢN XUẤT</div>
            <h3 className="bento-title">Xuất Lệnh SX Khổ A4</h3>
            <p className="bento-desc">In bản A4 sạch nét kèm chữ ký khách, quy cách vật liệu, ghi chú thợ &amp; dấu xác nhận.</p>
          </div>
          <div className="bento-mini row-between">
            <span className="mono" style={{ fontWeight: "700" }}>A4 WORK ORDER</span>
            <span className="badge badge-locked">Print Ready</span>
          </div>
        </article>
      </div>
    </section>
  );
}

export function Workflow() {
  return (
    <section className="section-block" id="quy-trinh">
      <div className="section-head" data-enter="" data-delay="0">
        <h2 className="section-title">Quy trình 3 bước khép kín. <span className="muted">Từ file PDF đến chuyển khoản cọc trong 1 đường link.</span></h2>
      </div>

      <div className="workflow-diagram" id="workflow-diagram" aria-hidden="true">
        <svg viewBox="0 0 920 112" fill="none">
          <path d="M196 56 H372" stroke="#cbd5e1" strokeWidth="2"/>
          <path className="flow-draw-line" pathLength="1" d="M196 56 H372" stroke="#0F62FE" strokeWidth="2.5" strokeLinecap="round"/>
          <path className="flow-signal" d="M196 56 H372" stroke="#60A5FA" strokeWidth="2" strokeLinecap="round"/>
          <path d="M548 56 H724" stroke="#cbd5e1" strokeWidth="2"/>
          <path className="flow-draw-line" pathLength="1" d="M548 56 H724" stroke="#059669" strokeWidth="2.5" strokeLinecap="round"/>
          <path className="flow-signal" d="M548 56 H724" stroke="#34D399" strokeWidth="2" strokeLinecap="round"/>
          <g className="workflow-node" data-step-index="0">
            <rect x="20" y="20" width="176" height="72" rx="10" fill="#f8fafc" stroke="#cbd5e1"/>
            <text x="108" y="50" textAnchor="middle" fill="#09090b" fontSize="14" fontWeight="700" fontFamily="sans-serif">1. Up PDF / Maket</text>
            <text x="108" y="72" textAnchor="middle" fill="#52525b" fontSize="12" fontFamily="sans-serif">Tách tối đa 20 trang + PIN</text>
          </g>
          <g className="workflow-node" data-step-index="1">
            <rect x="372" y="20" width="176" height="72" rx="10" fill="#eff6ff" stroke="#93c5fd"/>
            <text x="460" y="50" textAnchor="middle" fill="#0F62FE" fontSize="14" fontWeight="700" fontFamily="sans-serif">2. Ghim sửa trực tiếp</text>
            <text x="460" y="72" textAnchor="middle" fill="#52525b" fontSize="12" fontFamily="sans-serif">Khách chạm ảnh qua Zalo</text>
          </g>
          <g className="workflow-node" data-step-index="2">
            <rect x="724" y="20" width="176" height="72" rx="10" fill="#ecfdf5" stroke="#6ee7b7"/>
            <text x="812" y="50" textAnchor="middle" fill="#059669" fontSize="14" fontWeight="700" fontFamily="sans-serif">3. Ký chốt &amp; VietQR</text>
            <text x="812" y="72" textAnchor="middle" fill="#047857" fontSize="12" fontFamily="sans-serif">In A4 &amp; nhận cọc ngay</text>
          </g>
        </svg>
      </div>

      <div className="steps-grid">
        <article className="step-card" data-step-index="0" data-enter="" data-delay="0">
          <div className="step-num mono">01 • LÊN PHIẾU</div>
          <h3 style={{ margin: "0 0 8px", fontSize: "17px" }}>Up ảnh 2 mặt hoặc tách PDF tới 20 trang</h3>
          <p className="text-muted" style={{ margin: "0" }}>Tạo phiếu trong 30 giây, phủ chữ đóng dấu bảo vệ và đặt mã PIN 4 số cho mẫu độc quyền.</p>
        </article>

        <article className="step-card" data-step-index="1" data-enter="" data-delay="45">
          <div className="step-num mono">02 • CHẠM ẢNH GÓP Ý</div>
          <h3 style={{ margin: "0 0 8px", fontSize: "17px" }}>Gửi link Zalo để khách chấm đúng chỗ sửa</h3>
          <p className="text-muted" style={{ margin: "0" }}>Khách mở trên điện thoại không cần tài khoản, chạm đúng tọa độ ảnh để ghi chú và phản hồi.</p>
        </article>

        <article className="step-card" data-step-index="2" data-enter="" data-delay="90">
          <div className="step-num mono">03 • KÝ CHỐT &amp; CỌC</div>
          <h3 style={{ margin: "0 0 8px", fontSize: "17px" }}>Chốt lệnh A4 và bật mã VietQR tự động</h3>
          <p className="text-muted" style={{ margin: "0" }}>Khách tick 3 cam kết và ký tay để khóa bản V2, hệ thống bật ngay mã VietQR chuyển khoản đúng STK xưởng.</p>
        </article>
      </div>
    </section>
  );
}

export function WorkshopAccess() {
  const auth = useContext(AuthContext)!;
  const [pending, setPending] = useState<AuthTab | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>, mode: AuthTab) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    setPending(mode);
    try {
      await studio[mode](values);
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="section-block" id="auth-card">
      <div className="auth-section-grid">
        <div className="security-cards">
          <div className="section-head" data-enter="" data-delay="0" style={{ marginBottom: "var(--space-4)" }}>
            <h2 className="section-title">Bảo mật file gốc. <span className="muted">Tách quyền Chủ xưởng, Kế toán &amp; Thợ.</span></h2>
          </div>
          <div className="security-item" data-enter="" data-delay="0">
            <div className="security-icon-box" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
            </div>
            <div>
              <strong>Khóa URL ảnh gốc trên máy chủ</strong>
              <div className="text-sm text-muted">Chỉ tải được qua phiên xưởng hoặc token hợp lệ, chống lộ thư mục ảnh.</div>
            </div>
          </div>
          <div className="security-item" data-enter="" data-delay="45">
            <div className="security-icon-box" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
            </div>
            <div>
              <strong>Mã PIN 4 số &amp; Watermark bảo vệ</strong>
              <div className="text-sm text-muted">Chưa cọc vẫn giữ watermark ngay cả khi in PDF; khóa link bằng PIN tùy chọn.</div>
            </div>
          </div>
          <div className="security-item" data-enter="" data-delay="90">
            <div className="security-icon-box" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            </div>
            <div>
              <strong>Tách quyền Chủ xưởng, Kế toán &amp; Thợ</strong>
              <div className="text-sm text-muted">Thợ (staff) bị ẩn giá tiền &amp; STK; Kế toán (accountant) xem giá và xác nhận cọc.</div>
            </div>
          </div>
          <div className="auth-flow-preview" data-enter="" data-delay="90">
            <span className="badge badge-pending">Đang duyệt</span>
            <span aria-hidden="true">→</span>
            <span className="badge badge-approved">Đã ký tay</span>
            <span aria-hidden="true">→</span>
            <span className="badge badge-approved">Đã cọc VietQR</span>
          </div>
        </div>

        <div className="auth-shell">
          <div className="panel panel-ticket">
            <div className="cmyk-bar" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
            <div className="panel-header">
              <span className="panel-title">Cổng Quản Lý Xưởng</span>
            </div>
            <div className="panel-body">
              <div className="tabs" style={{ marginBottom: "14px" }}>
                <button type="button" className={auth.tab === "register" ? "tab-btn active" : "tab-btn"} data-auth-tab="register" onClick={() => auth.select("register")} aria-pressed={auth.tab === "register"}>Tạo xưởng mới (Miễn phí)</button>
                <button type="button" className={auth.tab === "login" ? "tab-btn active" : "tab-btn"} data-auth-tab="login" onClick={() => auth.select("login")} aria-pressed={auth.tab === "login"}>Đăng nhập</button>
              </div>

              <form id="form-register" onSubmit={event => submit(event, "register")} style={{ display: auth.tab === "register" ? "block" : "none" }}>
                <div className="field">
                  <label htmlFor="reg-name">Tên xưởng / Công ty *</label>
                  <input className="input" id="reg-name" name="name" required placeholder="VD: Quảng Cáo Thành Phát" autoComplete="organization" />
                </div>
                <div className="field">
                  <label htmlFor="reg-phone">Số Zalo / SĐT chủ xưởng *</label>
                  <input className="input" id="reg-phone" name="phone" required placeholder="09xx xxx xxx" autoComplete="tel" />
                </div>
                <div className="field">
                  <label htmlFor="reg-email">Email chủ xưởng (tùy chọn)</label>
                  <input className="input" id="reg-email" name="email" type="email" placeholder="Để trống nếu đăng ký bằng Số Zalo" autoComplete="email" />
                </div>
                <div className="field">
                  <label htmlFor="reg-password">Mật khẩu (tối thiểu 6 ký tự) *</label>
                  <div className="pass-wrap">
                    <input className="input" id="reg-password" name="password" type="password" minLength={6} required placeholder="Tối thiểu 6 ký tự" autoComplete="new-password" />
                    <button type="button" className="pass-toggle" data-toggle-pass="reg-password">Hiện</button>
                  </div>
                </div>
                <button type="submit" className="btn btn-accent btn-block" id="btn-submit-register" disabled={pending !== null}>{pending === "register" ? "Đang tạo xưởng..." : "Tạo không gian Xưởng riêng"}</button>
              </form>

              <form id="form-login" onSubmit={event => submit(event, "login")} style={{ display: auth.tab === "login" ? "block" : "none" }}>
                <div className="field">
                  <label htmlFor="login-email">Số Zalo / SĐT hoặc Email *</label>
                  <input className="input" id="login-email" name="identifier" type="text" required placeholder="09xx xxx xxx hoặc xuong@gmail.com" autoComplete="username" />
                </div>
                <div className="field">
                  <label htmlFor="login-password">Mật khẩu *</label>
                  <div className="pass-wrap">
                    <input className="input" id="login-password" name="password" type="password" required placeholder="Nhập mật khẩu" autoComplete="current-password" />
                    <button type="button" className="pass-toggle" data-toggle-pass="login-password">Hiện</button>
                  </div>
                </div>
                <button type="submit" className="btn btn-primary btn-block" id="btn-submit-login" disabled={pending !== null}>{pending === "login" ? "Đang đăng nhập..." : "Đăng nhập vào Xưởng"}</button>
                <div className="callout callout-info text-xs" style={{ marginTop: "12px", textAlign: "center" }}>
                  Muốn xem thử ngay? Bấm <DemoButton /> để vào ngay không cần mật khẩu.
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const prices = {
    '1m': {
      price: '99.000đ',
      unit: ' / tháng',
      note: 'Thanh toán linh hoạt từng tháng (hoặc chỉ 74k/tháng khi trả 1 năm)',
    },
    '6m': {
      price: '83.000đ',
      unit: ' / tháng (trả 499k / 6 tháng)',
      note: 'Tiết kiệm 16% — tặng đủ tính năng nhân viên & lưu trữ dài hạn',
    },
    '1y': {
      price: '74.000đ',
      unit: ' / tháng (trả 890k / năm)',
      note: 'Tiết kiệm 25% (~2.400đ/ngày) — rẻ hơn rất nhiều so với 1 lần đền in sai',
    },
} as const;

export function Pricing() {
  const [term, setTerm] = useState<keyof typeof prices>('1m');
  const price = prices[term];
  const auth = useContext(AuthContext)!;
  return (
    <section className="section-block" id="bang-gia">
      <div className="section-head" data-enter="" data-delay="0">
        <h2 className="section-title">Chi phí minh bạch. <span className="muted">Rẻ hơn một lần đền sai một chữ trên tấm bạt.</span></h2>
        <p className="section-sub">Bắt đầu miễn phí không cần thẻ, nâng cấp Gói Pro khi xưởng chạy đơn đều.</p>
        <div className="tabs" id="landing-price-tabs" style={{ maxWidth: "440px", margin: "16px 0 0" }}>
          <button type="button" className={term === "1m" ? "tab-btn active" : "tab-btn"} data-lp-term="1m" aria-pressed={term === "1m"} onClick={() => setTerm("1m")}>Theo tháng</button>
          <button type="button" className={term === "6m" ? "tab-btn active" : "tab-btn"} data-lp-term="6m" aria-pressed={term === "6m"} onClick={() => setTerm("6m")}>6 tháng (-16%)</button>
          <button type="button" className={term === "1y" ? "tab-btn active" : "tab-btn"} data-lp-term="1y" aria-pressed={term === "1y"} onClick={() => setTerm("1y")}>1 năm (-25%)</button>
        </div>
      </div>
      <div className="pricing-grid">
        <div className="pricing-card" data-enter="" data-delay="0">
          <div className="row-between">
            <strong className="text-base">Gói Dùng Thử</strong>
            <span className="badge badge-locked">Khởi đầu</span>
          </div>
          <div className="pricing-price mono">0đ</div>
          <div className="text-sm text-muted">Trải nghiệm trọn vẹn quy trình duyệt mẫu &amp; ký chốt</div>
          <ul className="pricing-features">
            <li>Tối đa <strong>5 đơn duyệt hiệu lực</strong> (không tính đơn đã hủy)</li>
            <li>Tách PDF &amp; ảnh nhiều mặt tới 20 trang mỗi bản</li>
            <li>Đầy đủ chữ ký tay, khóa PIN 4 số, VietQR cọc &amp; in Lệnh A4</li>
          </ul>
          <button type="button" className="btn btn-block" id="btn-pricing-free" onClick={() => auth.jump("register")}>Tạo xưởng dùng thử miễn phí</button>
        </div>

        <div className="pricing-card featured" data-enter="" data-delay="45">
          <div className="row-between">
            <strong className="text-base text-primary">Gói Xưởng Pro</strong>
            <span className="badge badge-approved">Cho xưởng chạy đơn đều</span>
          </div>
          <div className="pricing-price mono text-primary">
            <span id="lp-pro-price" key={term} className="is-swapping">{price.price}</span><span className="text-sm text-muted" id="lp-pro-unit">{price.unit}</span>
          </div>
          <div className="text-sm text-muted" id="lp-pro-note">{price.note}</div>
          <ul className="pricing-features">
            <li><strong>Không giới hạn</strong> số lượng đơn duyệt &amp; phiên bản sửa</li>
            <li>Cấp tới <strong>20 tài khoản thợ / kế toán</strong> tách quyền rõ ràng</li>
            <li>Lưu trữ chứng cứ chữ ký, nhật ký đối soát &amp; hỗ trợ Zalo 15 phút</li>
          </ul>
          <button type="button" className="btn btn-primary btn-block" id="btn-pricing-pro" onClick={() => auth.jump("register")}>Đăng ký xưởng &amp; dùng ngay</button>
        </div>
      </div>
    </section>
  );
}

const questions = [
  {
    question: "Khách lớn tuổi chỉ quen dùng Zalo có xem và ký được không?",
    answer: "Được. Bạn gửi 1 đường link thẳng vào Zalo. Khách bấm mở trên trình duyệt điện thoại, chạm đúng vị trí trên ảnh để ghi chú, tick 3 ô và ký bằng ngón tay mà không cần tạo tài khoản hay cài app.",
  },
  {
    question: "File thiết kế gốc của xưởng có bị lộ hay tải trộm mang đi in chỗ khác không?",
    answer: "Mọi file ảnh được khóa thư mục trên máy chủ, không lộ URL công khai. Khi bật chế độ bảo vệ, hệ thống phủ chữ WATERMARK và cho phép khóa link bằng mã PIN 4 số riêng từng đơn.",
  },
  {
    question: "Thợ thiết kế có xem được giá tiền hoặc xóa đơn hay đổi STK không?",
    answer: "Không. Tài khoản thợ (staff) bị ẩn hoàn toàn giá trị đơn hàng từ API lẫn giao diện, chỉ tạo và sửa bản vẽ; riêng Kế toán (accountant) xem được giá để xác nhận tiền cọc và tất toán.",
  },
  {
    question: "Dùng hết 5 đơn miễn phí thì các đơn đã ký chốt trước đó có bị mất không?",
    answer: "Không mất. Toàn bộ đơn cũ, chữ ký xác nhận và file đối soát vẫn mở xem và in Lệnh SX A4 bình thường; bạn chỉ cần nâng cấp Gói Pro để tạo thêm đơn mới không giới hạn.",
  },
];

export function FAQ() {
  const [active, setActive] = useState<number | null>(0);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);

  function moveFocus(event: KeyboardEvent, index: number) {
    const count = questions.length;
    let next: number;
    switch (event.key) {
      case 'ArrowDown': next = (index + 1) % count; break;
      case 'ArrowUp': next = (index - 1 + count) % count; break;
      case 'Home': next = 0; break;
      case 'End': next = count - 1; break;
      default: return;
    }
    event.preventDefault();
    buttons.current[next]?.focus();
  }

  return (
    <section className="section-block" id="hoi-dap">
      <div className="section-head" data-enter="" data-delay="0">
        <h2 className="section-title">Câu hỏi thường gặp. <span className="muted">Từ chủ xưởng in và thi công bảng hiệu.</span></h2>
      </div>
      {/* Lucian UX/UI Prompt #424 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#424 */}
      <div className="ux u424" data-u424="" data-enter="" data-delay="45">
        <ul className="u424-ls">
          {questions.map(({ question, answer }, index) => (
            <li key={question} className={active === index ? 'u424-it open' : 'u424-it'}>
              <button type="button" className="u424-q" id={`faq-question-${index}`}
                aria-expanded={active === index} aria-controls={`faq-answer-${index}`}
                ref={button => { buttons.current[index] = button; }}
                onKeyDown={event => moveFocus(event, index)}
                onClick={() => setActive(active === index ? null : index)}>
                <span>{question}</span><i className="u424-pm" aria-hidden="true" />
              </button>
              <div className="u424-a" id={`faq-answer-${index}`}
                aria-labelledby={`faq-question-${index}`} inert={active !== index}>
                <div><p>{answer}</p></div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function Footer() {
  const auth = useContext(AuthContext)!;
  return (
    <footer className="site-footer closing">
      <div className="site-footer-inner">
        <div className="closing-cta-row">
          <div>
            <div className="brand-title" style={{ fontSize: "20px" }}>Đưa xưởng của bạn lên ChốtMẫu trong 30 giây</div>
            <div className="text-muted">Tạo miễn phí tối đa 5 đơn đầu tiên, không cần thẻ ngân hàng.</div>
          </div>
          <div className="actions-row">
            <a href="#auth-card" className="btn" id="btn-zalo-support-footer">Hỗ trợ Zalo 1-1</a>
            <button type="button" className="btn btn-accent" id="btn-footer-create" onClick={() => auth.jump("register")}>Tạo xưởng miễn phí</button>
          </div>
        </div>
        <div className="row-between">
          <div><strong>ChốtMẫu</strong> — Nền tảng Phiếu Duyệt Mẫu &amp; Lệnh Sản Xuất dành cho xưởng in Việt Nam.</div>
          <div className="actions-row">
            <a href="/p/demo-tra-sua-may">Phiếu đang sửa</a>
            <span aria-hidden="true">|</span>
            <a href="/p/demo-tem-caphe">Phiếu đã chốt + VietQR</a>
            <span aria-hidden="true">|</span>
            <a href="#auth-card">Tạo xưởng</a>
          </div>
        </div>
      </div>
    </footer>
  );
}

export function Landing() {
  const [tab, select] = useState<AuthTab>('register');
  function jump(next: AuthTab) {
    select(next);
    document.getElementById('auth-card')?.scrollIntoView({ block: 'center' });
    window.setTimeout(() => document.getElementById(next === 'login' ? 'login-email' : 'reg-name')?.focus(), 180);
  }

  return (
    <AuthContext.Provider value={{ tab, select, jump }}>
    <div id="auth-view">
      <LandingHeader />
      <main id="main-content">
        <Hero />
        <Comparison />
        <div className="landing-wrap">
          <Features />
          <Workflow />
          <WorkshopAccess />
          <Pricing />
          <FAQ />
        </div>
      </main>
      <Footer />
    </div>
    </AuthContext.Provider>
  );
}
