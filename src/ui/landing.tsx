import { Challenge } from './turnstile';
import { apiFetch } from './common.ts';
import { HeroTitle, MagneticDemo } from './landing-interactions.tsx';
import { HeroProof } from '../studio/hero-proof.tsx';
import { PasswordField } from '../studio/dialogs.tsx';
import { ThemeToggle, SegmentedTabs } from './interactions.tsx';
import * as studio from '../studio/studio.tsx';
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react';

const navigation = [
  ['so-sanh', 'So sánh'],
  ['tinh-nang', 'Tính năng'],
  ['quy-trinh', 'Quy trình'],
  ['bang-gia', 'Bảng giá'],
  ['hoi-dap', 'Hỏi đáp'],
];

const SupportContext = createContext('');

function SupportLink({ id, className, children }: { id: string, className?: string, children: React.ReactNode }) {
  const url = useContext(SupportContext);
  return <a href={url || '#auth-card'} id={id} className={className} target={url ? '_blank' : undefined} rel={url ? 'noopener noreferrer' : undefined}>{children}</a>;
}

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
          <ThemeToggle />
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
  const [challengeRound, setChallengeRound] = useState(0);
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
    <button type="button" className="btn btn-sm" id="btn-login-demo-quick" onClick={enter} disabled={pending} aria-busy={pending}>{label}</button>
  );
  return (
    <button type="button" className="u002-btn" id="btn-demo-login" onClick={enter} disabled={pending} aria-busy={pending}>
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
  const auth = useContext(AuthContext)!;
  return (
    <section className="hero-light-band" aria-label="Giới thiệu ChốtMẫu">
      <div className="landing-wrap">
        <div className="landing-hero">
          <div className="hero-copy-col">
            <div className="hero-kicker">Cổng duyệt maket &amp; lệnh sản xuất cho xưởng in</div>
            {/* Lucian UX/UI Prompt #419 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#419 */}
            <HeroTitle />
            <p className="hero-sub" data-enter="" data-delay="90">
              Gửi 1 đường link qua Zalo để khách chạm ảnh hoặc PDF nhiều trang ghim chỗ sửa, ký tay khóa bản in và quét VietQR đặt cọc.
            </p>
            <div className="hero-cta-row" data-enter="" data-delay="115">
              <button type="button" className="btn btn-primary" id="btn-hero-start" onClick={() => auth.jump("register")}>
                Tạo xưởng miễn phí
              </button>
              <a className="btn" href="#demo">Xem phiếu mẫu thực tế ↓</a>
            </div>
            <div className="hero-facts-inline" data-enter="" data-delay="135">
              <span>Mở thẳng trên Zalo</span>
              <span>Khóa PIN 4 số</span>
              <span>In Lệnh SX khổ A4</span>
              <SupportLink id="btn-zalo-support-hero" className="hero-support-link">Zalo hỗ trợ cài mẫu →</SupportLink>
            </div>
          </div>

          <div className="hero-preview-card" data-enter="" data-delay="90">
            <div className="hero-preview-head">
              <span className="hero-preview-title">Phiếu duyệt · Bảng hiệu Tiệm hoa Mộc Miên</span>
              <span className="badge badge-approved">Bản 2 · Đã khóa Bản 1</span>
            </div>
            <div className="hero-preview-stage">
              <img src="/artwork/moc-mien-v2.svg" alt="Mẫu bảng hiệu Tiệm hoa Mộc Miên trên bàn duyệt ChốtMẫu" width="640" height="320" fetchPriority="high" />
            </div>
            <div className="hero-preview-foot">
              <span className="text-xs text-muted">2 mặt bản vẽ · Chữ ký tay + VietQR cọc 1.500.000đ</span>
              <a href="#demo" className="hero-preview-link">Chạm ghim &amp; xoay 3D thử ↓</a>
            </div>
          </div>
        </div>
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

      <div className="bento-grid">
        <article className="bento-card bento-span-4" data-enter="" data-delay="0">
          <div>
            <div className="bento-kicker">01 · Dàn trang &amp; PDF</div>
            <h3 className="bento-title">Tách PDF 20 trang &amp; Ghim tọa độ đa mặt</h3>
            <p className="bento-desc">Tự động tách từng trang catalogue, menu hay file 2 mặt ngay trên trình duyệt. Khách chạm đúng tọa độ cần chỉnh sửa, thợ theo dõi tiến độ từng ghim mà không sót chi tiết.</p>
          </div>
          <div className="u214 u214-t">
            <div className="row-between" style={{ marginBottom: "10px" }}>
              <span className="mono text-xs" style={{ fontWeight: "700" }}>Catalogue_V2.pdf · 6/20 trang</span>
              <span className="badge badge-pending">2 ghim đang mở</span>
            </div>
            <div className="u214-br" aria-hidden="true">
              <i style={{ "--i": "0", "--h": ".55" } as CSSProperties}></i><i style={{ "--i": "1", "--h": ".92" } as CSSProperties}></i><i style={{ "--i": "2", "--h": ".70" } as CSSProperties}></i><i style={{ "--i": "3", "--h": "1" } as CSSProperties}></i><i style={{ "--i": "4", "--h": ".64" } as CSSProperties}></i><i style={{ "--i": "5", "--h": ".82" } as CSSProperties}></i>
            </div>
          </div>
        </article>

        <article className="bento-card bento-span-2" data-enter="" data-delay="45">
          <div>
            <div className="bento-kicker">02 · Bảo vệ file gốc</div>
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
            <div className="bento-kicker">03 · Thu cọc VietQR</div>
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
            <div className="bento-kicker">04 · Phân quyền 3 vai trò</div>
            <h3 className="bento-title">Chủ / Kế toán / Thợ</h3>
            <p className="bento-desc">Tài khoản Thợ bị ẩn hoàn toàn giá tiền từ API; Kế toán xem giá và xác nhận tiền cọc.</p>
          </div>
          <div className="u214 u214-t">
            <div className="row-between">
              <div className="u214-av" aria-hidden="true"><i></i><i></i><i></i></div>
              <span className="text-xs" style={{ fontWeight: "700" }}>Chủ xưởng · Kế toán · Thợ</span>
            </div>
          </div>
        </article>

        <article className="bento-card bento-span-2" data-enter="" data-delay="90">
          <div>
            <div className="bento-kicker">05 · Lệnh sản xuất</div>
            <h3 className="bento-title">Xuất Lệnh SX Khổ A4</h3>
            <p className="bento-desc">In bản A4 sạch nét kèm chữ ký khách, quy cách vật liệu, ghi chú thợ &amp; dấu xác nhận.</p>
          </div>
          <div className="bento-mini row-between">
            <span className="mono" style={{ fontWeight: "700" }}>Lệnh in khổ A4</span>
            <span className="badge badge-locked">Sẵn sàng in</span>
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
          <path d="M236 56 H350" stroke="#cbd5e1" strokeWidth="2"/>
          <path className="flow-draw-line" pathLength="1" d="M236 56 H350" stroke="#0F62FE" strokeWidth="2.5" strokeLinecap="round"/>
          <path className="flow-signal" d="M236 56 H350" stroke="#60A5FA" strokeWidth="2" strokeLinecap="round"/>
          <path d="M570 56 H684" stroke="#cbd5e1" strokeWidth="2"/>
          <path className="flow-draw-line" pathLength="1" d="M570 56 H684" stroke="#059669" strokeWidth="2.5" strokeLinecap="round"/>
          <path className="flow-signal" d="M570 56 H684" stroke="#34D399" strokeWidth="2" strokeLinecap="round"/>
          <g className="workflow-node" data-step-index="0">
            <rect x="16" y="20" width="220" height="72" rx="10" fill="#f8fafc" stroke="#cbd5e1"/>
            <text x="126" y="50" textAnchor="middle" fill="#09090b" fontSize="14" fontWeight="700" fontFamily="sans-serif">1. Tải PDF / Maket</text>
            <text x="126" y="72" textAnchor="middle" fill="#52525b" fontSize="12" fontFamily="sans-serif">Tách tới 20 trang + PIN</text>
          </g>
          <g className="workflow-node" data-step-index="1">
            <rect x="350" y="20" width="220" height="72" rx="10" fill="#eff6ff" stroke="#93c5fd"/>
            <text x="460" y="50" textAnchor="middle" fill="#0F62FE" fontSize="14" fontWeight="700" fontFamily="sans-serif">2. Ghim sửa trực tiếp</text>
            <text x="460" y="72" textAnchor="middle" fill="#52525b" fontSize="12" fontFamily="sans-serif">Khách chạm ảnh qua Zalo</text>
          </g>
          <g className="workflow-node" data-step-index="2">
            <rect x="684" y="20" width="220" height="72" rx="10" fill="#ecfdf5" stroke="#6ee7b7"/>
            <text x="794" y="50" textAnchor="middle" fill="#059669" fontSize="14" fontWeight="700" fontFamily="sans-serif">3. Ký chốt &amp; VietQR</text>
            <text x="794" y="72" textAnchor="middle" fill="#047857" fontSize="12" fontFamily="sans-serif">In A4 &amp; nhận cọc ngay</text>
          </g>
        </svg>
      </div>

      <div className="steps-grid">
        <article className="step-card" data-step-index="0" data-enter="" data-delay="0">
          <div className="step-num mono">Bước 1 · Lên phiếu</div>
          <h3 style={{ margin: "0 0 8px", fontSize: "17px" }}>Up ảnh 2 mặt hoặc tách PDF tới 20 trang</h3>
          <p className="text-muted" style={{ margin: "0" }}>Tạo phiếu trong 30 giây, phủ chữ đóng dấu bảo vệ và đặt mã PIN 4 số cho mẫu độc quyền.</p>
        </article>

        <article className="step-card" data-step-index="1" data-enter="" data-delay="45">
          <div className="step-num mono">Bước 2 · Chạm ảnh góp ý</div>
          <h3 style={{ margin: "0 0 8px", fontSize: "17px" }}>Gửi link Zalo để khách chấm đúng chỗ sửa</h3>
          <p className="text-muted" style={{ margin: "0" }}>Khách mở trên điện thoại không cần tài khoản, chạm đúng tọa độ ảnh để ghi chú và phản hồi.</p>
        </article>

        <article className="step-card" data-step-index="2" data-enter="" data-delay="90">
          <div className="step-num mono">Bước 3 · Ký chốt &amp; đặt cọc</div>
          <h3 style={{ margin: "0 0 8px", fontSize: "17px" }}>Chốt lệnh A4 và bật mã VietQR tự động</h3>
          <p className="text-muted" style={{ margin: "0" }}>Khách tick 3 cam kết và ký tay để khóa bản V2, hệ thống bật ngay mã VietQR chuyển khoản đúng STK xưởng.</p>
        </article>
      </div>
    </section>
  );
}

