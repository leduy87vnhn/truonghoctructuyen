-- Lượt truy cập website (trang chủ).
-- Mỗi lượt truy cập được ghi nhận một lần cho mỗi "thiết bị" (visitor_id gửi từ trình duyệt)
-- trong khung giờ VISITS_BUCKET_MINUTES phút. Vì vậy một người mở lại trang chỉ tính 1 lượt
-- nếu ở cùng khung giờ, và tối đa 1 lượt/ngày khi thống kê theo ngày.
CREATE TABLE IF NOT EXISTS site_visits (
  visitor_id  text        NOT NULL,
  path        text        NOT NULL DEFAULT '/',
  bucket      timestamptz NOT NULL,
  visits      integer     NOT NULL DEFAULT 1,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS site_visits_key ON site_visits(visitor_id, bucket);
CREATE INDEX IF NOT EXISTS site_visits_bucket ON site_visits(bucket DESC);
CREATE INDEX IF NOT EXISTS site_visits_path_bucket ON site_visits(path, bucket DESC);