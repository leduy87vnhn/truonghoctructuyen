// Chính sách lưu trữ ảnh upload theo hạng tài khoản (worker gọi purgeExpiredImages định kỳ):
//   - FREE (hoặc không có subscription ACTIVE / khách không đăng nhập): ảnh trên freeDays ngày  → xóa (mặc định 30)
//   - VIP: ảnh trên vipDays ngày → xóa (mặc định 365)
//   - SUPER_VIP: không bao giờ xóa
// Hạng được xác định theo subscription ACTIVE hiện tại của người upload tại thời điểm dọn
// (nâng gói → ảnh cũ được bảo vệ; gói hết hạn → trở lại chuẩn FREE).
// Chỉ áp dụng cho ảnh (mime_type LIKE 'image/%'). Loại trừ tài liệu bắt buộc / nội dung bài giao:
//   payment_evidence, school_verification_documents, ocr_results.private_asset_id (FK RESTRICT),
//   assignment_attachments (nội dung đề/giao bài của giáo viên, FK RESTRICT).
// Ảnh bài nộp v2 (submission_attachments) được gỡ khỏi revision trước khi xóa asset;
// ảnh v1 trong jsonb submissions.attachments và mảng images của
// self_grading_sessions / self_study_attempts được dọn tham chiếu tương ứng.
import { config } from '../config.js';
import { pool, tx } from '../db/pool.js';
import { deleteUploadFiles } from './uploads.js';

const CANDIDATES_SQL = `
  WITH candidate AS (
    SELECT f.id, f.storage_path, f.created_at, COALESCE(sub.code, 'FREE') AS plan_code
    FROM file_assets f
    LEFT JOIN LATERAL (
      SELECT p.code
      FROM account_subscriptions s
      JOIN plan_versions v ON v.id = s.plan_version_id
      JOIN subscription_plans p ON p.id = v.plan_id
      WHERE s.account_id = f.uploaded_by
        AND s.state = 'ACTIVE'
        AND s.starts_at <= now()
        AND (s.ends_at IS NULL OR s.ends_at > now())
      ORDER BY s.starts_at DESC
      LIMIT 1
    ) sub ON true
    WHERE f.mime_type LIKE 'image/%'
      AND NOT EXISTS (SELECT 1 FROM payment_evidence e WHERE e.asset_id = f.id)
      AND NOT EXISTS (SELECT 1 FROM school_verification_documents d WHERE d.file_id = f.id)
      AND NOT EXISTS (SELECT 1 FROM assignment_attachments aa WHERE aa.file_id = f.id)
      AND NOT EXISTS (SELECT 1 FROM ocr_results o WHERE o.private_asset_id = f.id)
  )
  SELECT id, storage_path, plan_code FROM candidate
  WHERE (plan_code = 'FREE' AND created_at < now() - ($1 || ' days')::interval)
     OR (plan_code = 'VIP' AND created_at < now() - ($2 || ' days')::interval)
  ORDER BY created_at
  LIMIT $3`;

/** Danh sách ảnh đã quá thời hạn lưu giữ theo hạng của người upload. */
export async function findExpiredImageAssets({ freeDays, vipDays, limit } = {}) {
  const f = freeDays ?? config.uploadRetention.freeDays;
  const v = vipDays ?? config.uploadRetention.vipDays;
  const l = limit ?? config.uploadRetention.batchLimit;
  return pool.query(CANDIDATES_SQL, [f, v, l]);
}

/**
 * Xóa ảnh hết hạn theo gói: gỡ tham chiếu trong DB (transaction) rồi xóa file trên đĩa.
 * An toàn khi chạy lại (idempotent): file đã mất được bỏ qua.
 */
export async function purgeExpiredImages(options = {}) {
  const { rows } = await findExpiredImageAssets(options);
  if (!rows.length) return { files: 0, paths: [] };
  const ids = rows.map((r) => r.id);
  const paths = rows.map((r) => r.storage_path);
  const urls = paths.map((p) => `/uploads/${p}`);
  await tx(async (c) => {
    // Ảnh bài nộp v2: gỡ khỏi revision rồi mới xóa asset (submission_attachments.file_id là RESTRICT).
    await c.query(`DELETE FROM submission_attachments WHERE file_id = ANY($1::uuid[])`, [ids]);
    await c.query(`DELETE FROM file_assets WHERE id = ANY($1::uuid[])`, [ids]);
    // Ảnh bài nộp v1 nằm trong jsonb submissions.attachments ([{file_id,url,name}]): lọc phần tử theo file_id.
    await c.query(
      `UPDATE submissions SET attachments = (
         SELECT COALESCE(jsonb_agg(t.e ORDER BY t.ord), '[]'::jsonb)
         FROM jsonb_array_elements(attachments) WITH ORDINALITY AS t(e, ord)
         WHERE COALESCE(t.e->>'file_id', '') <> ALL($1::text[])
       )
       WHERE jsonb_typeof(attachments) = 'array'
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(attachments) AS t(e) WHERE t.e->>'file_id' = ANY($1::text[]))`,
      [ids.map(String)],
    );
    // "Chấm bài tự do" & "Tự ôn tập": gỡ URL ảnh đã purge khỏi mảng text[] (giữ lại phần phân tích AI).
    await c.query(
      `UPDATE self_grading_sessions SET images = ARRAY(SELECT u FROM unnest(images) u WHERE u <> ALL($1::text[])) WHERE images && $1::text[]`,
      [urls],
    );
    await c.query(
      `UPDATE self_study_attempts SET images = ARRAY(SELECT u FROM unnest(images) u WHERE u <> ALL($1::text[])) WHERE images && $1::text[]`,
      [urls],
    );
  });
  await deleteUploadFiles(paths);
  return { files: ids.length, paths };
}