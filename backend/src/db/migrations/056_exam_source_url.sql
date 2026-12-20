-- Thêm cột source_url cho exams: lưu link nguồn đề khi import từ web công khai.
-- Dùng để (1) chống tạo trùng khi chạy import lại (idempotency theo URL nguồn),
-- (2) ghi công nguồn / dẫn học sinh-giáo viên về đề gốc, (3) crawl lại & cập nhật về sau.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS source_url text;
CREATE INDEX IF NOT EXISTS exams_source_url ON exams(source_url) WHERE source_url IS NOT NULL;