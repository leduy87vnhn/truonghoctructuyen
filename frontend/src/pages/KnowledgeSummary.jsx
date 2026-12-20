import { useEffect, useState } from 'react';
import { BookMarked, CheckCircle2, Lightbulb, Link2 } from 'lucide-react';
import { Empty, ErrorBox, PageHead, Spinner, Tabs, useApi } from '../ui.jsx';

const GRADES = Array.from({ length: 12 }, (_, i) => i + 1);

function StudyFigure({ figure }) {
  if (!figure || figure.type === 'none') return null;
  const labels = figure.labels || [];
  return <figure className="knowledge-figure">
    <svg viewBox="0 0 320 180" role="img" aria-label={figure.caption || figure.title}>
      {figure.type === 'triangle' && <><polygon points="160,22 42,152 278,152" /><text x="156" y="18">{labels[0] || 'A'}</text><text x="25" y="168">{labels[1] || 'B'}</text><text x="282" y="168">{labels[2] || 'C'}</text></>}
      {figure.type === 'circle' && <><circle cx="160" cy="90" r="67"/><line x1="93" y1="90" x2="227" y2="90"/><circle className="fill" cx="160" cy="90" r="3"/><text x="166" y="86">{labels[0] || 'O'}</text></>}
      {figure.type === 'coordinate' && <><line x1="25" y1="90" x2="295" y2="90"/><line x1="160" y1="165" x2="160" y2="15"/><polyline points="55,145 105,120 160,88 215,55 270,30"/><text x="298" y="86">x</text><text x="166" y="18">y</text></>}
      {figure.type === 'ray' && <><line x1="45" y1="145" x2="160" y2="45"/><line x1="45" y1="145" x2="280" y2="145"/><path d="M45 145 Q76 115 105 94"/><text x="30" y="162">{labels[0] || 'O'}</text></>}
      {figure.type === 'circuit' && <><rect x="40" y="50" width="240" height="85" rx="4"/><line x1="135" y1="42" x2="135" y2="62"/><line x1="150" y1="35" x2="150" y2="69"/><circle cx="230" cy="92" r="24"/><path d="M213 75 L247 109 M247 75 L213 109"/></>}
      {figure.type === 'force' && <><rect x="105" y="78" width="110" height="62"/><line x1="160" y1="78" x2="160" y2="22"/><polygon className="fill" points="160,15 153,29 167,29"/><line x1="215" y1="109" x2="285" y2="109"/><polygon className="fill" points="292,109 278,102 278,116"/></>}
      {figure.type === 'atom' && <><circle className="fill" cx="160" cy="90" r="10"/><ellipse cx="160" cy="90" rx="105" ry="38"/><ellipse cx="160" cy="90" rx="105" ry="38" transform="rotate(60 160 90)"/><ellipse cx="160" cy="90" rx="105" ry="38" transform="rotate(120 160 90)"/></>}
    </svg>
    <figcaption><b>{figure.title}</b>{figure.caption && <span>{figure.caption}</span>}</figcaption>
  </figure>;
}

function RichOutline({ content }) {
  return <div className="stack">
    {(content.chapters || []).map((chapter, ci) => <section className="card stack" key={`${chapter.title}-${ci}`}>
      <h2>Chương {ci + 1}. {chapter.title}</h2>
      {(chapter.lessons || []).map((lesson, li) => <article className="knowledge-lesson stack-sm" key={`${lesson.title}-${li}`}>
        <h3>{ci + 1}.{li + 1}. {lesson.title}</h3>
        {lesson.summary && <p>{lesson.summary}</p>}
        <StudyFigure figure={lesson.figure} />
        {!!lesson.keyPoints?.length && <div><b>Kiến thức trọng tâm</b><ul>{lesson.keyPoints.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
        {!!lesson.formulas?.length && <div className="table-wrap"><table className="table"><thead><tr><th>Công thức</th><th>Biểu thức</th><th>Điều kiện / ghi chú</th></tr></thead><tbody>{lesson.formulas.map((x, i) => <tr key={i}><td>{x.name}</td><td><b>{x.expression}</b></td><td>{x.note}</td></tr>)}</tbody></table></div>}
        {!!lesson.examples?.length && <div className="knowledge-examples"><b>Ví dụ có hướng dẫn</b>{lesson.examples.map((x, i) => <div key={i}><strong>Ví dụ {i + 1}: {x.question}</strong><p>{x.solution}</p></div>)}</div>}
        {!!lesson.skills?.length && <div><b>Kỹ năng cần đạt</b><ul>{lesson.skills.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
        {!!lesson.mistakes?.length && <div className="knowledge-mistakes"><b>Lỗi thường gặp</b><ul>{lesson.mistakes.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
      </article>)}
    </section>)}
    {!!content.quickReference?.length && <section className="card stack-sm"><h2>Bảng tra cứu nhanh</h2>{content.quickReference.map((x, i) => <div key={i}><h3>{x.title}</h3><ul>{x.items.map((v, j) => <li key={j}>{v}</li>)}</ul></div>)}</section>}
    <div className="grid-2">
      {!!content.studyPlan?.length && <section className="card"><h2>Lộ trình ôn tập</h2><ol>{content.studyPlan.map((x, i) => <li key={i}>{x}</li>)}</ol></section>}
      {!!content.parentTips?.length && <section className="card"><h2>Phụ huynh đồng hành</h2><ul>{content.parentTips.map((x, i) => <li key={i}>{x}</li>)}</ul></section>}
    </div>
  </div>;
}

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
      <Tabs tabs={GRADES.map((x) => ({ key: x, label: `Lớp ${x}` }))} value={grade} onChange={setGrade} />
      <b>Bộ môn</b>
      {catalog.loading ? <Spinner small /> : catalog.error ? <ErrorBox error={catalog.error} onRetry={catalog.reload} /> : <Tabs tabs={(catalog.data || []).map((x) => ({ key: x.id, label: x.name }))} value={subjectId} onChange={setSubjectId} />}
    </div>
    {!subjectId ? <Empty title="Khối lớp này chưa có môn học phù hợp" /> : summary.loading ? <div className="card center stack-sm"><Spinner /><b>Đang chuẩn bị bản tổng hợp kiến thức…</b><span className="small muted">Lần mở đầu tiên của một khối–môn có thể mất thêm thời gian; các lần sau dùng bản đã lưu.</span></div> : summary.error ? <ErrorBox error={summary.error} onRetry={summary.reload} /> : d && <>
      <div className="card stack-sm"><div className="row"><BookMarked /><h2>{d.subject.name} · Lớp {d.gradeLevel}</h2></div><p>{d.content.overview}</p><p className="xs muted">{d.note}</p></div>
      {d.content.schemaVersion === 2 ? <RichOutline content={d.content} /> : (d.content.topics || []).map((topic, i) => <div className="card stack-sm" key={`${topic.title}-${i}`}>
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
