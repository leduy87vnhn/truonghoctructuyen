import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Field } from '../ui.jsx';

/** Danh mục môn học chuẩn (GDPT 2018) — tải một lần cho cả phiên. */
let cache = null;
export function useSubjects() {
  const [list, setList] = useState(cache?.data || []);
  useEffect(() => {
    if (!cache || cache.failed) {
      cache = { promise: api.get('/subjects').then((d) => { cache.data = d; return d; }).catch(() => { cache.failed = true; return []; }) };
    }
    let alive = true;
    cache.promise.then((d) => alive && setList(d || []));
    return () => { alive = false; };
  }, []);
  return list;
}

export const LEVELS = [
  { level: 1, label: 'Tiểu học (cấp 1)', grades: [1, 2, 3, 4, 5] },
  { level: 2, label: 'THCS (cấp 2)', grades: [6, 7, 8, 9] },
  { level: 3, label: 'THPT (cấp 3)', grades: [10, 11, 12] },
];

/** Cấp học của khối lớp ('8' → 2); null nếu chưa chọn. */
export function levelOfGrade(grade) {
  const g = Number(String(grade ?? '').match(/\d+/)?.[0]);
  if (!g || g < 1 || g > 12) return null;
  return g <= 5 ? 1 : g <= 9 ? 2 : 3;
}

/** Chuẩn hoá giá trị khối cũ ("Lớp 8") về "8" để chọn được trong danh sách. */
export const gradeValue = (grade) => {
  const g = Number(String(grade ?? '').match(/\d+/)?.[0]);
  return g >= 1 && g <= 12 ? String(g) : '';
};

/**
 * Hai ô chọn Khối lớp + Môn học. Môn chỉ được chọn trong danh mục, lọc theo cấp của khối đã chọn.
 * value: { subject, gradeLevel }, onChange(patch)
 */
export default function SubjectGradeFields({ subject, gradeLevel, onChange, subjectRequired = true, gradeRequired = false }) {
  const subjects = useSubjects();
  const level = levelOfGrade(gradeLevel);
  const options = level ? subjects.filter((s) => s.levels.includes(level)) : subjects;
  const known = !subject || subjects.length === 0 || subjects.some((s) => s.name === subject);
  const fits = !subject || options.some((s) => s.name === subject);

  const pickGrade = (g) => {
    const lv = levelOfGrade(g);
    const keep = !subject || !lv || subjects.find((s) => s.name === subject)?.levels.includes(lv);
    onChange({ gradeLevel: g, ...(keep ? {} : { subject: '' }) });
  };

  return (
    <div className="grid-2">
      <Field label="Khối lớp" required={gradeRequired}>
        <select className="select" value={gradeValue(gradeLevel)} onChange={(e) => pickGrade(e.target.value)}>
          <option value="">— Chọn khối —</option>
          {LEVELS.map((l) => (
            <optgroup key={l.level} label={l.label}>
              {l.grades.map((g) => <option key={g} value={String(g)}>Lớp {g}</option>)}
            </optgroup>
          ))}
        </select>
      </Field>
      <Field
        label="Môn học"
        required={subjectRequired}
        hint={!known ? `"${subject}" không có trong danh mục môn học, vui lòng chọn lại.` : !fits ? 'Môn này không có trong chương trình của khối đã chọn.' : undefined}
      >
        <select className="select" value={known && fits ? subject || '' : ''} onChange={(e) => onChange({ subject: e.target.value })}>
          <option value="">{subjectRequired ? '— Chọn môn —' : '— Không chọn —'}</option>
          {options.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
        </select>
      </Field>
    </div>
  );
}

/** Môn đã chọn hợp lệ (có trong danh mục và đúng cấp của khối). */
export function subjectValid(subjects, subject, gradeLevel) {
  const s = subjects.find((x) => x.name === subject);
  if (!s) return false;
  const lv = levelOfGrade(gradeLevel);
  return !lv || s.levels.includes(lv);
}
