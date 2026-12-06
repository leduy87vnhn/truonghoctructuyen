# Ẩn tài liệu nội bộ khỏi repo public

Repo `github.com/leduy87vnhn/truonghoctructuyen` đang để **public**. Với repo public, không thể khóa riêng một thư mục: ai xem được repo đều tải được mọi file, kể cả trong lịch sử commit.

## Vì sao cần làm

Thư mục `docs/` chứa thông tin hạ tầng mà kẻ tấn công rất muốn có:

| File | Thông tin nhạy cảm |
|---|---|
| [SERVER.md](SERVER.md) | IP public, cổng SSH `2222`, cổng PostgreSQL `8507`, danh sách cổng mở, user `ubuntu`, các rủi ro bảo mật chưa xử lý |
| [DEPLOY.md](DEPLOY.md) | Đường dẫn thư mục trên server, tên database, tên user database |
| [EMAIL.md](EMAIL.md) | Cấu hình mail |

Trang web **không** làm lộ `docs/`, vì nginx chỉ phục vụ `/var/www/truonghoctructuyen` (bản build của frontend). Rủi ro chỉ nằm ở repo.

Các file `.env*` (mật khẩu database, `JWT_SECRET`, OpenAI key) đã nằm trong `.gitignore`, không có trên GitHub.

---

## Cách 1 (khuyên dùng): chuyển repo sang Private

Toàn bộ code và tài liệu được bảo vệ, lịch sử commit cũ cũng được bảo vệ, và `deploy/update.sh` chạy như cũ.

### 1. Đổi chế độ repo

GitHub → repo → **Settings → General → Danger Zone → Change visibility → Make private**.

### 2. Cấp quyền đọc repo cho server (deploy key)

Sau khi chuyển sang Private, server không `git pull` không cần đăng nhập được nữa. Tạo cho server một khóa SSH riêng, chỉ có quyền đọc đúng repo này.

**Trên server** (user `ubuntu`):
```bash
ssh-keygen -t ed25519 -f ~/.ssh/truonghoc_deploy -N "" -C "hbsf-web deploy"
cat ~/.ssh/truonghoc_deploy.pub
```

Copy dòng in ra (bắt đầu bằng `ssh-ed25519`), rồi trên GitHub → repo → **Settings → Deploy keys → Add deploy key**:
- Title: `hbsf-web`
- Key: dán dòng vừa copy
- **Không** tick *Allow write access*

### 3. Cho server dùng khóa này

```bash
cat >> ~/.ssh/config <<'EOF'

Host github-truonghoc
  HostName github.com
  User git
  IdentityFile ~/.ssh/truonghoc_deploy
  IdentitiesOnly yes
EOF
chmod 600 ~/.ssh/config

cd ~/truonghoctructuyen/truonghoctructuyen
git remote set-url origin git@github-truonghoc:leduy87vnhn/truonghoctructuyen.git
git pull        # lần đầu hỏi "Are you sure you want to continue connecting" → gõ yes
```

`git pull` chạy được là xong. Từ giờ cập nhật vẫn chỉ cần `bash deploy/update.sh`.

### 4. Máy Windows

Máy Windows đã đăng nhập GitHub bằng tài khoản chủ repo nên vẫn push và pull bình thường, không cần làm gì thêm.

---

## Cách 2: giữ repo public, đưa `docs/` ra khỏi git

Dùng cách này nếu muốn code vẫn công khai.

### 1. Gỡ `docs/` khỏi git (file vẫn giữ trên máy)

Trên máy Windows, tại thư mục project:
```bash
echo "docs/" >> .gitignore
git rm -r --cached docs
```

Sửa các liên kết tới `docs/` trong `README.md`, vì chúng sẽ thành liên kết hỏng trên GitHub. Ví dụ đổi thành câu "Tài liệu triển khai lưu nội bộ".

```bash
git add .gitignore README.md
git commit -m "Gỡ tài liệu nội bộ khỏi repo"
git push
```

### 2. Lưu tài liệu ở chỗ riêng

Ví dụ một repo private khác chỉ chứa tài liệu, hoặc thư mục trên máy kèm bản sao lưu.

Trên server, `git pull` sẽ **xóa** thư mục `docs/` trong thư mục code. Điều này không ảnh hưởng tới việc chạy web.

### 3. Xóa `docs/` khỏi lịch sử commit (nên làm)

Bước 1 chỉ gỡ thư mục khỏi các commit **mới**. Các commit cũ vẫn chứa `docs/`, và ai cũng xem được trên GitHub. Muốn xóa hẳn:

```bash
pip install git-filter-repo
# Làm trên một bản clone mới, KHÔNG làm trên thư mục đang code
git clone https://github.com/leduy87vnhn/truonghoctructuyen.git repo-clean
cd repo-clean
git filter-repo --path docs --invert-paths
git remote add origin https://github.com/leduy87vnhn/truonghoctructuyen.git
git push --force --all
```

Sau khi push force:
- Trên server, chạy: `git fetch && git reset --hard origin/main`. Các file `.env*` không nằm trong git nên không bị mất.
- Trên máy Windows: clone lại, hoặc chạy cùng lệnh trên. Nhớ sao lưu `backend/.env*` và `docs/` trước.
- Ai đã clone hoặc fork **trước đó** vẫn giữ bản cũ. Coi như thông tin cũ đã lộ (xem phần dưới).

---

## Dù chọn cách nào, nên làm thêm

Coi như IP, cổng và cấu hình đã từng công khai. Nên làm các việc sau:

1. **Đóng cổng database 8507 ra Internet** (xem [SERVER.md](SERVER.md) mục 5):
   - Trên OPNsense, tắt luật NAT và luật Firewall của cổng 8507.
   - Trên server: `sudo ufw delete allow 8507/tcp`.
2. **Đặt mật khẩu mạnh** cho user `postgres` nếu nó có mật khẩu đăng nhập qua mạng.
3. **SSH**: chỉ đăng nhập bằng khóa, tắt đăng nhập bằng mật khẩu (`PasswordAuthentication no` trong `/etc/ssh/sshd_config`, rồi `sudo systemctl reload ssh`). **Kiểm tra đăng nhập bằng khóa chạy được trước khi tắt**, không thì sẽ tự khóa mình ở ngoài.
4. Đổi mật khẩu admin web khác `Admin@123` (hệ thống đã bắt đổi ở lần đăng nhập đầu).
