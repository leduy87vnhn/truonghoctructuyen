-- 065: Phát phim dạng HLS mã hóa AES-128 (chặn tải .mp4). hls_dir: thư mục đoạn video trong MEDIA_DIR,
-- hls_key: khóa giải mã (chỉ cấp qua link ký số cho người đã đăng nhập).
ALTER TABLE cartoon_episodes ADD COLUMN IF NOT EXISTS hls_dir text;
ALTER TABLE cartoon_episodes ADD COLUMN IF NOT EXISTS hls_key bytea;
ALTER TABLE cartoon_episodes ADD COLUMN IF NOT EXISTS hls_ready_at timestamptz;
