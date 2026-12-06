# Hướng dẫn triển khai lên server (Ubuntu + pm2 + nginx)

Cấu hình email: [EMAIL.md](EMAIL.md). Thông tin máy ảo thực tế (cổng, database, phiên bản phần mềm…): [SERVER.md](SERVER.md).

## 1. Mô hình

> **Mô hình tạm thời:** do một IP public đang dùng chung cho nhiều máy ảo và chưa có reverse proxy theo hostname, web được public tại `http://lophoctructuyen.com.vn:8602`; API chạy tại `8601`. Phương án HAProxy + ACME để dùng HTTPS chuẩn không kèm cổng nằm trong [BACKLOG.md](BACKLOG.md).

Máy ảo `hbsf-web` (Ubuntu 24.04, IP nội bộ `172.20.0.2`). OPNsense chuyển cổng từ IP public `103.116.104.4`.

```
Trình duyệt → http://lophoctructuyen.com.vn:8602 ─► pm2 "teacher-web"
                                                   ├─ giao diện: frontend/dist
                                                   └─ /api, /uploads ─► 127.0.0.1:8601  pm2 "teacher-api"
                                                                                           └─► PostgreSQL 127.0.0.1:8507
```

Người dùng mở **https://lophoctructuyen.com.vn**.

| Thành phần | Chạy bằng | Cổng |
|---|---|---|
| Giao diện + chuyển tiếp API tạm thời | pm2, tiến trình `teacher-web` | `8602` |
| Backend API | pm2, tiến trình `teacher-api` | `8601` |
| Database | PostgreSQL 16 (dùng chung) | `8507` (chỉ nội bộ) |

### Dùng chung server với trang bảng điểm

Trên máy ảo đã có trang **bangdiemtructuyen** chạy bằng pm2 (`scoreboard-backend`, `scoreboard-frontend`, cổng 8505/8506) và nginx (cổng 80). Teacher Workspace **chạy song song, không đụng tới trang đó**:

- Tạm thời không thay đổi nginx cổng 80/443 của các website khác; Teacher Workspace dùng port forwarding riêng `8601/8602`.
- pm2: thêm hai tiến trình `teacher-api` và `teacher-web`. Không dùng lệnh tác động tới toàn bộ tiến trình.
- Database: user `truonghoc_app` + database `truonghoctructuyen` riêng; database `scoreboard` không bị ảnh hưởng.

**Không dùng** các lệnh tác động lên mọi tiến trình hoặc mọi site:

| Tránh | Vì sao | Dùng thay |
|---|---|---|
| `pm2 restart all`, `pm2 reload all`, `pm2 stop all`, `pm2 delete all` | Khởi động lại / tắt cả trang bảng điểm | `pm2 restart teacher-api` |
| `pm2 kill`, `pm2 update` | Tắt toàn bộ pm2 rồi chạy lại, trang bảng điểm gián đoạn | Chỉ chạy lúc ít người dùng, nếu thật cần |
| `sudo systemctl restart nginx` | Ngắt mọi kết nối của mọi site; lỗi cấu hình là sập luôn cả trang bảng điểm | `sudo nginx -t && sudo systemctl reload nginx` |
| Sửa `/etc/nginx/sites-available/default` | Đó là cấu hình của site khác | Chỉ sửa file `truonghoctructuyen` |

## 2. Các file liên quan

| File | Vai trò |
|---|---|
| [ecosystem.config.cjs](../ecosystem.config.cjs) | Cấu hình pm2 cho `teacher-api` (8601) và `teacher-web` (8602) |
| [deploy/nginx/truonghoctructuyen.conf](../deploy/nginx/truonghoctructuyen.conf) | Site nginx cổng 8602 |
| [deploy/update.sh](../deploy/update.sh) | Script cập nhật: pull, build giao diện tại chỗ, reload backend, kiểm tra |
| `backend/.env` | Chỉ 1 dòng: `APP_ENV=deploy` |
| `backend/.env.deploy` | Toàn bộ cấu hình thật: database, `JWT_SECRET`, SMTP, OpenAI key |

Các file `.env*` **không có trên git** → copy lên server bằng tay (scp / WinSCP). `.env.dev` không cần copy.

## 3. Điền `backend/.env.deploy`

