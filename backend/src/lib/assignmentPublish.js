// Giao bài v2: tạo bài giao có phiên bản bất biến, gán cho học sinh, tạo cột điểm, thông báo.
import crypto from 'node:crypto';
import { badRequest } from './http.js';
import { loadExamQuestions } from './grading.js';
import { assertTermAvailable, ensureAssignmentAssessment, ensureClassContext, examQuestionToAssignment, notifyLearners } from './learning.js';
import { round2 } from './util.js';

const fmtDue = (d) => (d ? `Hạn nộp: ${new Date(d).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}` : 'Không giới hạn thời gian nộp');

/** Gửi thông báo "bài mới" cho học sinh và phụ huynh của các người nhận. */
export async function notifyAssignmentPublished(db, { assignment, enrollmentIds }) {
  const { rows } = await db.query(`SELECT student_id FROM class_enrollments WHERE id = ANY($1::uuid[])`, [enrollmentIds]);
  return notifyLearners(db, {
    studentIds: rows.map((r) => r.student_id),
    workspaceId: assignment.workspace_id,
    type: 'assignment',
    title: `Bài mới: ${assignment.title}`,
    guardianTitle: (child) => `${child || 'Con'} có bài mới: ${assignment.title}`,
    body: fmtDue(assignment.due_at),
    link: `/s/assignments/${assignment.id}`,
  });
}

/**
 * Giao một đề thi cho một lớp: sao chép câu hỏi của đề thành phiên bản bài giao,
 * gán cho mọi học sinh đang học, tạo cột điểm trong bảng điểm và thông báo.
 */
export async function publishExamToClass(db, { exam, classId, user, workspaceId, title, instructions, dueAt, allowLate = true, addToGradebook = true, gradeCategory = 'assignment' }) {
  const context = await ensureClassContext(db, classId, user.id);
  assertTermAvailable(context.term);
  if (!context.subjectClass) throw badRequest('SUBJECT_CLASS_REQUIRED');
  const enrollments = (await db.query(`SELECT id FROM class_enrollments WHERE class_id = $1 AND status = 'active'`, [classId])).rows;
  const questions = await loadExamQuestions(db, exam.id);
  const assignment = (await db.query(
    `INSERT INTO assignments(workspace_id, exam_id, class_id, subject_class_id, term_id, title, instructions, mode, due_at, allow_late, late_policy, status, created_by, content_origin)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'online',$8,$9,$10,'DRAFT',$11,$12) RETURNING *`,
    [workspaceId, exam.id, classId, context.subjectClass.id, context.term.id, title || exam.title, instructions ?? null, dueAt ?? null, allowLate, allowLate ? 'ALLOW_MARK_LATE' : 'BLOCK', user.id, exam.content_origin || 'MANUAL'],
  )).rows[0];
  const content = {
    blocks: [],
    instructions: instructions || exam.description || '',
    examId: exam.id,
    durationMinutes: exam.duration_minutes ?? null,
  };
  const version = (await db.query(
    `INSERT INTO assignment_versions(assignment_id, version, content, created_by, confirmed_at) VALUES ($1,1,$2,$3,now()) RETURNING *`,
    [assignment.id, JSON.stringify(content), user.id],
  )).rows[0];
  let total = 0;
  for (let i = 0; i < questions.length; i += 1) {
    const q = examQuestionToAssignment(questions[i]);
    total += q.maxPoints;
    await db.query(
      `INSERT INTO assignment_questions(version_id, stable_key, ordinal, content, max_points, answer_key, rubric) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [version.id, crypto.randomUUID(), i + 1, JSON.stringify(q.content), q.maxPoints, q.answerKey === null ? null : JSON.stringify(q.answerKey), q.rubric === null ? null : JSON.stringify(q.rubric)],
    );
  }
  for (const e of enrollments) {
    await db.query(`INSERT INTO assignment_recipients(assignment_id, enrollment_id, assigned_version_id) VALUES ($1,$2,$3)`, [assignment.id, e.id, version.id]);
  }
  const published = (await db.query(
    `UPDATE assignments SET status = 'PUBLISHED', current_version_id = $2, row_version = row_version + 1, updated_at = now() WHERE id = $1 RETURNING *`,
    [assignment.id, version.id],
  )).rows[0];
  if (addToGradebook) await ensureAssignmentAssessment(db, published, { maxScore: round2(total) || 10, userId: user.id, category: gradeCategory });
  const notified = await notifyAssignmentPublished(db, { assignment: published, enrollmentIds: enrollments.map((e) => e.id) });
  return { ...published, question_count: questions.length, total_points: round2(total), recipients: enrollments.length, notified };
}
