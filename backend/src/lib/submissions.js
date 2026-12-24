// Bài nộp v2: mỗi lần nộp là một revision bất biến (submission_versions).
// Dùng chung cho học sinh, phụ huynh (nộp thay con) và giáo viên (chấm bài).
import { badRequest, conflict, forbidden, notFound } from './http.js';
import { round2 } from './util.js';
import { gradeAnswers } from './ai.js';
import { fileToDataUrl } from './uploads.js';
import { autoScoreQuestion, notifyClassTeachers, notifyLearners, questionType, writeAssignmentGrade } from './learning.js';
import { withAiQuota } from './subscriptionPolicy.js';

/** Bài nộp kèm bối cảnh: bài giao, người nhận, học sinh, lớp. */
export async function loadSubmission(db, submissionId, { lock = false } = {}) {
  const { rows } = await db.query(
    `SELECT s.*, ar.enrollment_id, ar.assigned_version_id, ar.due_override, ar.status AS recipient_status,
            a.title AS assignment_title, a.due_at, a.late_policy, a.workspace_id, a.subject_class_id, a.term_id, a.status AS assignment_status,
            e.student_id AS enrolled_student_id, e.class_id, st.user_id AS student_user_id, st.full_name AS student_name, st.student_code
       FROM submissions s
       JOIN assignment_recipients ar ON ar.id = s.recipient_id
       JOIN assignments a ON a.id = s.assignment_id
       JOIN class_enrollments e ON e.id = ar.enrollment_id
       JOIN students st ON st.id = e.student_id
      WHERE s.id = $1 ${lock ? 'FOR UPDATE OF s' : ''}`,
    [submissionId],
  );
  if (!rows[0]) throw notFound('SUBMISSION_NOT_FOUND');
  return rows[0];
}

/** Quyền nộp bài: chính học sinh, hoặc phụ huynh có quan hệ ACTIVE và được phép nộp. */
export async function assertCanSubmit(db, sub, user) {
  if (sub.claimed_by_user_id && sub.claimed_by_user_id !== user.id) throw forbidden('SUBMISSION_LOGIN_REQUIRED');
  if (user.accountType === 'student') {
    if (sub.student_user_id !== user.id) throw forbidden('SUBMISSION_ACCESS_DENIED');
    return 'student';
  }
  if (user.accountType === 'parent') {
    const { rows } = await db.query(
      `SELECT sg.can_submit FROM users u JOIN student_guardians sg ON sg.guardian_id = u.person_id AND sg.status = 'ACTIVE'
        WHERE u.id = $1 AND sg.student_id = $2`,
      [user.id, sub.enrolled_student_id],
    );
    if (!rows[0]) throw forbidden('SUBMISSION_ACCESS_DENIED');
    if (!rows[0].can_submit) throw forbidden('GUARDIAN_SUBMIT_DENIED');
    return 'parent';
  }
  throw forbidden('SUBMISSION_ACCESS_DENIED');
}

export async function versionQuestions(db, versionId) {
  return (await db.query(`SELECT * FROM assignment_questions WHERE version_id = $1 ORDER BY ordinal`, [versionId])).rows;
}

/** Câu hỏi cho học sinh/phụ huynh: không lộ đáp án, hướng dẫn chấm. */
export const publicQuestion = (q) => ({
  id: q.id, ordinal: q.ordinal, max_points: q.max_points,
  content: { text: q.content?.text ?? '', type: q.content?.type || 'essay', options: q.content?.options || [] },
});

/** Điểm mới nhất từng câu theo từng nguồn: { [questionId]: { auto, ai, teacher } } */
export async function latestQuestionScores(db, versionId) {
  const { rows } = await db.query(
    `SELECT DISTINCT ON (question_id, source) * FROM submission_question_scores
      WHERE submission_version_id = $1 ORDER BY question_id, source, created_at DESC`,
    [versionId],
  );
  const out = {};
  for (const r of rows) (out[r.question_id] ??= {})[r.source] = { score: Number(r.score), max_score: r.max_score == null ? null : Number(r.max_score), feedback: r.feedback, details: r.details, created_at: r.created_at };
  return out;
}

export async function latestVersion(db, submissionId) {
  return (await db.query(`SELECT * FROM submission_versions WHERE submission_id = $1 ORDER BY revision DESC LIMIT 1`, [submissionId])).rows[0] || null;
}