| Biến | Giá trị |
|---|---|
| `DATABASE_URL` | `postgres://truonghoc_app:<mat-khau-db>@127.0.0.1:8507/truonghoctructuyen` — thay `<mat-khau-db>`; ký tự đặc biệt trong mật khẩu phải mã hóa URL (`@`→`%40`, `#`→`%23`, `%`→`%25`, `:`→`%3A`, `/`→`%2F`) |
| `PORT` | `8601` (nginx chuyển tiếp tới cổng này) |
| `APP_URL` | `https://lophoctructuyen.com.vn` — URL chuẩn dùng trong email |
| `CORS_ORIGIN` | `https://lophoctructuyen.com.vn,https://www.lophoctructuyen.com.vn` |
| `AUTO_MIGRATE` | `false` — production không tự chạy migration khi backend khởi động |
| `REQUIRE_ADMIN_MFA` | `false` — đang pending trong [BACKLOG.md](BACKLOG.md), chưa bật trên production |
| `OPENAI_API_KEY` | Key OpenAI. Để trống → các chức năng AI tự tắt |
| `JWT_SECRET` | Đã sinh ngẫu nhiên. Đổi giá trị này => mọi người dùng bị đăng xuất |
| `SMTP_*`, `MAIL_FROM` | Xem [EMAIL.md](EMAIL.md). Để trống thì email chỉ in ra log |

## 4. Cài đặt lần đầu

Đã có sẵn trên server: Node.js 20, pm2, nginx, PostgreSQL 16 (cổng 8507), database `truonghoctructuyen` + user `truonghoc_app` (xem [SERVER.md](SERVER.md) mục 4).

Mọi lệnh chạy bằng user `ubuntu`, trong thư mục code:

```bash
cd ~/truonghoctructuyen/truonghoctructuyen
```

### Bước 1 — Lấy code mới nhất và file env

```bash
git pull
ls ecosystem.config.cjs deploy/nginx/truonghoctructuyen.conf deploy/update.sh   # phải có đủ 3 file
```

Copy `backend/.env.deploy` (đã điền) lên server, ví dụ từ máy Windows:

```bash
scp -P 2222 backend/.env.deploy ubuntu@103.116.104.4:~/truonghoctructuyen/truonghoctructuyen/backend/
```

Trên server:

```bash
echo "APP_ENV=deploy" > backend/.env
chmod 600 backend/.env backend/.env.deploy
```

### Bước 2 — Cho nginx đọc trực tiếp bản build

nginx phục vụ trực tiếp `frontend/dist`, vì vậy sau khi thiết lập ACL một lần, mỗi lần `npm run build` xong là giao diện mới có hiệu lực ngay; không cần chép sang `/var/www`. Chỉ cấp cho `www-data` quyền đi xuyên qua các thư mục cha và quyền đọc bản build, không cấp quyền ghi:

```bash
sudo apt install -y acl
sudo setfacl -m u:www-data:x /home/ubuntu
sudo setfacl -m u:www-data:x /home/ubuntu/truonghoctructuyen
sudo setfacl -m u:www-data:x /home/ubuntu/truonghoctructuyen/truonghoctructuyen
sudo setfacl -m u:www-data:x /home/ubuntu/truonghoctructuyen/truonghoctructuyen/frontend
mkdir -p frontend/dist
sudo setfacl -R -m u:www-data:rX frontend/dist
sudo setfacl -R -d -m u:www-data:rX frontend/dist
```

Kiểm tra sau khi build:

```bash
sudo -u www-data test -r "$PWD/frontend/dist/index.html" && echo "nginx đọc được frontend"
```

### Bước 3 — Build, chạy backend bằng pm2

```bash
bash deploy/update.sh
```

Script này: build giao diện trực tiếp trong `frontend/dist` → cài thư viện backend → `pm2 startOrReload ecosystem.config.cjs` (`teacher-api` và `teacher-web`) → `pm2 save` → kiểm tra hai cổng. Backend production **không tự chạy migration**. Chỉ chạy `cd backend && npm run migrate` khi chủ dự án yêu cầu.

Lần đầu chạy, kiểm tra qua tên miền có thể báo lỗi vì nginx/TLS chưa được cấu hình — làm tiếp bước 4.

Kiểm tra backend:

```bash
pm2 status                                   # teacher-api: online (cùng với 2 tiến trình scoreboard)
pm2 logs teacher-api --lines 20              # có dòng: Teacher Workspace API [deploy]: http://0.0.0.0:8601
curl http://127.0.0.1:8601/api/health        # {"ok":true}
pm2 logs teacher-web --lines 20              # có dòng: Frontend: http://0.0.0.0:8602
curl http://127.0.0.1:8602/                  # index.html
curl http://127.0.0.1:8602/api/health        # {"ok":true}, proxy sang backend
```

### Bước 4 — Cấu hình nginx

```bash
sudo cp deploy/nginx/truonghoctructuyen.conf /etc/nginx/sites-available/truonghoctructuyen
sudo ln -s /etc/nginx/sites-available/truonghoctructuyen /etc/nginx/sites-enabled/truonghoctructuyen
sudo nginx -t                                # PHẢI báo "syntax is ok" và "test is successful"
sudo systemctl reload nginx
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d lophoctructuyen.com.vn -d www.lophoctructuyen.com.vn
```

Nếu `nginx -t` báo lỗi: **không reload**, gỡ liên kết vừa tạo (`sudo rm /etc/nginx/sites-enabled/truonghoctructuyen`) để nginx giữ nguyên cấu hình cũ, rồi kiểm tra lại.

Kiểm tra:

```bash
sudo ss -lntp | grep -E ':(80|443)'
curl -I https://lophoctructuyen.com.vn/
curl https://lophoctructuyen.com.vn/api/health # {"ok":true}
curl -I http://127.0.0.1/                    # trang bảng điểm cổng 80 vẫn chạy như cũ
```

### Bước 5 — Tường lửa và OPNsense

```bash
sudo ufw status
```

- `Status: inactive` → không cần làm gì.
- `Status: active` → trong giai đoạn tạm thời cho phép TCP `8601` và `8602`; giới hạn source IP nếu có thể.

Trên OPNsense trong giai đoạn tạm thời: chuyển TCP `103.116.104.4:8601 → 172.20.0.2:8601` và `103.116.104.4:8602 → 172.20.0.2:8602`. Việc dùng cổng `80/443`, Certbot trên VM và URL HTTPS chuẩn được hoãn đến khi có reverse proxy trung tâm trong backlog.

### Bước 6 — Tự khởi động cùng máy ảo

Trang bảng điểm đã chạy bằng pm2, nên nhiều khả năng `pm2 startup` đã được cấu hình. Kiểm tra:

```bash
systemctl is-enabled pm2-ubuntu              # "enabled" → đã có, chỉ cần pm2 save (update.sh đã chạy)
```

Nếu chưa có: chạy `pm2 startup`, rồi chạy đúng lệnh `sudo env PATH=...` mà nó in ra, sau đó `pm2 save`.

`pm2 save` lưu **toàn bộ** danh sách tiến trình đang chạy (cả scoreboard lẫn `teacher-api`), nên chỉ chạy khi các tiến trình scoreboard đang `online` như bình thường.

### Bước 7 — Đăng nhập

Mở **https://lophoctructuyen.com.vn**, đăng nhập tài khoản quản trị mặc định:

| Email | Mật khẩu |
|---|---|
| `admin@lophoctructuyen.com.vn` | `Admin@123` |

Hệ thống bắt đổi mật khẩu ngay lần đầu. Sau đó vào **Người dùng** đổi email admin thành email thật.

> **Không chạy `npm run seed` trên server** (tạo tài khoản demo mật khẩu `12345678`). Với `APP_ENV=deploy` lệnh này đã bị chặn.

## 5. Cập nhật code

```bash
cd ~/truonghoctructuyen/truonghoctructuyen
bash deploy/update.sh
```

Backend không tự chạy migration production. Khi có migration đã được duyệt, chạy riêng trước khi reload backend:

```bash
cd ~/truonghoctructuyen/truonghoctructuyen/backend
npm run migrate
```

Không thêm lệnh migration vào `deploy/update.sh`.

| Thay đổi | Lệnh |
|---|---|
| Code mới (git) | `bash deploy/update.sh` |
| Code đã copy tay, không dùng git | `SKIP_PULL=1 bash deploy/update.sh` |
| Chỉ sửa `backend/.env.deploy` | `pm2 restart teacher-api` |
| Sửa cấu hình nginx | `sudo cp deploy/nginx/truonghoctructuyen.conf /etc/nginx/sites-available/truonghoctructuyen && sudo nginx -t && sudo systemctl reload nginx` |

### Lệnh hay dùng

