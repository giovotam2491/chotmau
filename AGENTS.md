# ChốtMẫu — Quy Chuẩn Điều Hành & Kỹ Thuật Dự Án

- **Cơ cấu tổ chức:** Đọc `vault/01 - Hồ Sơ Công Ty.md` (mô hình 6 Khối Chuyên Trách + Quy chế 2 tốc độ).
- **Quy chuẩn kích hoạt Skill (Bắt buộc):**
  - Trước khi thực thi hoặc giao việc cho bất kỳ khối nào, tra `vault/07 - Quy Chuẩn Kích Hoạt Skill.md` để lấy **đường dẫn `SKILL.md` nòng cốt** (tối đa 1–2 skill/tác vụ).
  - Mọi subagent **phải gọi `read_file` đọc `SKILL.md` được chỉ định ngay ở bước đầu tiên** trước khi đọc/sửa code hoặc test, và ghi rõ mục **`Skill Đã Kích Hoạt`** trong báo cáo nghiệm thu.
  - Khối Kỹ Thuật (`fullstack-engineer`) mặc định tuân thủ `ponytail` + `surgical-patch`/`test-driven-development`; Khối QA (`qa-security-reviewer`, `live-e2e-tester`) mặc định tuân thủ `ponytail-review` / `verification-before-completion`.
- **Kiểm chứng:** Mọi chỉnh sửa code đều phải chạy `pnpm test` (`node --test test/api.test.js`) và không phá `graphify-out/` (cập nhật `python3 scripts/build_graph.py` sau thay đổi kiến trúc hoặc `vault/`).