export async function versionDetail(db, version) {
  if (!version) return null;
  const [answers, files] = await Promise.all([
    db.query(`SELECT question_id, content FROM submission_answers WHERE submission_version_id = $1`, [version.id]),
    db.query(
      `SELECT f.id, f.original_name, f.mime_type, f.storage_path, sa.ordinal FROM submission_attachments sa JOIN file_assets f ON f.id = sa.file_id
        WHERE sa.submission_version_id = $1 ORDER BY sa.ordinal`,
      [version.id],
    ),
  ]);
  const submitter = (await db.query(`SELECT full_name, account_type FROM users WHERE id = $1`, [version.submitted_by])).rows[0];
  return {
    ...version,
    submitted_by_name: submitter?.full_name || null,
    submitted_by_type: submitter?.account_type || null,
    answers: answers.rows.map((a) => ({ questionId: a.question_id, content: a.content })),
    files: files.rows.map((f) => ({ id: f.id, name: f.original_name, mime: f.mime_type, url: `/uploads/${f.storage_path}` })),
  };
}

/** Kết quả học sinh/phụ huynh được xem.
 * - graded: điểm CHÍNH THỨC sau khi giáo viên chấm/duyệt.
 * - ai_suggested: AI đã chấm — điểm tạm tính, CHƯA chính thức, chờ giáo viên duyệt.
 * - ai_processing: AI đang chấm.
 * - submitted: đã nộp, chờ chấm (câu trắc nghiệm đã được hệ thống tính điểm sẵn).
 * Kèm xếp hạng trong lớp, top 3 điểm cao nhất và tư vấn điểm mạnh/điểm yếu. */
export async function learnerResult(db, sub) {
  if (!Number(sub.current_revision) || !['submitted', 'ai_processing', 'ai_suggested', 'graded'].includes(sub.status)) return null;
  const version = await latestVersion(db, sub.id);
  const scores = version ? await latestQuestionScores(db, version.id) : {};
  // Hàng submissions gốc (cổng học sinh) không có cột assigned_version_id → tra qua người nhận.
  let assignedVersionId = sub.assigned_version_id || null;
  if (!assignedVersionId && sub.recipient_id) {
    assignedVersionId = (await db.query(`SELECT assigned_version_id FROM assignment_recipients WHERE id = $1`, [sub.recipient_id])).rows[0]?.assigned_version_id || null;
  }
  const questions = assignedVersionId ? await versionQuestions(db, assignedVersionId) : [];
  const perQuestion = {};
  let total = 0;
  let max = 0;
  for (const q of questions) {
    const qMax = Number(q.max_points || 0);
    max += qMax;
    const src = scores[q.id] || {};
    // Nguồn điểm hiển thị cho người học, ưu tiên: giáo viên > tự động > AI đề xuất.
    const best = src.teacher || src.auto || src.ai;
    if (!best) continue;
    total += Number(best.score);
    perQuestion[q.id] = {
      score: Number(best.score),
      max_score: best.max_score == null ? qMax : Number(best.max_score),
      feedback: best.feedback || null,
      source: src.teacher ? 'teacher' : src.auto ? 'auto' : 'ai',
    };
  }
  const complete = questions.length > 0 && Object.keys(perQuestion).length === questions.length;
  const official = sub.status === 'graded';
  return {
    status: sub.status,
    official,
    pending: !official,
    ai_processing: sub.status === 'ai_processing',
    ai_suggested: sub.status === 'ai_suggested',
    complete,
    // Chưa chính thức: chỉ hiện tổng điểm khi mọi câu đã có điểm (tránh gây hiểu lầm với điểm thiếu).
    final_score: official ? Number(sub.final_score) : complete ? round2(total) : null,
    max_score: official ? Number(sub.max_score) : round2(max),
    comment: official ? sub.teacher_comment : null,
    graded_at: sub.graded_at,
    questions: perQuestion,
    ranking: await classRanking(db, sub),
    advice: buildAdvice(questions, perQuestion),
  };
}

/**
 * Xếp hạng của học sinh trong lớp cho bài giao này.
 * Chỉ bài NỘP ĐỦ ĐIỂM (mọi câu đều có điểm giáo viên/tự động/AI) mới được xếp hạng,
 * quy về thang 10; điểm bằng nhau thì cùng hạng; top = 3 bạn điểm cao nhất.
 */
