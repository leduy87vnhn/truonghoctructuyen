-- Server may already have applied the original 002_admin_email.sql.
-- Keep this migration idempotent so fresh and existing pre-launch databases converge.

ALTER TABLE email_logs
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS correlation_id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS provider_message_id text;

ALTER TABLE email_logs DROP CONSTRAINT IF EXISTS email_logs_status_check;
ALTER TABLE email_logs
  ADD CONSTRAINT email_logs_status_check
  CHECK (status IN ('sent','failed','logged','disabled','dry_run'));

UPDATE users
SET email = 'admin@lophoctructuyen.com.vn'
WHERE email = 'admin@teacher.local'
  AND NOT EXISTS (
    SELECT 1 FROM users WHERE email = 'admin@lophoctructuyen.com.vn'
  );
