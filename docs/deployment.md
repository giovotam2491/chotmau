# Nghiệm thu hạ tầng ChốtMẫu

Đối chiếu ngày 04/12/2026. Mức 0 đồng bên dưới áp dụng cho từng dịch vụ trong hạn mức. Chưa xác minh được một môi trường công cộng chạy trọn bộ ứng dụng với tổng phí định kỳ 0 đồng.

## Kiến trúc và điều kiện triển khai

React/Vite tạo frontend tĩnh. Máy chủ Node.js tự phục vụ API, kiểm tra quyền đọc bản mẫu rồi trả tệp từ ổ đĩa. PostgreSQL dùng libpq đồng bộ qua pg-native, khóa tư vấn và transaction. Compose chạy Node, PostgreSQL và Caddy với các volume bền vững. Phương án ít thay đổi nhất cần máy chủ có sẵn, ổ đĩa bền vững, sao lưu độc lập, HTTPS và quyền vận hành. Chi phí thực tế của một máy chủ như vậy chưa được xác minh.

Workers cần thay lớp PostgreSQL native, xử lý transaction đồng thời, điều chỉnh hàm băm mật khẩu cho ngân sách CPU và chọn nơi lưu bản mẫu riêng tư. Các tệp hiện có thể lớn tới 25 MiB. Hệ thống tệp Worker ghi tạm theo request, còn Static Assets được đóng gói lúc phát hành. D1 giới hạn 2 MB mỗi hàng. R2 yêu cầu đăng ký dịch vụ qua checkout và có tính phí khi vượt hạn mức. Điều kiện ngân sách hiện tại loại trừ việc tự kích hoạt R2. [Hệ thống tệp Workers](https://developers.cloudflare.com/workers/runtime-apis/nodejs/fs/) · [D1](https://developers.cloudflare.com/d1/platform/limits/) · [Đăng ký R2](https://developers.cloudflare.com/r2/get-started/)

Cloudflare cấp tên miền phụ workers.dev và khuyến nghị route hoặc domain riêng cho production. Hãng mô tả tên miền phụ này dành cho dự án cá nhân hoặc sở thích, ít quan trọng với hoạt động kinh doanh. Điều khoản Free cho phép nhà cung cấp chấm dứt dịch vụ và cấm thu thập, xử lý thông tin thẻ trên web dùng dịch vụ Free. Cần tính đến khả năng mất truy cập khi khách đang nghiệm thu hoặc vừa thanh toán. [Tên miền workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) · [Điều khoản Cloudflare, mục 2](https://www.cloudflare.com/terms/)

Giữ phương thức xác thực đang dùng trong lúc đánh giá hạ tầng. Google yêu cầu xác minh quyền sở hữu miền và công bố chính sách riêng tư cho bước xác minh thương hiệu. Chưa có bằng chứng ChốtMẫu đã hoàn tất xác minh với URL dự kiến. [Hướng dẫn Google](https://support.google.com/cloud/answer/13464321)

## Chi phí và trần dùng chung

| Dịch vụ | Phạm vi miễn phí đã công bố |
| --- | --- |
| Workers Free | 100.000 lượt gọi/ngày, 10 ms CPU/lần, 128 MB bộ nhớ, 5 lịch cron/tài khoản. [Giới hạn](https://developers.cloudflare.com/workers/platform/limits/) |
| Static Assets | Yêu cầu trực tiếp đến tài nguyên tĩnh miễn phí không giới hạn, tối đa 20.000 tệp/phiên bản và 25 MiB/tệp. [Tính phí](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) · [Giới hạn](https://developers.cloudflare.com/workers/platform/limits/) |
| D1 Free | 5 triệu hàng đọc và 100.000 hàng ghi/ngày, 5 GB/tài khoản, 10 DB, 500 MB/DB, Time Travel 7 ngày. Hết quota truy vấn sẽ lỗi tới lúc hạn mức đặt lại. [Giá](https://developers.cloudflare.com/d1/platform/pricing/) · [Giới hạn](https://developers.cloudflare.com/d1/platform/limits/) |
| Turnstile Free | 20 widget, 10 hostname/widget, số lượt xác minh không giới hạn. [Chi tiết](https://developers.cloudflare.com/turnstile/plans/) |
| GitHub Free | Doanh nghiệp có thể dùng organization miễn phí và repo private. Actions có 12 USD compute credit/tháng, 500 MB artifact và 10 GB cache/repo theo bảng quota hiện hành. Cần xác nhận trên tài khoản, bật dừng tiêu thụ khi chạm ngân sách ngoài quota bằng 0 trước khi chạy CI. [Tổ chức](https://docs.github.com/en/organizations/collaborating-with-groups-in-organizations/about-organizations) · [Hạn mức](https://docs.github.com/en/billing/reference/product-usage-included) |
| payOS kênh thu | Nhà cung cấp công bố 600 giao dịch miễn phí ban đầu. Gói 1.000 giao dịch có thể nhận lại cho cá nhân/hộ kinh doanh với một số ngân hàng. Điều kiện phụ thuộc ngân hàng và loại tổ chức. [Giá và đối tượng](https://payos.vn/bang-gia-payos-2026-goi-mien-phi-goi-pro-va-cach-tinh-phi-tung-giao-dich/) |

Khi làm adapter Workers, cần đọc dashboard theo tài khoản gồm cả staging, dự trù lượt đọc/ghi cho đăng nhập và đối soát, ngừng tác vụ báo cáo hoặc tạo đơn mới trước khi chạm trần. Hết quota cứng có thể làm webhook và cả đăng nhập thất bại. Phải đối soát theo mã đơn với nhà cung cấp sau khi khôi phục quota. Đây là tiêu chí nghiệm thu môi trường đích.

## Điều kiện nhận tiền

Chủ tài khoản xác thực danh tính trực tiếp trong payOS, liên kết ngân hàng trùng tên đã xác minh, kiểm tra gói kênh thu, phí và hạn mức trong dashboard. Cất khóa API và checksum trong secret store của máy chủ. Cần CEO duyệt giá, thời hạn, quy tắc đổi gói và hoàn tiền trước khi mở mua. Nghiệm thu chữ ký webhook, số tiền, loại tiền, đơn trùng, đối soát và một luồng từ tạo đơn tới cấp quyền trước khi bật nhận tiền công khai. Mỗi lần gia hạn bằng QR yêu cầu người mua chuyển khoản. [Xác thực](https://payos.vn/docs/huong-dan-su-dung/xac-thuc-to-chuc/) · [Liên kết tài khoản](https://payos.vn/docs/cau-hoi-thuong-gap/)

## Sao lưu, diễn tập và quay lui

1. Tạm ngưng ghi và chờ các upload đang chạy hoàn tất để bản dump và thư mục uploads cùng thời điểm. Đặt BACKUP_DIR vào nơi riêng, quyền truy cập hạn chế (Compose tách sẵn volume `/backups`). Cài cron máy chủ chạy `0 3 * * * cd /app && pnpm backup` vào giờ thấp điểm hằng ngày thay vì phụ thuộc timer trong tiến trình Node. Mặc định giữ 5 bản. Giữ thêm bản sao ở nơi độc lập đã được duyệt. Bảo quản secret vận hành bằng kênh riêng.
2. Trên cụm diễn tập, tạo database mới rỗng và thư mục khôi phục mới rỗng. Cấu hình PGHOST, PGUSER để trỏ vào cụm diễn tập. Chạy lệnh sau từ repo đã build, thay đường dẫn mẫu bằng đường dẫn đã kiểm tra.

   ```sh
   PGRESTORE_DATABASE=chotmau_restore DATA_DIR=/path/to/empty-dir node build/server/src/backup.js --restore /path/to/snapshot
   ```

3. Kiểm tra số hàng, liên kết dữ liệu, nội dung upload và quyền truy cập bằng ứng dụng trên bản phục hồi. Ngày 04/12/2026 đã chạy backup và restore trên cụm PostgreSQL tạm với schema từ repo, xác nhận đủ số bảng, đúng giá trị bản ghi thử và từng byte của tệp mẫu. Chưa có kết quả phục hồi dữ liệu production.
4. Để quay lui phiên bản ứng dụng, giữ lại image hoặc commit trước phát hành và thử nó với bản phục hồi riêng. Khi schema tương thích, chuyển traffic về phiên bản cũ. Nếu cần phục hồi dữ liệu, khóa ghi, đối soát các giao dịch sau snapshot và xin phê duyệt trước khi đổi kết nối. Giữ nguyên volume cũ tới khi xác minh. Bản sao trên cùng thiết bị không bảo vệ khỏi mất thiết bị.
