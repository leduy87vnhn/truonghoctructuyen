// Must run inside the caller's transaction. All submission descendants are removed
// by the assignment FK cascade installed in migration 061.
export async function deleteAssignment(db, assignmentId) {
  await db.query('SELECT id FROM assignments WHERE id = $1 FOR UPDATE', [assignmentId]);
  await db.query(`DELETE FROM ai_grade_links WHERE grade_id IN
    (SELECT sg.id FROM student_grades sg JOIN assessments a ON a.id = sg.assessment_id WHERE a.assignment_id = $1)`, [assignmentId]);
  await db.query(`DELETE FROM student_grade_revisions WHERE grade_id IN
    (SELECT sg.id FROM student_grades sg JOIN assessments a ON a.id = sg.assessment_id WHERE a.assignment_id = $1)`, [assignmentId]);
  await db.query(`DELETE FROM student_grades WHERE assessment_id IN
    (SELECT id FROM assessments WHERE assignment_id = $1)`, [assignmentId]);
  await db.query('DELETE FROM assessments WHERE assignment_id = $1', [assignmentId]);
  await db.query('DELETE FROM grade_items WHERE assignment_id = $1', [assignmentId]);
  await db.query('UPDATE assignments SET current_version_id = NULL WHERE id = $1', [assignmentId]);
  await db.query('DELETE FROM assignments WHERE id = $1', [assignmentId]);
}