async function classRanking(db, sub) {
  let classId = sub.class_id || null;
  let enrollmentId = sub.enrollment_id || null;
  if ((!classId || !enrollmentId) && sub.recipient_id) {
    const ctx = (await db.query(
      `SELECT ar.enrollment_id, e.class_id FROM assignment_recipients ar JOIN class_enrollments e ON e.id = ar.enrollment_id WHERE ar.id = $1`,
      [sub.recipient_id],
    )).rows[0];
    classId = classId || ctx?.class_id || null;
    enrollmentId = enrollmentId || ctx?.enrollment_id || null;
  }
  if (!classId) return { rank: null, of: 0, pending: 0, top: [] };
  const rows = (await db.query(
    `SELECT s.id, s.status, s.final_score, s.max_score, s.submitted_at, ar.enrollment_id, st.full_name,
            (SELECT count(*)::int FROM assignment_questions q WHERE q.version_id = ar.assigned_version_id) AS question_count
       FROM submissions s
       JOIN assignment_recipients ar ON ar.id = s.recipient_id
       JOIN class_enrollments e ON e.id = ar.enrollment_id
       JOIN students st ON st.id = e.student_id
      WHERE s.assignment_id = $1 AND e.class_id = $2 AND s.current_revision > 0`,
    [sub.assignment_id, classId],
  )).rows;
  if (!rows.length) return { rank: null, of: 0, pending: 0, top: [] };
  // Điểm mới nhất từng câu của từng bài, cùng thứ tự ưu tiên nguồn như learnerResult.
  const scoreRows = (await db.query(
    `SELECT DISTINCT ON (sv.submission_id, qs.question_id) sv.submission_id, qs.question_id, qs.score
       FROM submission_versions sv
       JOIN submission_question_scores qs ON qs.submission_version_id = sv.id
      WHERE sv.submission_id = ANY($1::uuid[])
      ORDER BY sv.submission_id, qs.question_id,
        CASE qs.source WHEN 'teacher' THEN 1 WHEN 'auto' THEN 2 ELSE 3 END, qs.created_at DESC`,
    [rows.map((r) => r.id)],
  )).rows;
  const agg = new Map();
  for (const r of scoreRows) {
    const m = agg.get(r.submission_id) || { total: 0, count: 0 };
    m.total += Number(r.score);
    m.count += 1;
    agg.set(r.submission_id, m);
  }
  const scored = [];
  let pending = 0;
  for (const r of rows) {
    const m = agg.get(r.id) || { total: 0, count: 0 };
    const max = Number(r.max_score) || 0;
    const eligible = r.question_count > 0 && max > 0 && m.count === r.question_count;
    if (!eligible) { pending += 1; continue; }
    const total = r.status === 'graded' ? Number(r.final_score) : m.total;
    scored.push({ id: r.id, enrollment_id: r.enrollment_id, name: r.full_name, score10: round2((total / max) * 10), submitted_at: r.submitted_at });
  }
  scored.sort((a, b) => b.score10 - a.score10 || new Date(a.submitted_at) - new Date(b.submitted_at));
  const mine = scored.find((x) => x.enrollment_id === enrollmentId);
  const rank = mine ? 1 + scored.filter((x) => x.score10 > mine.score10).length : null;
  const top = scored.slice(0, 3).map((x) => ({ rank: 1 + scored.filter((y) => y.score10 > x.score10).length, name: x.name, score10: x.score10, self: x.enrollment_id === enrollmentId }));
  return { rank, of: scored.length, pending, top };
}

/** Tư vấn điểm mạnh/điểm yếu từ điểm từng câu (≥80% là mạnh, <50% là yếu), kèm nhận xét của AI/giáo viên. */
function buildAdvice(questions, perQuestion) {
  const strengths = [];
  const weaknesses = [];
  for (const q of questions) {
    const r = perQuestion[q.id];
    if (!r) continue;
    const max = Number(r.max_score || 0);
    if (max <= 0) continue;
    const percent = Math.round((Number(r.score) / max) * 100);
    const entry = {
      questionId: q.id, ordinal: q.ordinal,
      text: String(q.content?.text || '').replace(/\s+/g, ' ').trim().slice(0, 140),
      score: Number(r.score), max_score: max, percent, source: r.source, feedback: r.feedback || null,
    };
    if (percent >= 80) strengths.push(entry);
    else if (percent < 50) weaknesses.push(entry);
  }
  strengths.sort((a, b) => b.percent - a.percent);
  weaknesses.sort((a, b) => a.percent - b.percent);
  return { strengths: strengths.slice(0, 5), weaknesses: weaknesses.slice(0, 5) };
}

/**
 * Nộp một revision mới (học sinh, phụ huynh nộp thay, hoặc giáo viên nạp bài thay học sinh).
 * Câu khách quan được TÍNH SẴN điểm để giáo viên xem, nhưng KHÔNG tự chốt:
 * điểm chỉ thành chính thức khi giáo viên bấm "Chấm điểm".
 * asTeacher: giáo viên nạp bài (đã kiểm tra quyền ở route) — được nạp cả khi bài đã đóng hoặc quá hạn.
 */
