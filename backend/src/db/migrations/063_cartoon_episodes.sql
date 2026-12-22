-- 063: Bài Giảng Qua Phim Hoạt Hình. Mỗi tập phim thuộc một khối lớp và một bộ môn (danh mục GDPT 2018).
-- Mỗi tập lưu cả file trên server (đường dẫn tương đối trong MEDIA_DIR, theo cấu trúc
-- cartoons/lop-<khối>/<bộ-môn>/tap-<số>.mp4|.jpg|.vtt) lẫn link ngoài (YouTube).
-- Quản trị chọn nguồn phát cho từng tập: video_source = 'server' | 'youtube'.

CREATE TABLE IF NOT EXISTS cartoon_episodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grade_level smallint NOT NULL CHECK (grade_level BETWEEN 1 AND 12),
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  episode_no integer NOT NULL CHECK (episode_no > 0),
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',          -- dòng chú thích nội dung tập phim
  series_title text NOT NULL DEFAULT '',     -- tên bộ phim, vd. "Thế giới quanh em"
  duration_sec integer,
  video_source text NOT NULL DEFAULT 'server' CHECK (video_source IN ('server', 'youtube')),
  video_file text,                           -- vd. cartoons/lop-1/tu-nhien-va-xa-hoi/tap-01.mp4
  video_url text,                            -- link YouTube
  thumbnail_file text,                       -- ảnh bìa 16:9
  subtitle_file text,                        -- phụ đề WebVTT
  status text NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('DRAFT', 'PUBLISHED', 'HIDDEN')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (grade_level, subject_id, episode_no)
);
CREATE INDEX IF NOT EXISTS cartoon_episodes_browse_idx ON cartoon_episodes (grade_level, subject_id, status, episode_no);

INSERT INTO ui_screen_settings(screen_key, visible_to_users)
VALUES ('cartoon_lessons', true) ON CONFLICT (screen_key) DO NOTHING;

-- Tập 1, Tự nhiên và Xã hội lớp 1 (file đặt sẵn trong MEDIA_DIR/cartoons/lop-1/tu-nhien-va-xa-hoi/)
INSERT INTO cartoon_episodes (grade_level, subject_id, episode_no, title, summary, series_title, duration_sec,
                              video_source, video_file, thumbnail_file, subtitle_file, status)
SELECT 1, s.id, 1, 'Tấm ảnh gia đình',
       'Nam cùng robot Bíp làm trang album về gia đình: giới thiệu bản thân, gọi tên ông bà, bố mẹ, em gái và mối quan hệ; mỗi gia đình có thể khác nhau; biết quan tâm, nói lời yêu thương.',
       'Thế giới quanh em', 206, 'server',
       'cartoons/lop-1/tu-nhien-va-xa-hoi/tap-01.mp4',
       'cartoons/lop-1/tu-nhien-va-xa-hoi/tap-01.jpg',
       'cartoons/lop-1/tu-nhien-va-xa-hoi/tap-01.vtt',
       'PUBLISHED'
  FROM subjects s WHERE s.code = 'NATURE_SOCIETY'
ON CONFLICT (grade_level, subject_id, episode_no) DO NOTHING;
