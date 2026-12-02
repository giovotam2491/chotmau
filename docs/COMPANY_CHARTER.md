# HỒ SƠ TỔ CHỨC & VẬN HÀNH CÔNG TY — CHỐTMẪU

## 1. Sơ đồ 6 Phòng Ban Chính Thức

1. **Ban Điều Hành (CEO & COO):**
   - **CEO (Founder):** Duyệt định hướng sản phẩm, giá bán, ngân sách và quyết định thương mại.
   - **COO:** Điều phối liên phòng ban, kiểm soát tiến độ Sprint và chất lượng đầu ra.
2. **Phòng Sản phẩm & Nghiên cứu (Product & Research):**
   - Kiểm chứng nhu cầu thực tế, soi đối thủ, giữ sản phẩm tinh gọn đúng 1 nỗi đau cốt lõi.
3. **Phòng Thiết kế (UI/UX Design):**
   - Thiết kế Mobile-First, trải nghiệm chạm 1 tay trên điện thoại, vào dùng ngay không rườm rà.
4. **Phòng Kỹ thuật & QA (Engineering & QA):**
   - Phát triển Full-stack (Node.js + SQLite), viết test tích hợp tự động trước mỗi lần bàn giao.
5. **Phòng Vận hành, Bảo mật & Tài chính (DevOps, Security & Billing):** *(Mới thành lập)*
   - Quản lý xác thực đa xưởng (Multi-tenant), phân quyền truy cập, sao lưu dữ liệu (`src/backup.js`), đóng gói Docker deploy HTTPS, và vận hành cơ chế giới hạn gói Free / nâng cấp Pro.
6. **Phòng Kinh doanh Trực tiếp & Hỗ trợ Khách hàng (Sales & Customer Success):** *(Mới thành lập)*
   - Tìm kiếm xưởng in ấn/bảng hiệu từ Google Maps & Facebook, tạo link demo cá nhân hóa, nhắn Zalo chào hàng và hỗ trợ kỹ thuật trực tiếp cho 20 khách hàng đầu tiên.

---

## 2. Quy Trình Kinh Doanh Từ Con Số 0 (Sales & CS Playbook)

### Bước 1: Lọc danh sách mục tiêu (0 đồng)
- Mở Google Maps tìm quanh khu vực: `"in ấn quảng cáo"`, `"làm bảng hiệu"`, `"in tem nhãn"`, `"thiết kế bao bì"`.
- Chọn các xưởng quy mô nhỏ/vừa (1–10 nhân sự) có số Zalo công khai, chưa có hệ thống ERP riêng.

### Bước 2: Chuẩn bị "Mồi Demo" cá nhân hóa (2 phút/xưởng)
- Tạo sẵn 1 đơn mẫu mang tên của chính tiệm/khách hàng phổ biến của xưởng đó (ví dụ: *"Bảng hiệu Alu + Chữ nổi Mica"*).
- Copy link `/p/:token` gửi kèm tin nhắn ngắn qua Zalo:
  > *"Chào anh/chị xưởng [Tên Xưởng]. Em làm công cụ duyệt mẫu qua link giúp khách bấm thẳng vào ảnh ghi chú chỗ cần sửa và ký chốt mẫu (đỡ trôi tin nhắn Zalo hay in nhầm bản cũ phải đền). Anh/chị bấm thử link này trên điện thoại xem có tiện cho thợ bên mình không ạ: [LINK]. Xưởng dùng thử miễn phí, cần sửa gì em hỗ trợ cài giùm ngay ạ!"*

### Bước 3: Chốt gói trả phí
- **Gói Dùng Thử (0đ):** Tối đa 3 đơn duyệt mẫu, có dòng *"Vận hành bởi ChốtMẫu"*.
- **Gói Xưởng Nhỏ Pro (99.000đ/tháng):** Không giới hạn đơn, lưu lịch sử chứng cứ dài hạn, xuất phiếu nghiệm thu PDF.

---

## 3. Quy Trình Bảo Mật & Vận Hành (DevOps & Security)
- Mật khẩu xưởng băm bằng `scrypt` kèm salt ngẫu nhiên 16 byte; phiên đăng nhập lưu bằng cookie `HttpOnly; SameSite=Lax`.
- Mọi API quản lý dữ liệu xưởng kiểm tra `workspace_id` sở hữu trước khi đọc/ghi/xóa.
- Sao lưu database định kỳ trước khi nâng cấp bằng lệnh `pnpm run backup`.

---

## 4. Phân Công Skill Theo Phòng Ban

| Bộ phận | Nhân sự (`TypeName`) | Skill được giao | Mục đích áp dụng |
| :--- | :--- | :--- | :--- |
| **Điều hành (COO)** | Tổng điều phối | `run-workflow`, `dispatching-parallel-agents`, `writing-plans`, `graphify`, `caveman-compress` | Chia việc đa agent song song; lập kế hoạch rõ trước khi code; nắm bản đồ codebase; nén tài liệu dài. |
| **Sản phẩm & Nghiên cứu** | `product-research-lead` | `brainstorming`, `lean-build`, `graphify`, `ponytail` | Khai thác đúng nỗi đau, viết PRD tinh gọn (YAGNI), tránh vẽ tính năng thừa. |
| **Thiết kế UI/UX** | `ui-ux-designer` | `ui-ux-pro-max`, `design-system`, `ui-styling`, `ponytail` | Thiết kế bảng màu/typography/UX chuẩn chuyên nghiệp nhưng vẫn gọn nhẹ Mobile-First. |
| **Kỹ thuật Full-stack** | `fullstack-engineer` | `test-driven-development`, `surgical-patch`, `systematic-debugging`, `safe-refactor`, `ponytail`, `graphify` | Viết test trước khi sửa, vá lỗi đúng chỗ, giữ code ngắn gọn tối đa trên nền `node:sqlite`. |
| **QA & Bảo mật** | `qa-security-reviewer` | `verification-before-completion`, `verify-and-stop`, `ponytail-review`, `ponytail-audit`, `ponytail-debt`, `requesting-code-review` | Kiểm chứng bằng output thực tế của `pnpm test`, kiểm toán toàn repo tìm bug/lỗ hổng/code thừa. |
| **Vận hành & Tài chính** | `devops-billing-lead` | `investigate-first`, `migration`, `ponytail-audit`, `graphify` | Chẩn đoán lỗi hạ tầng/deploy, migration DB an toàn có rollback, kiểm soát gói Free/Pro. |
| **Kinh doanh & Tăng trưởng** | `sales-growth-lead` | `brand`, `banner-design`, `slides`, `graphify`, `caveman` | Xây thông điệp thương hiệu, ảnh/banner & slide giới thiệu xưởng in; báo cáo súc tích tiết kiệm token. |