export async function submitRevision(db, { submissionId, user, answers = [], fileIds = [], assignmentVersionId = null, asTeacher = false, publicAccess = false, replacePrevious = false }) {
  const sub = await loadSubmission(db, submissionId, { lock: true });
  const role = asTeacher ? 'teacher' : publicAccess ? (user ? user.accountType : 'guest') : await assertCanSubmit(db, sub, user);
  if (!asTeacher && user && !sub.claimed_by_user_id) await db.query(`UPDATE submissions SET claimed_by_user_id=$2,guest_access_hash=NULL WHERE id=$1`, [sub.id, user.id]);
  if (asTeacher ? !['PUBLISHED', 'CLOSED'].includes(sub.assignment_status) : sub.assignment_status !== 'PUBLISHED') throw conflict('ASSIGNMENT_CLOSED');
  if (assignmentVersionId && assignmentVersionId !== sub.assigned_version_id) throw badRequest('VERSION_INVALID');
  if (sub.status === 'ai_processing') throw conflict('AI_IN_PROGRESS');
  if (sub.status === 'graded' && !replacePrevious) throw conflict('ALREADY_GRADED');
  const due = sub.due_override || sub.due_at;
  const late = Boolean(due && new Date() > new Date(due));
  if (late && !asTeacher) throw conflict('DUE_PASSED');
  const questions = await versionQuestions(db, sub.assigned_version_id);
  const qids = new Set(questions.map((q) => q.id));
  const given = new Map();
  for (const a of answers) {
    if (!qids.has(a.questionId)) throw badRequest('QUESTION_INVALID');
    given.set(a.questionId, a.content ?? null);
  }
  const hasAnswer = [...given.values()].some((v) => v != null && v !== '' && !(typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => x == null || x === '' || (Array.isArray(x) && !x.length))));
  if (!hasAnswer && !fileIds.length) throw badRequest('EMPTY_SUBMISSION', 'Answer at least one question or attach a photo');
  if (fileIds.length) {
    const ok = await db.query(
      `SELECT count(*)::int n FROM file_assets WHERE id = ANY($1::uuid[]) AND scan_status = 'READY'
         AND (($3::boolean AND public_submission_id=$4) OR (NOT $3::boolean AND uploaded_by=$2))`,
      [fileIds, user?.id || null, publicAccess, sub.id],
    );
    if (ok.rows[0].n !== new Set(fileIds).size) throw badRequest('FILES_INVALID');
  }
  let obsoleteFiles = [];
  if (replacePrevious && Number(sub.current_revision) > 0) {
    const old = await db.query(
      `SELECT f.id,f.storage_path FROM submission_versions sv JOIN submission_attachments sa ON sa.submission_version_id=sv.id
       JOIN file_assets f ON f.id=sa.file_id WHERE sv.submission_id=$1`, [sub.id],
    );
    await db.query(`DELETE FROM submission_question_scores WHERE submission_version_id IN (SELECT id FROM submission_versions WHERE submission_id=$1)`, [sub.id]);
    await db.query(`DELETE FROM submission_answers WHERE submission_version_id IN (SELECT id FROM submission_versions WHERE submission_id=$1)`, [sub.id]);
    await db.query(`DELETE FROM submission_attachments WHERE submission_version_id IN (SELECT id FROM submission_versions WHERE submission_id=$1)`, [sub.id]);
    if (old.rows.length) {
      const removed = await db.query(`DELETE FROM file_assets f WHERE f.id=ANY($1::uuid[])
        AND NOT EXISTS(SELECT 1 FROM ocr_results o WHERE o.private_asset_id=f.id) RETURNING storage_path`, [old.rows.map((x) => x.id)]);
      obsoleteFiles = removed.rows.map((x) => x.storage_path);
    }
    await db.query(`UPDATE ai_grading_runs SET status='STALE',updated_at=now() WHERE submission_version_id IN (SELECT id FROM submission_versions WHERE submission_id=$1) AND status NOT IN ('CANCELLED','STALE')`, [sub.id]);
    await db.query(`DELETE FROM grading_results WHERE submission_id=$1`, [sub.id]);
    await db.query(`UPDATE student_grades SET score=NULL,state='EMPTY',comment=NULL,level=NULL,row_version=row_version+1,updated_at=now()
      WHERE enrollment_id=$1 AND assessment_id IN (SELECT id FROM assessments WHERE assignment_id=$2)`, [sub.enrollment_id, sub.assignment_id]);
  }
  const revision = Number(sub.current_revision) + 1;
  const version = (await db.query(
    `INSERT INTO submission_versions(submission_id, assignment_version_id, revision, submitted_by, is_late) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [sub.id, sub.assigned_version_id, revision, user?.id || null, late],
  )).rows[0];
  for (let i = 0; i < fileIds.length; i += 1) {
    await db.query(`INSERT INTO submission_attachments(submission_version_id, file_id, ordinal) VALUES ($1,$2,$3)`, [version.id, fileIds[i], i + 1]);
  }
  for (const [questionId, content] of given) {
    await db.query(`INSERT INTO submission_answers(submission_version_id, question_id, content) VALUES ($1,$2,$3)`, [version.id, questionId, JSON.stringify(content)]);
  }
  // Tự chấm câu khách quan (chỉ khi bài làm trực tiếp; bài chụp ảnh cần AI/giáo viên đọc)
  let autoScore = 0;
  let maxScore = 0;
  let needsManual = fileIds.length > 0 && !hasAnswer;
  for (const q of questions) {
    maxScore += Number(q.max_points || 0);
    const score = given.has(q.id) || !fileIds.length ? autoScoreQuestion(q, given.get(q.id)) : null;
    if (score === null) { needsManual = true; continue; }
    autoScore += score;
    await db.query(
      `INSERT INTO submission_question_scores(submission_version_id, question_id, source, score, max_score, feedback) VALUES ($1,$2,'auto',$3,$4,$5)`,
      [version.id, q.id, score, q.max_points, score > 0 ? null : 'Chưa đúng'],
    );
  }
  await db.query(
    `UPDATE submissions SET current_revision = $2, status = 'submitted', submitted_at = now(), is_late = $3, auto_score = $4, max_score = $5,
            final_score = NULL, graded_at = NULL, row_version = row_version + 1 WHERE id = $1`,
    [sub.id, revision, late, round2(autoScore), round2(maxScore)],
  );
  await db.query(`UPDATE assignment_recipients SET status = 'SUBMITTED', row_version = row_version + 1 WHERE id = $1`, [sub.recipient_id]);
  if (role !== 'teacher') {
    await notifyClassTeachers(db, {
      classId: sub.class_id, workspaceId: sub.workspace_id, type: 'submission',
      title: `${sub.student_name} đã nộp "${sub.assignment_title}"`,
      body: `${role === 'parent' ? 'Phụ huynh nộp thay' : 'Học sinh nộp'} · lần ${revision}${fileIds.length ? ` · ${fileIds.length} ảnh` : ''}${late ? ' · nộp muộn' : ''}${!needsManual && questions.length ? ' · trắc nghiệm đã tính sẵn điểm, chờ chấm' : ''}`,
      link: `/grading/submissions/${sub.id}`,
    });
    // Bài toàn câu khách quan: hệ thống đã tự tính điểm xong → báo điểm tạm tính ngay
    // (chưa chính thức; điểm chính thức khi giáo viên duyệt).
    if (questions.length && !needsManual) {
      await notifyLearners(db, {
        studentIds: [sub.enrolled_student_id], workspaceId: sub.workspace_id, type: 'graded',
        title: `Đã tính điểm cho "${sub.assignment_title}" — chờ giáo viên duyệt`,
        guardianTitle: (child) => `${child || 'Con'}: đã tính điểm "${sub.assignment_title}" — chờ duyệt`,
        body: `Điểm tạm tính: ${round2(autoScore)}/${round2(maxScore)} · chưa chính thức, chờ giáo viên duyệt`,
        link: `/s/assignments/${sub.assignment_id}`,
      });
    }
  }
  return { ...version, status: 'submitted', auto_score: round2(autoScore), max_score: round2(maxScore), final_score: null, obsoleteFiles };
}

/**
 * Chốt điểm bài nộp: điểm từng câu = điểm giáo viên nhập (nếu có) > điểm AI đã duyệt (nếu dùng) > điểm tự chấm.
 * Ghi điểm vào bảng điểm của lớp và thông báo cho học sinh, phụ huynh.
 */
export async function finalizeGrade(db, { submissionId, scores = [], userId, comment, acceptAi = false, source = 'teacher', expectedRevision = null }) {
  const sub = await loadSubmission(db, submissionId, { lock: true });
  if (sub.status === 'in_progress' || !Number(sub.current_revision)) throw badRequest('NOT_SUBMITTED');
  if (sub.status === 'ai_processing') throw conflict('AI_IN_PROGRESS');
  if (expectedRevision != null && Number(expectedRevision) !== Number(sub.current_revision)) throw conflict('SUBMISSION_REVISION_STALE');
  const version = await latestVersion(db, sub.id);
  const questions = await versionQuestions(db, sub.assigned_version_id);
  const existing = await latestQuestionScores(db, version.id);
  const given = new Map(scores.map((s) => [s.questionId, s]));
  let total = 0;
  let max = 0;
  for (const q of questions) {
    const qMax = Number(q.max_points || 0);
    max += qMax;
    const g = given.get(q.id);
    const prev = existing[q.id] || {};
    let score;
    let feedback = null;
    if (g) {
      if (g.score > qMax) throw badRequest('SCORE_TOO_HIGH', `Question ${q.ordinal}: score exceeds ${qMax}`);
      score = Number(g.score);
      feedback = g.feedback ?? null;
    } else if (prev.teacher) {
      score = prev.teacher.score; feedback = prev.teacher.feedback;
    } else if (acceptAi && prev.ai) {
      score = prev.ai.score; feedback = prev.ai.feedback;
    } else if (prev.auto) {
      score = prev.auto.score; feedback = prev.auto.feedback;
    } else if (prev.ai && source === 'teacher') {
      score = prev.ai.score; feedback = prev.ai.feedback;
    } else {
      throw badRequest('MISSING_SCORES', `Question ${q.ordinal} has no score`);
    }
    total += score;
    const unchanged = prev.teacher && prev.teacher.score === score && (prev.teacher.feedback || null) === (feedback || null);
    if (source !== 'auto' && !unchanged) {
      await db.query(
        `INSERT INTO submission_question_scores(submission_version_id, question_id, source, score, max_score, feedback, created_by) VALUES ($1,$2,'teacher',$3,$4,$5,$6)`,
        [version.id, q.id, score, qMax, feedback, userId],
      );
    }
  }
  total = round2(total);
  max = round2(max);
  await db.query(
    `UPDATE submissions SET status = 'graded', final_score = $2, max_score = $3, teacher_comment = COALESCE($4, teacher_comment), graded_at = now(), graded_by = $5,
            ai_error = NULL, row_version = row_version + 1 WHERE id = $1`,
    [sub.id, total, max, comment ?? null, userId],
  );
  await db.query(`UPDATE assignment_recipients SET status = 'GRADED', row_version = row_version + 1 WHERE id = $1`, [sub.recipient_id]);
  // Quy đổi về thang 10 trên bảng điểm khi tổng điểm bài khác 10.
  const assignment = (await db.query(`SELECT * FROM assignments WHERE id = $1`, [sub.assignment_id])).rows[0];
  const gradebookMax = max > 0 ? max : 10;
  const written = await writeAssignmentGrade(db, {
    // Bài tự chấm không có người chấm: ghi nhận giáo viên đã giao bài là người ghi điểm.
    assignment, enrollmentId: sub.enrollment_id, score: total, maxScore: gradebookMax, userId: userId || assignment.created_by,
    source: acceptAi ? 'AI_REVIEWED' : 'MANUAL', reason: source === 'auto' ? 'Tự chấm bài trắc nghiệm' : acceptAi ? 'Duyệt điểm AI đề xuất' : 'Giáo viên chấm bài',
  });
  // Kèm kết quả + nhận xét chi tiết để email gửi cho phụ huynh/học sinh đủ thông tin.
  const feedbackLines = questions
    .map((q) => {
      const fb = given.get(q.id)?.feedback ?? (existing[q.id]?.teacher?.feedback ?? existing[q.id]?.ai?.feedback) ?? null;
      return { q, fb: String(fb).trim() };
    })
    .filter((x) => x.fb);
  const detailLines = [
    `Điểm chính thức: ${total}/${max}${comment ? ` · Nhận xét: ${String(comment).trim()}` : ''}`,
    ...feedbackLines.map(({ q, fb }) => `Câu ${q.ordinal ?? '?'}: ${fb}`),
  ];
  await notifyLearners(db, {
    studentIds: [sub.enrolled_student_id], workspaceId: sub.workspace_id, type: 'graded',
    title: `Bài "${sub.assignment_title}" đã có điểm`,
    guardianTitle: (child) => `${child || 'Con'}: bài "${sub.assignment_title}" đã có điểm`,
    body: `Điểm chính thức: ${total}/${max} · đã được giáo viên chấm`,
    emailBody: detailLines.join('\n'),
    link: `/s/assignments/${sub.assignment_id}`,
  });
  return { final_score: total, max_score: max, gradebook: written ? { assessment_id: written.assessment.id } : null };
}

/**
 * AI chấm một bài nộp: đọc câu trả lời và ảnh bài làm (nếu có), đề xuất điểm từng câu.
 * Câu khách quan đã tự chấm được giữ nguyên trừ khi bài nộp chỉ có ảnh.
 * Kết quả là ĐỀ XUẤT: giáo viên duyệt (hoặc duyệt hàng loạt) mới thành điểm chính thức.
 */
export async function aiGradeSubmission(db, { submissionId, route, locale = 'vi' }) {
  const sub = await loadSubmission(db, submissionId);
  if (!Number(sub.current_revision)) throw badRequest('NOT_SUBMITTED');
  const version = await latestVersion(db, sub.id);
  const detail = await versionDetail(db, version);
  const questions = await versionQuestions(db, sub.assigned_version_id);
  const existing = await latestQuestionScores(db, version.id);
  const answers = new Map(detail.answers.map((a) => [a.questionId, a.content]));
  const images = [];
  for (const f of detail.files) if ((f.mime || '').startsWith('image/')) images.push(await fileToDataUrl(f.url, f.mime));
  const photoOnly = images.length > 0 && !detail.answers.length;
  const targets = questions.filter((q) => photoOnly || !existing[q.id]?.auto);
  if (!targets.length) return { graded: 0, status: sub.status };
  const subject = (await db.query(`SELECT s.name FROM subject_classes sc JOIN subjects s ON s.id = sc.subject_id WHERE sc.id = $1`, [sub.subject_class_id])).rows[0]?.name;
  const text = (v) => (v && typeof v === 'object' ? (v.text ?? v.choice ?? v.choices ?? v.value ?? null) : v);
  const items = targets.map((q) => ({
    id: q.id, type: questionType(q), content: q.content?.text || '', options: q.content?.options || [],
    correct_answer: q.answer_key && typeof q.answer_key === 'object' && !Array.isArray(q.answer_key) && 'text' in q.answer_key ? q.answer_key.text : q.answer_key,
    rubric: typeof q.rubric === 'string' ? q.rubric : q.rubric ? JSON.stringify(q.rubric) : '',
    points: Number(q.max_points || 0),
    ...(photoOnly ? {} : { answerText: answers.has(q.id) ? (typeof text(answers.get(q.id)) === 'string' ? text(answers.get(q.id)) : JSON.stringify(text(answers.get(q.id)))) : '' }),
  }));
  await db.query(`UPDATE submissions SET status = 'ai_processing', ai_error = NULL WHERE id = $1`, [sub.id]);
  try {
    const results = await gradeAnswers({ items, images, locale, subject, route });
    for (const r of results) {
      const q = targets.find((x) => x.id === r.id);
      await db.query(
        `INSERT INTO submission_question_scores(submission_version_id, question_id, source, score, max_score, feedback, details) VALUES ($1,$2,'ai',$3,$4,$5,$6)`,
        [version.id, r.id, r.score, q.max_points, r.feedback, JSON.stringify({ extracted_answer: r.extracted_answer, confidence: r.confidence, images: images.length })],
      );
    }
    await db.query(`UPDATE submissions SET status = 'ai_suggested' WHERE id = $1`, [sub.id]);
    return { graded: results.length, status: 'ai_suggested', photos: images.length };
  } catch (err) {
    await db.query(`UPDATE submissions SET status = 'submitted', ai_error = $2 WHERE id = $1`, [sub.id, String(err.code || err.message).slice(0, 300)]);
    throw err;
  }
}

/**
 * Tự động chấm AI ngay sau khi người học (học sinh/phụ huynh) nộp bài — chạy nền, không ném lỗi.
 * Câu trắc nghiệm đã được hệ thống tính điểm sẵn lúc nộp (xem submitRevision); hàm này gọi AI
 * cho phần còn lại (tự luận / trả lời ngắn / ảnh chụp). Lượt AI trừ theo tài khoản của người nộp;
 * AI tắt / hết lượt / lỗi → bài quay về 'submitted' để giáo viên chấm như bình thường.
 * Điểm AI chỉ là ĐỀ XUẤT: giáo viên duyệt mới thành điểm chính thức.
 */
export async function autoGradeAfterSubmit(db, { submissionId, user, locale = 'vi' }) {
  try {
    const sub = await loadSubmission(db, submissionId);
    if (sub.status !== 'submitted' || !Number(sub.current_revision) || !user?.id) return;
    const version = await latestVersion(db, sub.id);
    if (!version) return;
    const [detail, questions, existing] = await Promise.all([
      versionDetail(db, version),
      versionQuestions(db, sub.assigned_version_id),
      latestQuestionScores(db, version.id),
    ]);
    const photos = detail.files.filter((f) => (f.mime || '').startsWith('image/')).length;
    const photoOnly = photos > 0 && !detail.answers.length;
    const targets = questions.filter((q) => photoOnly || !existing[q.id]?.auto);
    if (!targets.length) return; // đã tính đủ điểm tự động (toàn trắc nghiệm)
    // "Giữ chỗ" bài nộp để không tranh chấp với giáo viên hoặc một lượt chạy AI khác.
    const claim = await db.query(
      `UPDATE submissions SET status = 'ai_processing', ai_error = NULL WHERE id = $1 AND status = 'submitted' RETURNING id`,
      [submissionId],
    );
    if (!claim.rows[0]) return;
    let claimed = true;
    try {
      const out = await withAiQuota(db, { accountId: user.id, capability: photos ? 'GRADE_VISION' : 'GRADE_TEXT' },
        (route) => aiGradeSubmission(db, { submissionId, route, locale }));
      claimed = false;
      if (out?.status === 'ai_suggested' && Number(out.graded) > 0) await notifyAiSuggested(db, sub);
    } finally {
      if (claimed) await db.query(`UPDATE submissions SET status = 'submitted' WHERE id = $1 AND status = 'ai_processing'`, [submissionId]).catch(() => {});
    }
  } catch (err) {
    console.error('[auto-ai-grade]', submissionId, err?.code || err?.message);
  }
}

/** Báo học sinh + phụ huynh: AI đã chấm xong — điểm tạm tính kèm hạng, chờ giáo viên duyệt. */
async function notifyAiSuggested(db, sub) {
  const fresh = await loadSubmission(db, sub.id);
  const result = await learnerResult(db, fresh);
  if (!result || result.final_score == null) return;
  await notifyLearners(db, {
    studentIds: [fresh.enrolled_student_id], workspaceId: fresh.workspace_id, type: 'graded',
    title: `AI đã chấm "${fresh.assignment_title}" — chờ giáo viên duyệt`,
    guardianTitle: (child) => `${child || 'Con'}: AI đã chấm "${fresh.assignment_title}" — chờ duyệt`,
    body: `Điểm tạm tính: ${round2(result.final_score)}/${round2(result.max_score)}${result.ranking?.rank ? ` · hạng ${result.ranking.rank}/${result.ranking.of}` : ''} · chưa chính thức`,
    link: `/s/assignments/${fresh.assignment_id}`,
  });
}

/**
 * Lưu điểm giáo viên nhập cho từng câu nhưng CHƯA chốt (học sinh chưa thấy, chưa lên bảng điểm).
 * Dùng khi giáo viên chấm dần từng bài rồi bấm "Chấm điểm" hàng loạt.
 */
export async function saveDraftScores(db, { submissionId, scores = [], userId, comment, expectedRevision = null }) {
  const sub = await loadSubmission(db, submissionId, { lock: true });
  if (!Number(sub.current_revision)) throw badRequest('NOT_SUBMITTED');
  if (sub.status === 'graded') throw conflict('ALREADY_GRADED');
  if (sub.status === 'ai_processing') throw conflict('AI_IN_PROGRESS');
  if (expectedRevision != null && Number(expectedRevision) !== Number(sub.current_revision)) throw conflict('SUBMISSION_REVISION_STALE');
  const version = await latestVersion(db, sub.id);
  const questions = new Map((await versionQuestions(db, sub.assigned_version_id)).map((q) => [q.id, q]));
  const existing = await latestQuestionScores(db, version.id);
  let saved = 0;
  for (const g of scores) {
    const q = questions.get(g.questionId);
    if (!q) throw badRequest('QUESTION_INVALID');
    if (g.score > Number(q.max_points || 0)) throw badRequest('SCORE_TOO_HIGH', `Question ${q.ordinal}: score exceeds ${q.max_points}`);
    const prev = existing[q.id]?.teacher;
    if (prev && prev.score === Number(g.score) && (prev.feedback || null) === (g.feedback || null)) continue;
    await db.query(
      `INSERT INTO submission_question_scores(submission_version_id, question_id, source, score, max_score, feedback, created_by) VALUES ($1,$2,'teacher',$3,$4,$5,$6)`,
      [version.id, q.id, Number(g.score), q.max_points, g.feedback ?? null, userId],
    );
    saved += 1;
  }
  if (comment !== undefined) await db.query(`UPDATE submissions SET teacher_comment = $2 WHERE id = $1`, [sub.id, comment || null]);
  return { saved };
}
