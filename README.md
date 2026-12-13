# ChốtMẫu

**Tiếng Việt** · [English](README.en.md)

> Cổng duyệt maket, tách PDF nhiều trang, ghim tọa độ sửa trực tiếp qua link Zalo, ký tay khóa bản in và thu cọc VietQR dành cho xưởng in ấn, bảng hiệu và thi công B2B.

[![Node.js](https://img.shields.io/badge/Node.js-22%2B%20%2F%20Docker%2026-339933?logo=node.js&logoColor=white)](#cài-đặt--chạy-cục-bộ)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9%20Strict-3178C6?logo=typescript&logoColor=white)](#kiến-trúc--công-nghệ)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%2B%20%2F%2018-4169E1?logo=postgresql&logoColor=white)](#kiến-trúc--công-nghệ)
[![React](https://img.shields.io/badge/React-19%20%2B%20Vite%208-0F62FE?logo=react&logoColor=white)](#kiến-trúc--công-nghệ)
[![Docker + Caddy](https://img.shields.io/badge/Docker%20%2B%20Caddy-HTTPS%20Ready-2496ED?logo=docker&logoColor=white)](#triển-khai-production)

![Giao diện trang chủ ChốtMẫu](docs/screenshots/landing-hero.png)

---

## Tổng quan & Vấn đề giải quyết

Trong quy trình gửi mẫu qua chat thông thường, ảnh maket dễ bị nén mờ, tin nhắn yêu cầu sửa trôi mất, khó đối chiếu bản cũ/mới và không có căn cứ ký chốt rõ ràng khi xảy ra sai sót in ấn. **ChốtMẫu** chuẩn hóa toàn bộ vòng đời duyệt mẫu chỉ trong một đường dẫn riêng `/p/:token`:

| Khía cạnh | Duyệt qua chat truyền thống | Quy trình với ChốtMẫu |
| :--- | :--- | :--- |
| **Góp ý sửa mẫu** | Nhắn mô tả chung chung, dễ hiểu nhầm vị trí | Chạm thẳng lên ảnh/PDF gắn ghim `#1`, `#2` kèm trả lời dưới ghim |
| **Quản lý phiên bản** | Trôi file trong luồng tin nhắn, dễ in nhầm bản cũ | Đánh số `V1 → V2…`, tự khóa bản cũ, đối chiếu song song `V1 ↔ V2` |
| **Chốt duyệt đưa in** | Tin nhắn rời rạc, thiếu bước kiểm lỗi trước in | Checklist kiểm lỗi 4 mục + Ký tay canvas + Mã xác thực `CM-XXXXXX` |
| **Bảo vệ file gốc** | Lộ URL ảnh công khai, dễ bị tải đi in nơi khác | Ảnh phục vụ qua `/api/media/...`, Watermark phủ chéo và khóa PIN 4 số |
| **Đặt cọc & Lệnh SX** | Nhắn STK thủ công, thợ dễ đọc nhầm ghi chú | Tự bật mã VietQR đặt cọc ngay khi chốt + In Lệnh Sản Xuất A4 |

---

## Tính năng chính

### 1. Duyệt mẫu qua link `/p/:token` (Mobile-first cho khách mở từ Zalo)
- **Không cần tài khoản hay cài app:** Khách hàng mở link trên trình duyệt điện thoại, tự động dẫn qua tất cả các mặt/trang chưa xem trước khi mở hộp ký.
- **Hỗ trợ PDF nhiều trang & nhiều mặt in:** Tách file PDF tối đa **20 trang/phiên bản** ngay trên trình duyệt bằng `pdfjs-dist` cục bộ (không đẩy lên dịch vụ ngoài), cho phép đặt nhãn từng mặt trước khi tải lên.
- **Soi chi tiết & Đối chiếu phiên bản:** Zoom `1x / 1.5x / 2x / 3x` giữ nguyên tọa độ ghim; so sánh trực tiếp trước/sau `V1 ↔ V2` (áp dụng cả Watermark bảo vệ trên phiếu khách).
- **Ký tay chốt bản in & Lệnh Sản Xuất A4:** Ép kiểm tra 4 mục xác nhận (kích thước, nội dung, màu/chất liệu và chấp thuận dữ liệu), vẽ chữ ký tay PNG thật, sinh phiếu chứng nhận kèm mã `CM-XXXXXX` và bản in Lệnh Sản Xuất A4.

### 2. Thanh toán đặt cọc & Gói dịch vụ
- **VietQR đặt cọc tự động:** Hỗ trợ 22 ngân hàng phổ biến, khách báo đã chuyển khoản ngay trên phiếu và xưởng/kế toán xác nhận cọc một chạm.
- **Gói Dùng thử & Pro:** Hỗ trợ giới hạn Free (5 đơn hiệu lực, 100 MB lưu trữ) và nâng cấp gói Pro qua cổng QR tự động `payOS` (webhook + đối soát + hoàn tiền) hoặc chuyển khoản đối soát thủ công.

### 3. Multi-tenant, Bảo mật & Quản trị
- **Phân quyền 3 vai trò trong xưởng:** `owner` (Chủ xưởng), `accountant` (Kế toán — xem giá, xác nhận cọc, chốt giao hàng) và `staff` (Thợ/Thiết kế — ẩn hoàn toàn giá trị đơn hàng ở cả API lẫn giao diện, không sửa PIN/STK hay xóa đơn).
- **Bảo mật dữ liệu & tài khoản:** Băm mật khẩu **OWASP Argon2id** (tự nâng cấp từ `scrypt`), cookie phiên SHA-256 `HttpOnly`, kiểm tra `Origin` chống CSRF, giới hạn tốc độ theo IP sau proxy (`TRUST_PROXY`), khóa thư mục `/uploads/`, Cloudflare Turnstile (tùy chọn), khôi phục mật khẩu bằng **Email OTP 6 số** (SMTP hoặc Resend) và xác thực 2 lớp **TOTP 2FA** kèm mã khôi phục.
- **Cổng quản trị `/admin` & Pháp lý `/chinh-sach`:** Theo dõi doanh thu gộp/ròng 6 tháng, phễu chuyển đổi xưởng, đối soát giao dịch/hoàn tiền, xuất CSV an toàn chống formula injection, sao lưu/khôi phục PostgreSQL + uploads, trung tâm pháp lý `/chinh-sach` (`/dieu-khoan`, `/bao-mat`) và header `X-Robots-Tag: noindex` cho mọi phiếu duyệt và trang quản trị.

---

## Ảnh chụp màn hình thực tế

### Studio quản lý đơn & phản hồi của xưởng
![Studio quản lý đơn duyệt mẫu](docs/screenshots/studio-workspace.png)

### Trải nghiệm khách hàng trên điện thoại
<table>
  <tr>
    <th width="50%">Phiếu chờ duyệt &amp; ghim sửa mẫu</th>
    <th width="50%">Chứng nhận ĐÃ DUYỆT IN &amp; VietQR đặt cọc</th>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/screenshots/review-pending-mobile.png" alt="Phiếu chờ duyệt mẫu trên điện thoại" width="360" />
    </td>
    <td align="center">
      <img src="docs/screenshots/review-approved-mobile.png" alt="Chứng nhận đã duyệt in và mã VietQR đặt cọc" width="360" />
    </td>
  </tr>
</table>

### Chế độ tối & Đối chiếu phiên bản `V1 ↔ V2` có Watermark
![Đối chiếu V1 ↔ V2 chế độ tối có watermark](docs/screenshots/version-compare-dark.png)

---

## Kiến trúc & Công nghệ

| Thành phần | Công nghệ sử dụng |
| :--- | :--- |
| **Backend API & Auth** | Node.js (ESM), TypeScript 5.9 (strict), `node:http`, Argon2id (`node:crypto`), `@sentry/node` (tùy chọn) |
| **Cơ sở dữ liệu** | PostgreSQL (`pg-native` / `libpq`), migration tuần tự `001`–`005` có `pg_advisory_xact_lock`, backup/restore bằng `pg_dump` / `pg_restore` |
| **Frontend Web** | React 19, Vite 8, CSS Design Tokens (`light` / `dark`), `pdfjs-dist` (tách PDF phía client), Three.js & GSAP (self-hosted, tuân thủ CSP `script-src 'self'`) |
| **Thanh toán & OTP** | `@payos/node`, VietQR, SMTP TLS trực tiếp (`node:tls`) hoặc Resend API, TOTP RFC 6238 |
| **Kiểm thử** | `node:test` (API, bảo mật, migration, mailers, savepoint recovery) & Playwright E2E (`test/browser/studio.spec.ts`) |
| **Triển khai** | Docker Compose (`chotmau` + `postgres:18-alpine` + `caddy:2-alpine` HTTPS tự động) |

---

## Cài đặt & Chạy cục bộ

### Yêu cầu môi trường
- **Node.js** `22+` (Docker dùng `node:26-alpine`)
- **pnpm** (`corepack enable` hoặc cài `pnpm`)
- **PostgreSQL** `16+` kèm công cụ CLI (`psql`, `createdb`, `dropdb`, `pg_dump`, `pg_restore`) và thư viện `libpq` (`postgresql-dev` khi build `pg-native`)

### Các bước chạy nhanh

```bash
# 1. Cài đặt phụ thuộc
pnpm install

# 2. Tạo file cấu hình môi trường
cp .env.example .env
# Cấu hình kết nối PostgreSQL (PGHOST/PGPORT/PGUSER/PGDATABASE hoặc DATABASE_URL),
# ADMIN_KEY và SESSION_SECRET trong .env

# 3. Build backend (TypeScript) và frontend (Vite)
pnpm build

# 4. Khởi động máy chủ tại http://127.0.0.1:3456
pnpm start
```

- Khi khởi chạy lần đầu trên database trống, hệ thống tự động chạy migration `001`–`005` và khởi tạo **Xưởng Demo** để dùng thử ngay:
  - Bấm nút **Dùng thử Xưởng Demo** trên trang chủ `/`, hoặc đăng nhập với tài khoản mẫu `demo@chotmau.vn` / `demo1234`.
  - Hai phiếu mẫu sẵn có: `/p/demo-tra-sua-may` (đang chờ duyệt 2 mặt) và `/p/demo-tem-caphe` (đã ký chốt + VietQR cọc).

### Các lệnh npm/pnpm chính

| Lệnh | Mục đích |
| :--- | :--- |
| `pnpm start` | Build và khởi động server Node.js tại cổng `3456` (mặc định) |
| `pnpm build` | Biên dịch TypeScript server (`build/server/`) và bundle React/Vite (`public/dist/`) |
| `pnpm typecheck` | Kiểm tra kiểu TypeScript cho server, frontend Studio/UI và test |
| `pnpm test` | Build lại và chạy toàn bộ bộ test tích hợp trên PostgreSQL biệt lập |
| `pnpm check` | Chạy `pnpm typecheck` và `pnpm test` |
| `pnpm test:browser` | Chạy kiểm thử trình duyệt Playwright (`test/browser/studio.spec.ts`) |
| `pnpm backup` | Sao lưu snapshot PostgreSQL (`postgres.dump`) kèm thư mục `uploads/` vào `BACKUP_DIR` |

---

## Triển khai Production

Dự án đi kèm cấu hình Docker Compose gồm 3 service (`chotmau`, `postgres`, `caddy` tự cấp chứng chỉ HTTPS):

```bash
cp .env.example .env
# Điền APP_DOMAIN, POSTGRES_PASSWORD, ADMIN_KEY, SESSION_SECRET (và SMTP/Resend/Turnstile/payOS nếu dùng)
docker compose up -d --build
```

Xem thêm hướng dẫn kiểm thử hạ tầng, sao lưu định kỳ và quy trình khôi phục (`pg_restore`) tại [docs/deployment.md](docs/deployment.md).

---

## Cấu trúc dự án

```text
chotmau/
├── src/
│   ├── server.ts                 # HTTP router, security headers, API xưởng/khách & cron bảo trì
│   ├── admin-routes.ts           # API cổng quản trị /admin
│   ├── store*.ts                 # Nghiệp vụ đa xưởng, RBAC, phiếu duyệt, OTP/2FA, tài chính
│   ├── auth.ts / otp.ts / payos.ts / backup.ts
│   ├── postgres/                 # Driver pg-native & migration SQL 001..005
│   ├── studio/                   # Ứng dụng Studio & cấu hình Vite
│   └── ui/                       # React UI cho Landing, Review khách hàng, Admin & Pháp lý
├── public/                       # HTML entrypoints, CSS tokens/themes, SVG mẫu & favicon
├── test/                         # Bộ kiểm thử API/Postgres (api.test.ts) & Playwright (browser/)
├── docs/
│   ├── deployment.md             # Tài liệu nghiệm thu hạ tầng, sao lưu & khôi phục
│   └── screenshots/              # Ảnh chụp màn hình phục vụ README
├── Dockerfile
├── docker-compose.yml
├── Caddyfile
└── .env.example
```
