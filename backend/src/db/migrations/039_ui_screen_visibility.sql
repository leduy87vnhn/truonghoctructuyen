-- Global screen visibility for non-system-admin accounts.
-- Missing rows are treated as visible, preserving the current UI by default.
CREATE TABLE ui_screen_settings (
  screen_key text PRIMARY KEY,
  visible_to_users boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO ui_screen_settings(screen_key, visible_to_users) VALUES
  ('dashboard', true), ('classes', true), ('students', true), ('schools', true),
  ('identity', true), ('teaching', true), ('calendar', true),
  ('question_bank', true), ('exam_bank', true), ('ai_exam', true),
  ('assignments', true), ('grading', true), ('reports', true),
  ('notifications', true), ('chat', true), ('ai_assistant', true),
  ('organization', true), ('workspaces', true), ('subscription', true),
  ('settings', true), ('student_home', true), ('student_classes', true),
  ('student_grades', true), ('student_assignments', true)
ON CONFLICT (screen_key) DO NOTHING;
