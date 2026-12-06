import { useEffect, useState } from 'react';
import { AlertTriangle, ChartColumn, Download, Users } from 'lucide-react';
import { api } from '../api.js';
import { AsyncButton, Empty, ErrorBox, Field, PageHead, Spinner, fmtDateTime, fmtScore, useApi, useErrorText, useToast } from '../ui.jsx';

export default function Reports() {
  const overview = useApi('/v1/analytics/overview');
  const alerts = useApi('/v1/analytics/alerts?status=OPEN');
  const [selected, setSelected] = useState(null), [detail, setDetail] = useState(null), [terms, setTerms] = useState([]), [threshold, setThreshold] = useState(5), [report, setReport] = useState(null);
  const toast = useToast(), errorText = useErrorText();
  useEffect(() => { if (!selected && overview.data?.length) setSelected(overview.data[0].id); }, [overview.data, selected]);
  useEffect(() => { if (!selected) return; Promise.all([api.get(`/v1/analytics/classes/${selected}`), api.get(`/v1/analytics/classes/${selected}/terms`)]).then(([d, t]) => { setDetail(d); setTerms(t.terms); }).catch(e => toast.error(errorText(e))); }, [selected]);
  useEffect(() => { if (!report || !['QUEUED', 'RUNNING'].includes(report.status)) return; const timer = setTimeout(async () => { try { setReport(await api.get(`/v1/analytics/reports/${report.id}`)); } catch (e) { toast.error(errorText(e)); } }, 1500); return () => clearTimeout(timer); }, [report]);
  const requestReport = async () => { try { setReport(await api.post('/v1/analytics/reports', { type: 'CLASS', parameters: { subjectClassId: selected } })); toast.success('Đã đưa báo cáo vào hàng đợi.'); } catch (e) { toast.error(errorText(e)); } };
  const saveRule = async () => { try { await api.put('/v1/analytics/alert-rules', { subjectClassId: selected, threshold: Number(threshold), enabled: true }); toast.success('Đã lưu ngưỡng cảnh báo.'); } catch (e) { toast.error(errorText(e)); } };
  const closeAlert = async (id, status) => { try { await api.patch(`/v1/analytics/alerts/${id}`, { status }); alerts.reload(); } catch (e) { toast.error(errorText(e)); } };
  return <div className="stack">
    <PageHead title="Báo cáo học tập" sub="Chỉ tổng hợp ảnh chụp điểm đã công bố; không xếp hạng học sinh." actions={selected && <AsyncButton className="btn btn-primary" onClick={requestReport}><Download size={16} /> Tạo báo cáo</AsyncButton>} />
    {report && <div className="ai-box small">Báo cáo {report.id.slice(0, 8)}: <b>{report.status}</b>{report.result && <pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(report.result, null, 2)}</pre>}</div>}
    {overview.loading ? <Spinner /> : overview.error ? <ErrorBox error={overview.error} onRetry={overview.reload} /> : !overview.data?.length ? <Empty icon={ChartColumn} title="Chưa có dữ liệu đã công bố" /> : <div className="grid-2" style={{ gridTemplateColumns: '300px minmax(0,1fr)', alignItems: 'start' }}>
      <div className="card stack-sm">{overview.data.map(x => <button key={x.id} className={`btn btn-block ${selected === x.id ? 'btn-primary' : ''}`} style={{ height: 'auto', justifyContent: 'space-between', padding: 12 }} onClick={() => setSelected(x.id)}><span style={{ textAlign: 'left' }}><b>{x.class_name}</b><br /><span className="xs">{x.subject_name}</span></span><span>{fmtScore(x.average)}</span></button>)}</div>
      <div className="stack">{detail && <><div className="grid-3"><Stat icon={<Users size={20} />} value={detail.student_count} label="Học sinh trong mẫu" /><Stat value={detail.graded_count} label="Có điểm công bố" /><Stat value={fmtScore(detail.average)} label="Điểm trung bình" /></div>
        <div className="card stack"><h3>So sánh học kỳ</h3>{!terms.length ? <div className="small muted">Chưa đủ dữ liệu theo kỳ.</div> : terms.map(t => <div className="row list-row" key={t.term_id}><div className="grow"><b>{t.term_name}</b><div className="small muted">{fmtDateTime(t.published_at)} · {t.graded_count}/{t.student_count} có điểm</div></div><b>{fmtScore(t.average)}</b><span className="small muted">({fmtScore(t.minimum)}–{fmtScore(t.maximum)})</span></div>)}</div>
        <div className="card stack"><h3>Quy tắc hỗ trợ học sinh</h3><div className="row"><Field label="Cảnh báo khi điểm công bố dưới"><input className="input" type="number" min="0" step="0.1" value={threshold} onChange={e => setThreshold(e.target.value)} /></Field><AsyncButton className="btn btn-soft" onClick={saveRule}>Lưu quy tắc</AsyncButton></div><div className="small muted">Cảnh báo chỉ được sinh khi giáo viên chủ động công bố bảng điểm.</div></div>
      </>}</div>
    </div>}
    <div className="card stack"><h3 className="row"><AlertTriangle size={18} /> Cảnh báo cần xử lý</h3>{alerts.loading ? <Spinner /> : !alerts.data?.length ? <div className="small muted">Không có cảnh báo đang mở.</div> : alerts.data.map(a => <div className="row list-row" key={a.id}><div className="grow"><b>{a.message}</b><div className="small muted">{fmtDateTime(a.created_at)} · {a.severity}</div></div><AsyncButton className="btn btn-soft btn-sm" onClick={() => closeAlert(a.id, 'ACKNOWLEDGED')}>Đã xem</AsyncButton><AsyncButton className="btn btn-primary btn-sm" onClick={() => closeAlert(a.id, 'RESOLVED')}>Đã xử lý</AsyncButton></div>)}</div>
  </div>;
}

function Stat({ icon, value, label }) { return <div className="card">{icon && <div className="stat-ic tone-sky">{icon}</div>}<div className="stat-val">{value ?? '—'}</div><div className="small muted">{label}</div></div>; }
