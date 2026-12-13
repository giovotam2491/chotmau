import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { apiFetch, formatVnd } from './common.ts';
import { ThemeToggle } from './interactions.tsx';

interface PublicBillingLegal {
  support_phone: string;
  price_1m: number;
  price_6m: number;
  price_1y: number;
  legal_entity_name?: string;
  legal_tax_id?: string;
  legal_address?: string;
  legal_email?: string;
  legal_representative?: string;
}

const DEFAULT_INFO: PublicBillingLegal = {
  support_phone: '',
  price_1m: 99000,
  price_6m: 499000,
  price_1y: 890000,
};

function fieldText(value?: string) {
  const clean = String(value || '').trim();
  return clean || '[Đang cập nhật thông tin đăng ký kinh doanh]';
}

function LegalPage() {
  const [info, setInfo] = useState<PublicBillingLegal>(DEFAULT_INFO);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch<{ billing?: PublicBillingLegal }>('/api/billing/info', { signal: controller.signal })
      .then((res) => {
        if (res.billing) setInfo({ ...DEFAULT_INFO, ...res.billing });
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const zaloDigits = String(info.support_phone || '').replace(/\D/g, '');
  const isPlaceholderPhone = !zaloDigits || zaloDigits === '0909123456';
  const zaloHref = isPlaceholderPhone ? '' : `https://zalo.me/${zaloDigits}`;
  const supportPhoneLabel = isPlaceholderPhone ? '[Đang cập nhật hotline hỗ trợ]' : info.support_phone;

  return (
    <>
      <a className="skip-link" href="#legal-main">
        Bỏ qua điều hướng
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-badge" aria-hidden="true">
              CM
            </div>
            <div>
              <div className="brand-title">ChốtMẫu • Điều Khoản &amp; Pháp Lý</div>
              <div className="brand-sub">Minh bạch giao dịch &amp; bảo vệ dữ liệu cá nhân</div>
            </div>
          </div>
          <div className="actions-row">
            <a className="btn btn-sm" href="/">
              Về trang chủ
            </a>
            <button type="button" className="btn btn-sm no-print" onClick={() => window.print()}>
              In / Lưu PDF
            </button>
            {/* Lucian UX/UI Prompt #219 · MIT License (c) 2026 Seokwoooo */}
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="container" id="legal-main" style={{ maxWidth: 920, paddingTop: 22, paddingBottom: 48 }}>
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="cmyk-bar" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="panel-body">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <span className="badge badge-pending">Cập nhật hiệu lực: 06/12/2026</span>
              <span className="text-xs text-muted">Áp dụng cho nền tảng ChốtMẫu (SaaS)</span>
            </div>
            <h1 style={{ margin: '0 0 8px', fontSize: 'clamp(1.35rem, 2.6vw, 1.85rem)', lineHeight: 1.25 }}>
              Trung Tâm Pháp Lý, Bảo Vệ Dữ Liệu Cá Nhân &amp; Điều Kiện Giao Dịch Chung
            </h1>
            <p className="text-sm text-muted" style={{ margin: '0 0 14px' }}>
              Tài liệu này công khai thông tin đơn vị vận hành, nguyên tắc xử lý dữ liệu cá nhân theo Luật Bảo vệ dữ liệu cá nhân, chính sách thanh toán Gói Pro và giá trị thông điệp dữ liệu chữ ký xác nhận mẫu trên ChốtMẫu.
            </p>
            <nav className="actions-row no-print" aria-label="Mục lục tài liệu pháp lý">
              <a className="btn btn-sm" href="#dieu-khoan">
                1. Điều khoản sử dụng
              </a>
              <a className="btn btn-sm" href="#bao-mat">
                2. Bảo vệ dữ liệu cá nhân
              </a>
              <a className="btn btn-sm" href="#thanh-toan">
                3. Thanh toán &amp; Hoàn tiền
              </a>
              <a className="btn btn-sm" href="#chu-ky">
                4. Giá trị chữ ký duyệt mẫu
              </a>
            </nav>
          </div>
        </div>

        <section className="panel" style={{ marginBottom: 16 }} aria-label="Thông tin đơn vị vận hành">
          <div className="panel-header">
            <span className="panel-title">Thông Tin Đơn Vị Vận Hành &amp; Tiếp Nhận Khiếu Nại</span>
          </div>
          <div className="panel-body">
            <table className="spec-table" style={{ marginBottom: 0 }}>
              <tbody>
                <tr>
                  <th style={{ width: '34%' }}>Tên đơn vị / Chủ sở hữu</th>
                  <td>{fieldText(info.legal_entity_name)}</td>
                </tr>
                <tr>
                  <th>Mã số thuế / Số ĐKKD</th>
                  <td className="mono">{fieldText(info.legal_tax_id)}</td>
                </tr>
                <tr>
                  <th>Người đại diện pháp luật</th>
                  <td>{fieldText(info.legal_representative)}</td>
                </tr>
                <tr>
                  <th>Địa chỉ trụ sở</th>
                  <td>{fieldText(info.legal_address)}</td>
                </tr>
                <tr>
                  <th>Hotline / Zalo hỗ trợ</th>
                  <td className="mono">
                    {supportPhoneLabel}{' '}
                    {zaloHref && (
                      <a href={zaloHref} target="_blank" rel="noopener noreferrer" style={{ marginLeft: 8 }}>
                        Nhắn Zalo hỗ trợ
                      </a>
                    )}
                  </td>
                </tr>
                <tr>
                  <th>Email pháp lý &amp; Dữ liệu cá nhân</th>
                  <td>{fieldText(info.legal_email)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel" id="dieu-khoan" style={{ marginBottom: 16 }}>
          <div className="panel-header">
            <span className="panel-title">1. Điều Khoản Sử Dụng &amp; Điều Kiện Giao Dịch Chung</span>
          </div>
          <div className="panel-body text-sm" style={{ display: 'grid', gap: 10 }}>
            <p style={{ margin: 0 }}>
              <strong>1.1. Phạm vi dịch vụ:</strong> ChốtMẫu cung cấp nền tảng phần mềm dạng dịch vụ (SaaS) giúp xưởng in ấn, quảng cáo và thi công gửi phiếu duyệt maket/PDF qua đường dẫn riêng (<code>/p/:token</code>), ghi nhận góp ý tọa độ, lưu chữ ký xác nhận mẫu và in lệnh sản xuất A4.
            </p>
            <p style={{ margin: 0 }}>
              <strong>1.2. Tài khoản xưởng &amp; phân quyền:</strong> Chủ xưởng chịu trách nhiệm bảo mật mật khẩu, quản lý tài khoản nhân sự (Chủ xưởng, Kế toán, Nhân viên/Thợ) và mọi nội dung bản vẽ, file PDF/ảnh tải lên không gian làm việc của mình.
            </p>
            <p style={{ margin: 0 }}>
              <strong>1.3. Hạn mức gói dịch vụ:</strong> Gói Dùng thử (0đ) hỗ trợ tối đa 5 đơn hiệu lực và trần dung lượng lưu trữ 100 MB. Gói Pro mở không giới hạn số lượng đơn hiệu lực và tối đa 20 tài khoản nhân sự theo kỳ hạn đã thanh toán.
            </p>
            <p style={{ margin: 0 }}>
              <strong>1.4. Hành vi nghiêm cấm &amp; tạm khóa:</strong> Nghiêm cấm sử dụng ChốtMẫu để lưu trữ, phát tán nội dung vi phạm pháp luật Việt Nam, lừa đảo tài chính, xâm phạm bản quyền hoặc tấn công hệ thống. ChốtMẫu có quyền tạm khóa tài khoản vi phạm và phối hợp cung cấp thông tin khi có yêu cầu hợp pháp từ cơ quan chức năng.
            </p>
          </div>
        </section>

        <section className="panel" id="bao-mat" style={{ marginBottom: 16 }}>
          <div className="panel-header">
            <span className="panel-title">2. Chính Sách Bảo Vệ Dữ Liệu Cá Nhân (Tuân Thủ Luật BVDLCN 2026)</span>
          </div>
          <div className="panel-body text-sm" style={{ display: 'grid', gap: 10 }}>
            <p style={{ margin: 0 }}>
              <strong>2.1. Dữ liệu được thu thập &amp; mục đích xử lý:</strong>
            </p>
            <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
              <li>
                <strong>Đối với Chủ xưởng &amp; Nhân sự xưởng:</strong> Tên xưởng, họ tên, số Zalo/SĐT, email đăng nhập, mật khẩu (được băm bằng <code>Argon2id</code>), cấu hình tài khoản ngân hàng VietQR (không thu thập mật khẩu ngân hàng hay thông tin thẻ thanh toán) nhằm cung cấp dịch vụ, đối soát gói Pro và hỗ trợ kỹ thuật.
              </li>
              <li>
                <strong>Đối với Khách hàng duyệt mẫu qua link:</strong> Họ tên, SĐT xác nhận (nếu nhập), nội dung góp ý trên bản vẽ, chữ ký vẽ tay, thời điểm xác nhận và địa chỉ IP kết nối nhằm phục vụ việc chỉnh sửa maket và lập chứng cứ nghiệm thu cho Xưởng. ChốtMẫu không thu thập dữ liệu sinh trắc học hay số CCCD/CMND.
              </li>
            </ul>
            <p style={{ margin: 0 }}>
              <strong>2.2. Vai trò kiểm soát &amp; xử lý dữ liệu:</strong> Với dữ liệu tài khoản Xưởng, ChốtMẫu là Bên kiểm soát và xử lý dữ liệu. Với dữ liệu khách hàng cuối trên phiếu duyệt <code>/p/:token</code>, Xưởng là Bên kiểm soát dữ liệu và ChốtMẫu đóng vai trò Bên xử lý dữ liệu kỹ thuật theo yêu cầu vận hành của Xưởng.
            </p>
            <p style={{ margin: 0 }}>
              <strong>2.3. Biện pháp bảo vệ kỹ thuật:</strong> Toàn bộ phiên đăng nhập dùng cookie <code>HttpOnly</code>, kiểm tra nguồn gốc CSRF, khóa truy cập công khai thư mục tệp tải lên (<code>/uploads</code>), hỗ trợ khóa phiếu bằng mã PIN 4 số, đóng dấu watermark bảo vệ và áp dụng <code>robots.txt</code> cùng header <code>X-Robots-Tag: noindex</code> để công cụ tìm kiếm không lập chỉ mục phiếu duyệt của khách.
            </p>
            <p style={{ margin: 0 }}>
              <strong>2.4. Quyền của chủ thể dữ liệu:</strong> Chủ thể dữ liệu có quyền được biết, đồng ý, rút lại sự đồng ý, xem, chỉnh sửa hoặc yêu cầu xóa dữ liệu cá nhân. Chủ xưởng có thể tự xóa toàn bộ tài khoản và tệp tin tại mục <em>Cài đặt &amp; Nhân sự → Xóa tài khoản</em> trong Studio (trừ dữ liệu kế toán bắt buộc lưu giữ theo quy định giao dịch tài chính) hoặc gửi yêu cầu qua kênh liên hệ ở trên để được xử lý trong vòng 72 giờ.
            </p>
          </div>
        </section>

        <section className="panel" id="thanh-toan" style={{ marginBottom: 16 }}>
          <div className="panel-header">
            <span className="panel-title">3. Chính Sách Thanh Toán, Gia Hạn &amp; Hoàn Tiền Gói Pro</span>
          </div>
          <div className="panel-body text-sm" style={{ display: 'grid', gap: 10 }}>
            <p style={{ margin: 0 }}>
              <strong>3.1. Biểu phí Gói Xưởng Pro hiện hành:</strong>{' '}
              <span className="mono">
                {formatVnd(info.price_1m)} / 30 ngày • {formatVnd(info.price_6m)} / 180 ngày • {formatVnd(info.price_1y)} / 365 ngày
              </span>
              . Gia hạn trước khi hết hạn sẽ được cộng dồn số ngày sử dụng còn lại.
            </p>
            <p style={{ margin: 0 }}>
              <strong>3.2. Phương thức thanh toán &amp; kích hoạt:</strong> Thanh toán qua cổng QR tự động (<code>payOS</code> khi kích hoạt thương mại) hoặc chuyển khoản VietQR theo nội dung đối soát của từng xưởng. Quyền Pro được mở ngay sau khi hệ thống đối soát thành công.
            </p>
            <p style={{ margin: 0 }}>
              <strong>3.3. Chính sách hết hạn &amp; hoàn tiền:</strong> Khi hết hạn Pro, tài khoản tự chuyển về gói Dùng thử nhưng <strong>không xóa các đơn hàng hay chữ ký cũ</strong> đã tạo. Trường hợp thanh toán nhầm, trùng giao dịch hoặc lỗi kỹ thuật không thể kích hoạt dịch vụ, khách hàng liên hệ hotline/email trong vòng 07 ngày để được đối soát và hoàn tiền 100% về tài khoản nguồn kèm điều chỉnh sổ thu tương ứng.
            </p>
            <div className="callout callout-info" style={{ marginBottom: 0 }}>
              <strong>Lưu ý về tiền đặt cọc sản xuất:</strong> Mã VietQR đặt cọc hiển thị trên phiếu duyệt mẫu <code>/p/:token</code> chuyển tiền trực tiếp vào tài khoản ngân hàng do từng Xưởng tự cấu hình. ChốtMẫu chỉ cung cấp công cụ hiển thị mã QR và ghi nhận thông báo, không giữ hộ và không làm trung gian thanh toán đối với các giao dịch in ấn giữa Xưởng và Khách hàng.
            </div>
          </div>
        </section>

        <section className="panel" id="chu-ky">
          <div className="panel-header">
            <span className="panel-title">4. Giá Trị Thông Điệp Dữ Liệu &amp; Chữ Ký Xác Nhận Mẫu (Luật Giao Dịch Điện Tử 2023)</span>
          </div>
          <div className="panel-body text-sm" style={{ display: 'grid', gap: 10 }}>
            <p style={{ margin: 0 }}>
              <strong>4.1. Bản chất kỹ thuật:</strong> Thao tác kiểm tra đủ các mục xác nhận, nhập họ tên, vẽ chữ ký tay trên màn hình và bấm chốt mẫu tạo ra một <strong>Thông điệp dữ liệu xác nhận nghiệm thu maket</strong> gắn với mã định danh phiên bản, mã xác thực duy nhất và dấu thời gian hệ thống.
            </p>
            <p style={{ margin: 0 }}>
              <strong>4.2. Giá trị thỏa thuận giữa các bên:</strong> Theo Luật Giao dịch điện tử 2023, hình thức chữ ký vẽ tay kèm dấu thời gian trên ChốtMẫu là phương thức xác nhận điện tử theo thỏa thuận giữa Xưởng và Khách hàng để làm căn cứ chốt bản vẽ đưa vào sản xuất/in ấn — <strong>không phải chữ ký số công cộng (USB Token / CA)</strong> dùng cho kê khai thuế hay hợp đồng hành chính công.
            </p>
          </div>
        </section>
      </main>
    </>
  );
}

createRoot(document.getElementById('legal-root')!).render(<LegalPage />);
