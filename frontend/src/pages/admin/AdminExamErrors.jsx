import { useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { api, download } from '../../api.js';
import { Badge, Empty, ErrorBox, fmtDateTime, Modal, PageHead, Spinner, useApi, useErrorText, useToast } from '../../ui.jsx';

export const ERROR_STATUS = {
  NEW: { label: 'Mới', tone: 'red' },
  IN_PROGRESS: { label: 'Đang xử lý', tone: 'yellow' },
  RESOLVED: { label: 'Đã xử lý', tone: 'green' },
  IGNORED: { label: 'Bỏ qua', tone: 'gray' },
};
const ACTION = { GENERATE_EXAM: 'AI soạn đề', IMPORT_EXAM: 'Nhập đề có sẵn' };
const KIND = { test: 'Kiểm tra', exercise: 'Bài tập' };
const ASSESSMENT = { FIFTEEN_MINUTE: '15 phút', ORAL: 'Kiểm tra miệng', MIDTERM_1: 'Giữa kỳ I', MIDTERM_2: 'Giữa kỳ II', FINAL_1: 'Học kỳ I', FINAL_2: 'Học kỳ II', OTHER: 'Khác' };
const examType = (e) => [KIND[e.exam_kind] || e.exam_kind, ASSESSMENT[e.assessment_type] || e.assessment_type].filter(Boolean).join(' · ') || '—';

/** Lịch sử lỗi khi giáo viên/phụ huynh tạo đề: tải file ma trận, xem lỗi backend, chuyển trạng thái xử lý. */
export default function AdminExamErrors() {
  const [status, setStatus] = useState('');
  const list = useApi(`/admin/exam-errors${status ? `?status=${status}` : ''}`);
  const [detail, setDetail] = useState(null);
  const toast = useToast();
  const errText = useErrorText();
  const items = list.data?.items || [];
  const counts = list.data?.counts || {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const setItemStatus = async (item, next, note) => {
    try {
      const r = await api.patch(`/admin/exam-errors/${item.id}`, { status: next, ...(note !== undefined ? { note } : {}) });
      list.setData((d) => ({ ...d, items: d.items.map((x) => (x.id === item.id ? { ...x, ...r } : x)) }));
      if (detail?.id === item.id) setDetail((d) => ({ ...d, ...r }));
      toast.success('Đã cập nhật trạng thái.');
      list.reloadQuiet?.();
    } catch (e) { toast.error(errText(e)); }
  };
  const getMatrix = (item) => download(`/admin/exam-errors/${item.id}/matrix`, item.matrix_file_name || 'ma-tran.xlsx').catch((e) => toast.error(errText(e)));

  return (
    <div className="stack">
      <PageHead title="Lỗi tạo đề" sub="Mỗi lần tạo đề hoặc nhập đề bị lỗi ở máy chủ đều được ghi lại kèm file ma trận để tái hiện và xử lý."
        actions={<button className="btn btn-soft btn-sm" onClick={list.reload}><RefreshCw size={15} /> Tải lại</button>} />
      <div className="row-wrap">
        {[['', `Tất cả (${total})`], ...Object.entries(ERROR_STATUS).map(([k, v]) => [k, `${v.label} (${counts[k] || 0})`])].map(([k, l]) => (
          <button key={k || 'all'} className={`chip ${status === k ? 'active' : ''}`} onClick={() => setStatus(k)}>{l}</button>
        ))}
      </div>
      {list.loading && !list.data ? <Spinner /> : list.error ? <ErrorBox error={list.error} onRetry={list.reload} /> : !items.length ? (
        <Empty icon={AlertTriangle} title="Không có lỗi nào" desc="Khi tạo đề bị lỗi, lịch sử sẽ hiện ở đây." />
      ) : (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table style={{ minWidth: 1100 }}>
            <thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Khối · Môn</th><th>Loại đề</th><th>Thao tác</th><th>Lỗi</th><th>Ma trận</th><th>Trạng thái</th></tr></thead>
            <tbody>
              {items.map((e) => (
                <tr key={e.id}>
                  <td className="small" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(e.created_at)}</td>
                  <td className="small"><b>{e.user_name || '—'}</b><div className="xs muted">{e.user_email}</div></td>
                  <td className="small" style={{ whiteSpace: 'nowrap' }}>{e.grade_level ? `Lớp ${e.grade_level}` : '—'}<div className="xs muted">{e.subject || '—'}</div></td>
                  <td className="small">{examType(e)}{e.question_count ? <div className="xs muted">{e.question_count} câu</div> : null}</td>
                  <td className="small" style={{ whiteSpace: 'nowrap' }}>{ACTION[e.action] || e.action}</td>
                  <td className="small" style={{ maxWidth: 360 }}>
                    <button className="btn btn-ghost btn-xs" style={{ textAlign: 'left', whiteSpace: 'normal', height: 'auto', padding: 4 }} onClick={() => setDetail(e)}>
                      <span style={{ color: 'var(--red)' }}>{e.error_code || `HTTP ${e.http_status}`}</span> · {String(e.error_message).slice(0, 140)}
                    </button>
                  </td>
                  <td>{e.has_matrix ? <button className="btn btn-soft btn-xs" onClick={() => getMatrix(e)} title={e.matrix_file_name}><FileSpreadsheet size={14} /> Tải Excel</button> : <span className="xs muted">—</span>}</td>
                  <td>
                    <select className="select" style={{ minWidth: 130 }} value={e.status} onChange={(ev) => setItemStatus(e, ev.target.value)}>
                      {Object.entries(ERROR_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                    {e.updated_by_name && <div className="xs muted mt-1">{e.updated_by_name}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={!!detail} onClose={() => setDetail(null)} title="Chi tiết lỗi tạo đề" size="lg">{detail && <ErrorDetail e={detail} onStatus={setItemStatus} onMatrix={getMatrix} />}</Modal>
    </div>
  );
}

function ErrorDetail({ e, onStatus, onMatrix }) {
  const [note, setNote] = useState(e.admin_note || '');
  const summary = e.request_summary || {};
  return (
    <div className="stack">
      <div className="row-wrap">
        <Badge tone={ERROR_STATUS[e.status]?.tone}>{ERROR_STATUS[e.status]?.label}</Badge>
        <span className="small muted">{fmtDateTime(e.created_at)} · {e.user_name} ({e.user_email})</span>
      </div>
      <div className="grid-3 small">
        <div><b>Khối lớp:</b> {e.grade_level || '—'}</div>
        <div><b>Môn:</b> {e.subject || '—'}</div>
        <div><b>Loại đề:</b> {examType(e)}</div>
        <div><b>Thao tác:</b> {ACTION[e.action] || e.action}</div>
        <div><b>Tên đề:</b> {e.title || '—'}</div>
        <div><b>Số câu:</b> {e.question_count || '—'}</div>
      </div>
      <div className="card-flat stack-sm">
        <b className="small">Thông báo lỗi của máy chủ</b>
        <div className="small" style={{ color: 'var(--red)' }}>HTTP {e.http_status}{e.error_code ? ` · ${e.error_code}` : ''}</div>
        <pre className="xs" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{e.error_message}{e.error_detail ? `\n\n${e.error_detail}` : ''}</pre>
      </div>
      {e.has_matrix && <button className="btn btn-soft" style={{ alignSelf: 'flex-start' }} onClick={() => onMatrix(e)}><Download size={16} /> Tải file ma trận: {e.matrix_file_name}</button>}
      <details className="card-flat"><summary className="small bold" style={{ cursor: 'pointer' }}>Dữ liệu gửi lên (ma trận đã đọc, nội dung kiến thức…)</summary>
        <pre className="xs" style={{ whiteSpace: 'pre-wrap', maxHeight: 320, overflow: 'auto' }}>{JSON.stringify(summary, null, 2)}</pre>
      </details>
      <label className="small bold">Ghi chú xử lý</label>
      <textarea className="textarea" rows={3} maxLength={2000} value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Nguyên nhân, cách khắc phục…" />
      <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
        {Object.entries(ERROR_STATUS).map(([k, v]) => (
          <button key={k} className={`btn btn-sm ${e.status === k ? 'btn-primary' : 'btn-soft'}`} onClick={() => onStatus(e, k, note)}>{v.label}</button>
        ))}
      </div>
    </div>
  );
}
