ALTER TABLE assignments ADD COLUMN IF NOT EXISTS public_token uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS assignments_public_token ON assignments(public_token);
ALTER TABLE students ADD COLUMN IF NOT EXISTS is_guest boolean NOT NULL DEFAULT false;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS claimed_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS guest_access_hash text;
ALTER TABLE submission_versions ALTER COLUMN submitted_by DROP NOT NULL;
ALTER TABLE file_assets ADD COLUMN IF NOT EXISTS public_submission_id uuid REFERENCES submissions(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS file_assets_public_submission ON file_assets(public_submission_id) WHERE public_submission_id IS NOT NULL;
