-- 070: Kịch bản / lời thoại cho từng tập Bài Giảng Qua Phim.
-- Mỗi tập lưu một bản lời thoại dạng văn bản (giống file video/kichban/loi_thoai/<lớp>/<môn>/<script_key>.txt),
-- admin đọc, sửa và phê duyệt trên web. Tập chưa có video để ở trạng thái DRAFT (chỉ admin thấy).
ALTER TABLE cartoon_episodes
  ADD COLUMN IF NOT EXISTS script_key text,                                  -- tên file lời thoại, vd. TNXH1_Tap05_Ngoi_nha_an_toan
  ADD COLUMN IF NOT EXISTS script_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS script_status text NOT NULL DEFAULT 'NONE',       -- NONE (chưa có) | PENDING (chờ duyệt) | APPROVED (đã duyệt)
  ADD COLUMN IF NOT EXISTS script_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS script_updated_by uuid REFERENCES users(id) ON DELETE SET NULL, -- NULL: chưa ai sửa trên web
  ADD COLUMN IF NOT EXISTS script_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS script_approved_by uuid REFERENCES users(id) ON DELETE SET NULL;

DO $$ BEGIN
  ALTER TABLE cartoon_episodes ADD CONSTRAINT cartoon_episodes_script_status_chk CHECK (script_status IN ('NONE', 'PENDING', 'APPROVED'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS cartoon_episodes_script_key_uq ON cartoon_episodes (script_key) WHERE script_key IS NOT NULL;
