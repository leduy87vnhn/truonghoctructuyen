# Video giới thiệu — vị trí trên server và cách quản lý

Cập nhật: 19/12/2026 (lời đọc: "AI" đọc là "Ây ai")

## Vị trí file

| Mục | Giá trị |
|---|---|
| Máy chủ | `ubuntu@103.116.104.4` (SSH cổng 2222) |
| Thư mục video | `/home/ubuntu/truonghoctructuyen/media/` |
| File đang dùng | `/home/ubuntu/truonghoctructuyen/media/intro.mp4` (bản V3, 2 phút, 1920×1080, H.264 + AAC) |
| Bản quảng cáo mạng xã hội trên server | `/home/ubuntu/truonghoctructuyen/media/quangcao-mxh.mp4` (128 giây, chỉ để admin tải về đăng YouTube/TikTok/Facebook; không chọn làm video website) |
| Địa chỉ phát | `https://lophoctructuyen.com.vn/api/media/intro.mp4` |
| Bản gốc trên máy dựng | `D:\Projects\truonghoctructuyen\video\output\TeacherAssistant_GioiThieu_2phut_v3.mp4` |
| Bản quảng cáo mạng xã hội | `D:\Projects\truonghoctructuyen\video\output\TeacherAssistant_QuangCao_MXH_v3.mp4` (chỉ đăng YouTube/TikTok/Facebook, không đặt trên website) |

Vì sao chọn thư mục này:
- Nằm **ngoài repo** (`~/truonghoctructuyen/truonghoctructuyen`), nên `deploy/update.sh` (git pull, build) không xóa hay ghi đè video.
- Không nằm trong `backend/uploads/`, nên chính sách tự dọn ảnh upload không đụng tới.
- Backend phục vụ thư mục này tại `/api/media/` (có hỗ trợ tua video – HTTP Range, cache 1 ngày). nginx đã chuyển tiếp sẵn `/api/`, không cần sửa cấu hình nginx.
- Chỉ phục vụ file `.mp4` / `.webm` trong đúng thư mục này (không liệt kê thư mục, không đọc được file ngoài).

Đổi thư mục: đặt biến `MEDIA_DIR` trong `backend/.env.deploy` (đường dẫn tuyệt đối hoặc tương đối so với `backend/`), rồi `pm2 reload teacher-api`.

## Chọn video hiển thị (Quản trị hệ thống → Hệ thống → tab "Video giới thiệu")

- **Video trên server**: chọn một file `.mp4` có trong thư mục video ở trên.
- **Link do quản trị dán**: YouTube, Google Drive, Vimeo (nhúng trong khung phát) hoặc link file `.mp4` trực tiếp; link khác sẽ mở ở tab mới. Chỉ nhận `https`.
- **Không hiển thị**: ẩn nút xem video ở mọi trang.
- **Tải về máy**: mục "Tải video trên server về máy" liệt kê mọi file trong thư mục video, bấm "Tải về máy" (chỉ admin; API `GET /api/admin/intro-video/files/<tên file>`).

Cấu hình lưu theo phiên bản trong bảng `system_config_versions` (`config_key = 'site.intro_video'`). Khi chưa cấu hình, hệ thống dùng `intro.mp4` nếu file tồn tại.

Video hiện ở: đầu trang Tổng quan (cạnh lời chào), trang Đăng nhập, Đăng ký, tab Hướng dẫn & tra cứu của Trợ lý, trang chủ học sinh và phụ huynh.

## Thay video mới

```bash
# từ máy dựng video (Windows, Git Bash)
scp -i D:/Projects/truonghoctructuyen/ssh/hbsf_outside_ssh_key -o IdentitiesOnly=yes -P 2222 \
  "D:/Projects/truonghoctructuyen/video/output/<file mới>.mp4" \
  ubuntu@103.116.104.4:/home/ubuntu/truonghoctructuyen/media/intro-<phiên bản>.mp4
```

Sau đó vào tab "Video giới thiệu", chọn file mới và bấm **Lưu**. Đường dẫn phát có thêm `?v=<thời điểm sửa file>` nên trình duyệt tự lấy bản mới khi file thay đổi. Có thể giữ file cũ để quay lại khi cần; xóa file không dùng bằng `rm` trên server.

Giới hạn: nginx cho phép tải lên tối đa 50 MB qua website, nên video được chép bằng `scp` chứ không tải lên qua giao diện.