export function WorkshopAccess() {
  const auth = useContext(AuthContext)!;
  const [challengeRound, setChallengeRound] = useState(0);
  const [pending, setPending] = useState<AuthTab | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>, mode: AuthTab) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    setPending(mode);
    try {
      await studio[mode](values);
    } finally {
      setChallengeRound(n => n + 1);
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
            <div className="panel-header">
              <span className="panel-title">Cổng Quản Lý Xưởng</span>
            </div>
            <div className="panel-body">
              <SegmentedTabs style={{ marginBottom: "14px" }}>
                <button type="button" className={auth.tab === "register" ? "tab-btn active" : "tab-btn"} data-auth-tab="register" onClick={() => auth.select("register")} aria-pressed={auth.tab === "register"}>Tạo xưởng mới (Miễn phí)</button>
                <button type="button" className={auth.tab === "login" ? "tab-btn active" : "tab-btn"} data-auth-tab="login" onClick={() => auth.select("login")} aria-pressed={auth.tab === "login"}>Đăng nhập</button>
              </SegmentedTabs>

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
                  <PasswordField className="input" id="reg-password" name="password" minLength={6} required placeholder="Tối thiểu 6 ký tự" autoComplete="new-password"  />
                </div>
                {auth.tab === "register" && <Challenge key={challengeRound} action="register" />}
                <button type="submit" className="btn btn-accent btn-block" aria-busy={pending === "register"} id="btn-submit-register" disabled={pending !== null}>{pending === "register" ? "Đang tạo xưởng..." : "Tạo không gian Xưởng riêng"}</button>
              </form>

              <form id="form-login" onSubmit={event => submit(event, "login")} style={{ display: auth.tab === "login" ? "block" : "none" }}>
                <div className="field">
                  <label htmlFor="login-email">Số Zalo / SĐT hoặc Email *</label>
                  <input className="input" id="login-email" name="identifier" type="text" required placeholder="09xx xxx xxx hoặc xuong@gmail.com" autoComplete="username" />
                </div>
                <div className="field">
                  <label htmlFor="login-password">Mật khẩu *</label>
                  <PasswordField className="input" id="login-password" name="password" required placeholder="Nhập mật khẩu" autoComplete="current-password"  />
                </div>
                {auth.tab === "login" && <Challenge key={challengeRound} action="login" />}
                <button type="submit" className="btn btn-primary btn-block" aria-busy={pending === "login"} id="btn-submit-login" disabled={pending !== null}>{pending === "login" ? "Đang đăng nhập..." : "Đăng nhập vào Xưởng"}</button>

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
        <SegmentedTabs id="landing-price-tabs" style={{ maxWidth: "440px", margin: "16px 0 0" }}>
          <button type="button" className={term === "1m" ? "tab-btn active" : "tab-btn"} data-lp-term="1m" aria-pressed={term === "1m"} onClick={() => setTerm("1m")}>Theo tháng</button>
          <button type="button" className={term === "6m" ? "tab-btn active" : "tab-btn"} data-lp-term="6m" aria-pressed={term === "6m"} onClick={() => setTerm("6m")}>6 tháng (-16%)</button>
          <button type="button" className={term === "1y" ? "tab-btn active" : "tab-btn"} data-lp-term="1y" aria-pressed={term === "1y"} onClick={() => setTerm("1y")}>1 năm (-25%)</button>
        </SegmentedTabs>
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
            <SupportLink className="btn" id="btn-zalo-support-footer">Hỗ trợ Zalo 1-1</SupportLink>
            <button type="button" className="btn btn-accent" id="btn-footer-create" onClick={() => auth.jump("register")}>Tạo xưởng miễn phí</button>
          </div>
        </div>
        <div className="row-between">
          <div><strong>ChốtMẫu</strong> — Nền tảng Phiếu Duyệt Mẫu &amp; Lệnh Sản Xuất dành cho xưởng in Việt Nam.</div>
          <div className="actions-row">
            <a href="#auth-card">Tạo xưởng</a>
          </div>
        </div>
      </div>
    </footer>
  );
}