| Lệnh | Tác dụng |
|---|---|
| `pm2 status` | Trạng thái các tiến trình |
| `pm2 logs teacher-api` | Log backend: lỗi, email (khi chưa cấu hình SMTP) |
| `pm2 restart teacher-api` | Khởi động lại backend |
| `sudo tail -f /var/log/nginx/access.log` | Truy cập qua nginx |
| `sudo tail -f /var/log/nginx/error.log` | Lỗi nginx (502, không đọc được file…) |

## 6. Bảo mật

- **Không mở PostgreSQL ra Internet.** Backend kết nối qua `127.0.0.1:8507`. Quản trị database từ xa bằng SSH tunnel:
  ```bash
  ssh -p 2222 -L 15432:127.0.0.1:8507 ubuntu@103.116.104.4   # rồi kết nối tới localhost:15432 trên máy bạn
  ```
  PostgreSQL hiện nghe trên mọi địa chỉ — xem [SERVER.md](SERVER.md) mục 5.
- HTTPS chuẩn tại `lophoctructuyen.com.vn` đang pending reverse proxy trung tâm và ACME trong backlog. Mô hình `8601/8602` hiện tại chỉ là giải pháp tạm thời.
- Nút **"Chụp bài"** vẫn mở được camera điện thoại qua HTTP (dùng ô chọn ảnh của hệ điều hành).
- Ảnh bài làm phục vụ qua `/uploads/<tên-ngẫu-nhiên>`: không đoán được tên nhưng không cần đăng nhập để xem.

## 7. Sao lưu

Sao lưu định kỳ **database** và thư mục **`backend/uploads`** (ảnh bài làm, học liệu):

```bash
pg_dump "postgres://truonghoc_app:<mat-khau-db>@127.0.0.1:8507/truonghoctructuyen" -Fc -f backup_$(date +%F).dump
tar czf uploads_$(date +%F).tar.gz -C ~/truonghoctructuyen/truonghoctructuyen/backend uploads
```

Phục hồi database: `pg_restore -d "<DATABASE_URL>" --clean backup_<ngay>.dump`.

## 8. Xử lý sự cố

| Hiện tượng | Kiểm tra |
|---|---|
| Không mở được trang từ ngoài, nhưng `curl http://127.0.0.1:8602` trong máy ảo chạy | Luật chuyển cổng OPNsense; `sudo ufw status` |
| `curl http://127.0.0.1:8602` không kết nối được | Kiểm tra `pm2 status`, `pm2 logs teacher-web --lines 50`, `sudo ss -lntp \| grep 8602` |
| **502 Bad Gateway** | Backend không chạy: `pm2 status`, `pm2 logs teacher-api --lines 50` |
| **403 Forbidden** / **404** ở trang chủ | Kiểm tra `frontend/dist/index.html`, ACL bằng `sudo -u www-data test -r frontend/dist/index.html`, rồi chạy lại `bash deploy/update.sh` |
| **413 Request Entity Too Large** khi tải ảnh | Tăng `client_max_body_size` trong file nginx |
| **504 Gateway Timeout** khi chấm AI / tạo đề | Tăng `proxy_read_timeout` trong file nginx |
| `teacher-api` khởi động lại liên tục | `pm2 logs teacher-api --lines 50`: sai `DATABASE_URL` / mật khẩu DB, thiếu `backend/.env.deploy`, hoặc `backend/.env` không phải `APP_ENV=deploy` |
| `password authentication failed for user "truonghoc_app"` | Sai mật khẩu, hoặc mật khẩu có ký tự đặc biệt chưa mã hóa URL |
| Đăng nhập được nhưng giao diện cũ sau khi cập nhật | Tải lại trang (Ctrl+F5); kiểm tra `update.sh` chạy hết không lỗi |
| AI báo "chưa được cấu hình" | `OPENAI_API_KEY` trong `.env.deploy`, rồi `pm2 restart teacher-api` |
| Không nhận được email | Xem [EMAIL.md](EMAIL.md) mục Xử lý sự cố |

### Frontend Node trên cổng 8602

Đây là phương án tạm thời đang sử dụng và đã có trong `ecosystem.config.cjs`. Nếu cần khởi chạy riêng để chẩn đoán:

```bash
(cd frontend && npm ci && npm run build)
PORT=8602 API_TARGET=http://127.0.0.1:8601 pm2 start frontend/server.js --name teacher-web
pm2 save
```
