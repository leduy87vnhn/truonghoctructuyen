# Kiểm thử ba nhánh tạo bài giao

Chạy trên `https://lophoctructuyen.com.vn` ngày 26/12/2026 bằng tài khoản giáo viên riêng `teacher_codex_test@lophoctructuyen.com.vn`.

| Nhánh | Form | Kết quả | Kiểm tra |
| --- | --- | --- | --- |
| Thủ Công | [Ảnh form](screenshots/manual-01-form.png) | [Ảnh bản nháp đã lưu câu hỏi](screenshots/manual-02-result.png) | Tạo bản nháp, thêm câu “Tính 7 + 5.”, đáp án 12, lưu phiên bản 2; đọc lại API có 1 câu. |
| AI Tự Động | [Ảnh form](screenshots/ai-01-form.png) | [Ảnh câu hỏi AI](screenshots/ai-02-result.png) | Sinh 1 câu Toán 8, có đáp án và hướng dẫn chấm; bản nháp đánh dấu nguồn AI. |
| Tải Bài Giao | [Ảnh chọn file](screenshots/upload-01-form.png) | [Ảnh 4 câu đã trích](screenshots/upload-02-result.png) | Tải `templates/BaiTap1.jpg`, AI trích 4 câu và đáp án; đọc lại API có 4 câu. |

Kiểm tra xóa: chạy hàm xóa bài giao trên DB server trong transaction rồi rollback; bản ghi biến mất trong transaction và được giữ lại cho việc review sau rollback.

Mật khẩu tài khoản test chỉ nằm trong `.env.test.local` (Git bỏ qua), dùng lại cho các lần test sau. Chạy `node test-assignment-branches.mjs` từ thư mục `tools/user-guide` để thử lại.
