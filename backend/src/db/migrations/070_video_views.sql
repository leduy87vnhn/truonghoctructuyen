-- Mỗi lần người dùng click để mở video được ghi nhận là một lượt xem.
CREATE TABLE IF NOT EXISTS video_views (
  id bigserial PRIMARY KEY,
  visitor_id text,
  member_id uuid REFERENCES users(id) ON DELETE SET NULL,
  path text NOT NULL DEFAULT '/',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS video_views_created_at ON video_views(created_at DESC);
