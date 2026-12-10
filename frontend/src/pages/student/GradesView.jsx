import { Star } from 'lucide-react';
import { Empty, ErrorBox, fmtDateTime, fmtScore, Spinner } from '../../ui.jsx';

/** Điểm từng bài (đã chấm) + bảng điểm kỳ đã công bố. Dùng chung cho học sinh và phụ huynh. */
export default function GradesView({ assignmentGrades, publications }) {
  if (assignmentGrades.loading || publications.loading) return <Spinner />;
  if (assignmentGrades.error || publications.error) return <ErrorBox error={assignmentGrades.error || publications.error} />;
  const items = assignmentGrades.data || [];
  const pubs = publications.data || [];
  if (!items.length && !pubs.length) return <Empty icon={Star} title="Chưa có điểm" desc="Điểm sẽ hiện ở đây ngay khi giáo viên chấm xong bài." />;
  return (
    <div className="stack">
      {items.length > 0 && (
        <div className="card stack-sm">
          <b>Điểm từng bài</b>
          {items.map((g) => (
            <div className="list-item" key={g.assignment_id}>
              <div className="grow">
                <div className="bold">{g.title}</div>
                <div className="xs muted">{g.class_name} · {g.subject_name} · {g.term_name} · chấm {fmtDateTime(g.graded_at)}</div>
              </div>
              <div className="center">
                <div className="bold" style={{ fontSize: '1.15rem', color: Number(g.score10) < 5 ? 'var(--red)' : Number(g.score10) >= 8 ? 'var(--green)' : 'var(--text)' }}>{fmtScore(g.score)}/{fmtScore(g.max_score)}</div>
                {Number(g.max_score) !== 10 && <div className="xs muted">≈ {fmtScore(g.score10)}/10</div>}
              </div>
            </div>
          ))}
        </div>
      )}
      {pubs.map((x) => (
        <div className="card stack-sm" key={x.subject_class_id}>
          <div className="row between">
            <div><b>Bảng điểm kỳ · {x.class_name} · {x.subject_name}</b><div className="xs muted">Giáo viên công bố {fmtDateTime(x.published_at)}</div></div>
            <div className="stat-val">{fmtScore(x.average)}</div>
          </div>
          {(x.payload || []).map((g, i) => <div className="row between small" key={g.id || i}><span>{g.title}</span><b>{g.state === 'SCORED' ? fmtScore(g.score) : g.state || '—'}</b></div>)}
        </div>
      ))}
    </div>
  );
}
