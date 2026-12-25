# Bài Giảng Qua Phim: admin thêm / sửa tập ngay trên trang /cartoons

## Giao diện
- Trang `/cartoons?lop=<khối>&mon=<bộ môn>` khi đăng nhập bằng tài khoản quản trị hệ thống:
  - Nút **"Thêm tập"** ở góc phải tiêu đề trang (khối lớp và bộ môn đang chọn được điền sẵn, số tập gợi ý = số lớn nhất + 1, trạng thái mặc định "Đã đăng").
  - Nút **bút chì** ở góc phải trên ảnh bìa mỗi tập để sửa tập đó (kể cả đổi link video).
  - Admin thấy cả tập "Bản nháp" / "Đang ẩn" (có nhãn ở góc dưới ảnh bìa) và xem trước được; người dùng thường chỉ thấy tập đã đăng.
- Trang quản trị `/admin/cartoons` dùng chung form này.

## Form "Nguồn video"
- **Tải video lên server** (.mp4/.webm, tối đa `MAX_VIDEO_MB`, mặc định 200 MB): có thanh tiến độ tải lên, rồi server đóng gói HLS mã hóa AES-128.
  - File lưu tại `MEDIA_DIR/cartoons/lop-<khối>/<bộ-môn-không-dấu>/tap-NN.<đuôi>`, HLS tại `.../tap-NN-hls/`, khóa giải mã lưu trong DB (`hls_key`), phát qua `/api/cartoon-stream` bằng link ký số giống các tập có sẵn.
  - File được ghi ra tên tạm, đóng gói HLS từ file tạm; file hỏng thì bị từ chối (`VIDEO_PACKAGE_FAILED`) và video cũ giữ nguyên.
  - Chưa có ảnh bìa thì tự chụp khung hình giây thứ 3 (`tap-NN.jpg`); chưa nhập thời lượng thì tự lấy theo HLS.
- **Link YouTube**: dán link `youtube.com/watch?v=...` hoặc `youtu.be/...`; ảnh bìa mặc định lấy từ YouTube.
- Mỗi tập giữ cả hai nguồn. Nguồn admin chọn (`video_source`) được phát; nếu nguồn đó chưa sẵn sàng thì dùng nguồn còn lại làm dự phòng.
- Không có phụ đề rời (phim đã in phụ đề trong hình).

## API (chỉ quản trị hệ thống, `/api/admin/cartoons`)
- `GET /:id`: một tập đầy đủ (link YouTube, file trên server, trạng thái HLS) + `max_video_mb`.
- `POST /`, `PATCH /:id`, `DELETE /:id`, `POST /:id/upload?kind=video|thumbnail|subtitle`, `POST /:id/hls`: như trước.
- `GET /api/cartoons?...&all=1`: admin lấy cả tập chưa đăng.

## Vận hành
- nginx (`deploy/nginx/truonghoctructuyen.conf`): `client_max_body_size 210m`, `/api/` đã có `proxy_request_buffering off` và timeout 600 s, nên đủ cho file ≤ 200 MB. Muốn nhận file lớn hơn thì tăng cả `client_max_body_size` lẫn biến môi trường `MAX_VIDEO_MB` của backend.
- Video không phải H.264/AAC sẽ được nén lại bằng ffmpeg; với video dài trên máy chủ yếu, việc này có thể gần chạm timeout 600 s. Nên xuất video H.264/AAC (.mp4) trước khi tải lên để server chỉ cần cắt đoạn (vài giây).
- Xóa tập không xóa file trên server; đổi khối lớp/bộ môn/số tập của tập đã có video không di chuyển file cũ (vẫn phát bình thường vì đường dẫn lưu trong DB).
