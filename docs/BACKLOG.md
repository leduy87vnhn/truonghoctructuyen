# Backlog

## Reverse proxy trung tâm và HTTPS chuẩn cho nhiều máy ảo

Trạng thái: **PENDING / tiếp tục dùng cổng 8601, 8602 trong giai đoạn hiện tại**.

- IP public `103.116.104.4` đang dùng chung cho nhiều máy ảo; NAT port forwarding thông thường không thể chuyển cùng cổng `80/443` tới nhiều máy dựa trên hostname.
- Tạm thời public frontend qua `8602` và backend qua `8601`; frontend `teacher-web` phục vụ bản build và proxy `/api`, `/uploads` nội bộ sang backend.
- URL tạm thời của web là `http://lophoctructuyen.com.vn:8602`. Không coi đây là cấu hình production HTTPS cuối cùng.
- Giai đoạn sau triển khai reverse proxy trung tâm bằng OPNsense HAProxy (hoặc một proxy chuyên dụng), định tuyến theo hostname/SNI tới từng máy ảo.
- Certificate và tự động gia hạn ACME nên được quản lý tại reverse proxy trung tâm. Khi đó người dùng truy cập `https://lophoctructuyen.com.vn` không cần số cổng.
- Sau khi HAProxy/ACME hoạt động và đã kiểm thử, đóng các port forwarding public `8601/8602`; chỉ để reverse proxy truy cập cổng nội bộ cần thiết.
- Cần rà soát header `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`, health check, giới hạn upload, timeout AI và quy trình rollback trước khi chuyển traffic.

## MFA cho Dev Admin

Trạng thái: **PENDING / mặc định tắt**.

- Backend và giao diện nhập mã đã có nền tảng thử nghiệm.
- Production phải giữ `REQUIRE_ADMIN_MFA=false` cho đến khi hoàn tất kiểm thử email, giới hạn thử, hết hạn mã, resend, recovery và tình huống nhà cung cấp email lỗi.
- Chỉ bật bằng `REQUIRE_ADMIN_MFA=true` sau một đợt nghiệm thu riêng.
- Trước khi bật cần xác nhận ít nhất hai Dev Admin có thể đăng nhập và có quy trình khôi phục ngoại tuyến, tránh tự khóa toàn bộ quyền quản trị.

## SES delivery feedback qua SNS/Lambda

Trạng thái: **PENDING / không thuộc đợt triển khai hiện tại**.

- Hiện tại backend chỉ dùng AWS SES API để gửi email. Không yêu cầu SNS Topic, Lambda hoặc IAM bổ sung để ứng dụng hoạt động.
- Sau này có thể triển khai luồng `SES Configuration Set → SNS → Lambda relay → webhook chuẩn hóa của backend` để nhận `Delivery`, permanent bounce và complaint.
- Lambda phải chỉ cho phép SNS Topic được phê duyệt gọi, chuyển payload về webhook backend và dùng secret riêng trùng với `NOTIFICATION_WEBHOOK_SECRET`.
- Trước khi triển khai cần chủ dự án phê duyệt việc tạo SNS Topic, Lambda, IAM/resource policy, chi phí và địa chỉ webhook production.
- Khi chưa triển khai feedback, trạng thái SES `MessageId` chỉ có nghĩa AWS đã nhận yêu cầu gửi; backend không được coi đó là xác nhận người nhận đã nhận thư.
- Việc theo dõi bounce/complaint và suppression tự động chưa được bật cho email SES cho đến khi backlog này hoàn thành.
