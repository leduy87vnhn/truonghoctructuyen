import { useEffect, useState } from 'react';
import { BookMarked, CheckCircle2, Lightbulb, Link2 } from 'lucide-react';
import { Empty, ErrorBox, PageHead, Spinner, useApi } from '../ui.jsx';

const GRADES = Array.from({ length: 12 }, (_, i) => i + 1);

export default function KnowledgeSummary() {
  const [grade, setGrade] = useState(8);
  const [subjectId, setSubjectId] = useState('');
  const catalog = useApi(`/knowledge-summaries/catalog?grade=${grade}`, [grade]);
  useEffect(() => {
    if (!catalog.data?.length) return setSubjectId('');
    if (!catalog.data.some((x) => x.id === subjectId)) setSubjectId(catalog.data[0].id);
  }, [catalog.data, subjectId]);
  const summary = useApi(subjectId ? `/knowledge-summaries/${grade}/${subjectId}` : null, [grade, subjectId]);
  const d = summary.data;
  return <div className="stack">
    <PageHead title="Tổng Hợp Kiến Thức" sub="Ôn nhanh các mạch kiến thức trọng tâm theo khối lớp và bộ môn." />
    <div className="card stack-sm">
      <b>Khối lớp</b>
      <div className="tabs" style={{ overflowX: 'auto', maxWidth: '100%', alignSelf: 'stretch' }}>{GRADES.map((x) => <button key={x} className={`tab ${grade === x ? 'active' : ''}`} style={{ whiteSpace: 'nowrap' }} onClick={() => setGrade(x)}>Lớp {x}</button>)}</div>
      <b>Bộ môn</b>
      {catalog.loading ? <Spinner small /> : catalog.error ? <ErrorBox error={catalog.error} onRetry={catalog.reload} /> : <div className="tabs" style={{ overflowX: 'auto', maxWidth: '100%', alignSelf: 'stretch' }}>{(catalog.data || []).map((x) => <button key={x.id} className={`tab ${subjectId === x.id ? 'active' : ''}`} style={{ whiteSpace: 'nowrap' }} onClick={() => setSubjectId(x.id)}>{x.name}</button>)}</div>}
    </div>
    {!subjectId ? <Empty title="Khối lớp này chưa có môn học phù hợp" /> : summary.loading ? <div className="card center stack-sm"><Spinner /><b>Đang chuẩn bị bản tổng hợp kiến thức…</b><span className="small muted">Lần mở đầu tiên của một khối–môn có thể mất thêm thời gian; các lần sau dùng bản đã lưu.</span></div> : summary.error ? <ErrorBox error={summary.error} onRetry={summary.reload} /> : d && <>
      <div className="card stack-sm"><div className="row"><BookMarked /><h2>{d.subject.name} · Lớp {d.gradeLevel}</h2></div><p>{d.content.overview}</p><p className="xs muted">{d.note}</p></div>
      {(d.content.topics || []).map((topic, i) => <div className="card stack-sm" key={`${topic.title}-${i}`}>
        <h3>{i + 1}. {topic.title}</h3>
        {topic.knowledge?.length > 0 && <div><b>Kiến thức trọng tâm</b><ul>{topic.knowledge.map((x, j) => <li key={j}>{x}</li>)}</ul></div>}
        {topic.skills?.length > 0 && <div><b>Kỹ năng cần đạt</b><ul>{topic.skills.map((x, j) => <li key={j}>{x}</li>)}</ul></div>}
        {topic.remember?.length > 0 && <div className="card-flat"><b className="row"><Lightbulb size={16} /> Ghi nhớ</b><ul>{topic.remember.map((x, j) => <li key={j}>{x}</li>)}</ul></div>}
      </div>)}
      {d.content.connections?.length > 0 && <div className="card"><h3 className="row"><Link2 size={18} /> Liên hệ giữa các chủ đề</h3><ul>{d.content.connections.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
      {d.content.studyAdvice?.length > 0 && <div className="card"><h3 className="row"><CheckCircle2 size={18} /> Cách ôn tập</h3><ul>{d.content.studyAdvice.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
    </>}
  </div>;
}
