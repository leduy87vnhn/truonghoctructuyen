-- 034: Mỗi đề có một mã chia sẻ (bên cạnh id nội bộ), dạng DE-XXXXXX, không trùng trên toàn hệ thống.
-- Giáo viên khác nhập mã trong Kho đề thi để xem và sao chép đề đã xuất bản.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS share_code text;

CREATE OR REPLACE FUNCTION gen_exam_share_code() RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- bỏ 0/O, 1/I để dễ đọc
  code text;
BEGIN
  LOOP
    code := 'DE-';
    FOR i IN 1..6 LOOP
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM exams WHERE share_code = code);
  END LOOP;
  RETURN code;
END $$;

CREATE OR REPLACE FUNCTION exams_set_share_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.share_code IS NULL THEN NEW.share_code := gen_exam_share_code(); END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS exams_share_code ON exams;
CREATE TRIGGER exams_share_code BEFORE INSERT ON exams FOR EACH ROW EXECUTE FUNCTION exams_set_share_code();

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM exams WHERE share_code IS NULL LOOP
    UPDATE exams SET share_code = gen_exam_share_code() WHERE id = r.id;
  END LOOP;
END $$;

ALTER TABLE exams ALTER COLUMN share_code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS exams_share_code_unique ON exams(share_code);
