-- 022: Fix AI routing policy cho FREE plan + Tạo chat rooms cho các lớp học
-- Chạy: psql $DATABASE_URL < backend/src/db/migrations/022_fix_ai_routing_chat_rooms.sql

-- ── Fix 1: Thêm ai_routing_policies cho FREE plan ────────────────────────────
-- Cho phép ASSIST_TEXT (dùng trong trang /ai - AI Assistant)
INSERT INTO ai_routing_policies(plan_version_id, capability, provider, model, quota_units)
SELECT v.id, 'ASSIST_TEXT', 'OPENAI', 'gpt-5.4', 1000
FROM plan_versions v
JOIN subscription_plans p ON p.id = v.plan_id
WHERE p.code = 'FREE' AND v.status = 'ACTIVE'
ON CONFLICT (plan_version_id, capability) DO NOTHING;

-- Cho phép GRADE_TEXT (dùng cho AI chấm bài)
INSERT INTO ai_routing_policies(plan_version_id, capability, provider, model, quota_units)
SELECT v.id, 'GRADE_TEXT', 'OPENAI', 'gpt-5.4', 500
FROM plan_versions v
JOIN subscription_plans p ON p.id = v.plan_id
WHERE p.code = 'FREE' AND v.status = 'ACTIVE'
ON CONFLICT (plan_version_id, capability) DO NOTHING;

-- ── Fix 2: Tạo CLASS chat rooms cho tất cả các lớp học hiện có ────────────────
INSERT INTO chat_rooms(kind, scope_id)
SELECT 'CLASS', id FROM classes
ON CONFLICT (kind, scope_id) WHERE scope_id IS NOT NULL DO NOTHING;

-- ── Fix 3: Thêm giáo viên vào phòng chat với vai trò MODERATOR ────────────────
INSERT INTO chat_members(room_id, account_id, role, joined_seq)
SELECT cr.id, ct.user_id, 'MODERATOR', cr.next_seq
FROM chat_rooms cr
JOIN classes c ON c.id = cr.scope_id
JOIN class_teachers ct ON ct.class_id = c.id
WHERE cr.kind = 'CLASS'
ON CONFLICT (room_id, account_id) DO NOTHING;

-- ── Fix 4: Thêm học sinh (có tài khoản) vào phòng chat với vai trò MEMBER ─────
INSERT INTO chat_members(room_id, account_id, role, joined_seq)
SELECT cr.id, s.user_id, 'MEMBER', cr.next_seq
FROM chat_rooms cr
JOIN classes c ON c.id = cr.scope_id
JOIN class_enrollments ce ON ce.class_id = c.id
JOIN students s ON s.id = ce.student_id
WHERE cr.kind = 'CLASS'
  AND s.user_id IS NOT NULL
  AND ce.status = 'active'
ON CONFLICT (room_id, account_id) DO NOTHING;

-- ── Kiểm tra kết quả ──────────────────────────────────────────────────────────
SELECT 'ai_routing_policies' AS table_name, count(*) AS rows FROM ai_routing_policies
UNION ALL
SELECT 'chat_rooms (CLASS)', count(*) FROM chat_rooms WHERE kind = 'CLASS'
UNION ALL
SELECT 'chat_members', count(*) FROM chat_members;