export function Landing() {
  const studioVisible = studio.useWorkspaceVisible();
  studio.useLandingStage();
  const [supportUrl, setSupportUrl] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    apiFetch<{billing?: {support_phone?: string}; support_phone?: string}>('/api/billing/info', {signal: controller.signal}).then(info => {
      const digits = String(info?.billing?.support_phone || info?.support_phone || '').replace(/\D/g, '');
      if (digits) setSupportUrl('https://zalo.me/' + digits);
    }).catch(() => {});
    return () => controller.abort();
  }, []);
  const [tab, select] = useState<AuthTab>('register');
  function jump(next: AuthTab) {
    select(next);
    document.getElementById('auth-card')?.scrollIntoView({ block: 'center' });
    window.setTimeout(() => document.getElementById(next === 'login' ? 'login-email' : 'reg-name')?.focus(), 180);
  }

  return (
    <SupportContext.Provider value={supportUrl}><AuthContext.Provider value={{ tab, select, jump }}>
    <div id="auth-view" style={{ display: studioVisible ? "none" : "block" }}>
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
          <section id="demo" className="section-block">
            <h2 className="section-title">Dùng thử ChốtMẫu</h2>
            <HeroProof />
            <div className="actions-row">
              <MagneticDemo><DemoButton hero /></MagneticDemo>
              <a className="btn" href="/p/demo-tra-sua-may">Mộc Miên · Phiếu đang sửa</a>
              <a className="btn" href="/p/demo-tem-caphe">Trà sen Hồ Tây · Phiếu đã chốt</a>
            </div>
          </section>
        </div>
      </main>
      <Footer />
    </div>
    </AuthContext.Provider></SupportContext.Provider>
  );
}
