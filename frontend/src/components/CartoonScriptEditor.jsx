import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock3, Eye, Pencil } from 'lucide-react';
import { api } from '../api.js';
import { AsyncButton, Modal, Spinner, Tabs, useErrorText, useToast } from '../ui.jsx';

// Kịch bản / lời thoại một tập Bài Giảng Qua Phim (chỉ admin): đọc, sửa và phê duyệt từ xa.
// Video chỉ được lồng tiếng, dựng từ bản "Đã duyệt"; sửa sau khi duyệt thì phải duyệt lại.
export const SCRIPT_STATUS = {
  NONE: { label: 'Chưa có kịch bản', cls: 'warn' },
  PENDING: { label: 'Kịch bản chờ duyệt', cls: '' },
  APPROVED: { label: 'Kịch bản đã duyệt', cls: 'ok' },
};

const fmtTime = (t) => (t ? new Date(t).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '');

/** Hiện kịch bản dạng dễ đọc: tiêu đề cảnh, ghi chú bối cảnh, tên nhân vật in đậm, đếm ngược. */
function ScriptRead({ text }) {
  const rows = text.split('\n');
  return (
    <div className="script-read">
      {rows.map((raw, i) => {
        const l = raw.trimEnd();
        if (!l.trim()) return null;
        if (i < 3 && !l.startsWith('==')) return <div key={i} className={i === 0 ? 'sr-head' : 'sr-note'}>{l}</div>;
        if (/^==.*==$/.test(l.trim())) return <div key={i} className="sr-scene">{l.replace(/^=+\s*|\s*=+$/g, '')}</div>;
        if (/^Bối cảnh:/.test(l) || /^\(.*\)$/.test(l.trim())) return <div key={i} className="sr-note">{l}</div>;
        if (/^\s+đọc:/.test(l)) return <div key={i} className="sr-note" style={{ paddingLeft: 18 }}>{l.trim()}</div>;
        if (/^\[Chờ/.test(l)) return <div key={i} className="sr-wait">⏳ {l}</div>;
        const m = l.match(/^([^():]{1,30}?)\s*\(([^)]*)\)\s*:\s*(.*)$/);
        if (m) return <div key={i} className="sr-line"><span className="sr-who">{m[1]}</span> <span className="sr-emo">({m[2]})</span>: {m[3]}</div>;
        return <div key={i} className="sr-note">{l}</div>;
      })}
    </div>
  );
}

/** Props: episodeId, title (hiện trên đầu), onClose, onChanged(script) sau khi lưu / duyệt. */
export default function CartoonScriptEditor({ episodeId, title, onClose, onChanged }) {
  const toast = useToast();
  const errText = useErrorText();
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [text, setText] = useState('');
  const [mode, setMode] = useState('read');

  useEffect(() => {
    api.get(`/admin/cartoons/${episodeId}/script`)
      .then((r) => { setD(r); setText(r.script_text || ''); if (!r.script_text) setMode('edit'); })
      .catch(setErr);
  }, [episodeId]);

  const dirty = d && text !== (d.script_text || '');
  const lineCount = useMemo(() => (d?.check?.lines ?? 0), [d]);

  const done = (r, msg) => { setD(r); setText(r.script_text || ''); toast.success(msg); onChanged?.(r); };
  const save = async (approve) => {
    try {
      const r = await api.put(`/admin/cartoons/${episodeId}/script`, { text, approve });
      done(r, approve ? 'Đã lưu và duyệt kịch bản.' : 'Đã lưu kịch bản (chờ duyệt).');
      if (approve) setMode('read');
    } catch (e) { toast.error(errText(e)); }
  };
  const setApproved = async (approved) => {
    try { done(await api.post(`/admin/cartoons/${episodeId}/script/approve`, { approved }), approved ? 'Đã duyệt kịch bản.' : 'Đã bỏ duyệt kịch bản.'); } catch (e) { toast.error(errText(e)); }
  };
  const close = () => { if (!dirty || window.confirm('Kịch bản đã sửa chưa được lưu. Đóng mà không lưu?')) onClose(); };

  if (err) return <Modal open onClose={onClose} title="Kịch bản"><p className="small">{errText(err)}</p></Modal>;
  if (!d) return <Modal open onClose={onClose} title="Kịch bản"><div className="center"><Spinner /></div></Modal>;

  const st = SCRIPT_STATUS[d.script_status] || SCRIPT_STATUS.NONE;
  const approved = d.script_status === 'APPROVED';
  return (
    <Modal open onClose={close} size="lg" title={`Kịch bản – ${title || `Tập ${d.episode_no}: ${d.title}`}`}>
      <div className="stack-sm">
        <div className="row-wrap" style={{ gap: 10, alignItems: 'center' }}>
          <span className={`badge ${approved ? 'tone-green' : 'tone-orange'}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {approved ? <CheckCircle2 size={14} /> : <Clock3 size={14} />} {st.label}
          </span>
          {approved && d.script_approved_at && <span className="xs muted">Duyệt lúc {fmtTime(d.script_approved_at)}{d.script_approved_by_name ? ` · ${d.script_approved_by_name}` : ''}</span>}
          {d.script_updated_at && <span className="xs muted">Sửa trên web lúc {fmtTime(d.script_updated_at)}{d.script_updated_by_name ? ` · ${d.script_updated_by_name}` : ''}</span>}
          <span className="xs muted">{lineCount} câu thoại{d.script_key ? ` · ${d.script_key}` : ''}</span>
        </div>
        <Tabs tabs={[{ key: 'read', label: <><Eye size={14} /> Đọc</> }, { key: 'edit', label: <><Pencil size={14} /> Sửa</> }]} value={mode} onChange={setMode} />
        {mode === 'read'
          ? (text.trim() ? <ScriptRead text={text} /> : <p className="small muted">Tập này chưa có kịch bản. Chọn "Sửa" để viết.</p>)
          : (
            <>
              <textarea className="input script-edit" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)}
                placeholder={'TNXH1 – Tập 5: Tên tập\nBài học: ...\nTrạng thái: CHỜ DUYỆT\n\n== Cảnh 1 · Tên cảnh ==\nBối cảnh: ...\nTùng (vui): ...'} />
              <span className="xs muted">
                Mỗi câu: <code>Tên (cảm xúc): lời nói</code>. Cảnh: <code>== Cảnh 1 · Tên ==</code>. Ghi chú dàn cảnh: dòng <code>Bối cảnh: ...</code>.
                Đếm ngược: <code>[Chờ 6 giây]</code>. Cách đọc khác chữ: dòng thụt vào <code>    đọc: ...</code>.
              </span>
            </>
          )}
        {!!d.check?.warnings?.length && !dirty && (
          <details>
            <summary className="small" style={{ color: '#b45309', cursor: 'pointer' }}>{d.check.warnings.length} lưu ý về cú pháp (không chặn duyệt)</summary>
            <ul className="xs" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{d.check.warnings.slice(0, 30).map((w) => <li key={w}>{w}</li>)}</ul>
          </details>
        )}
        <div className="row-wrap" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn" onClick={close}>Đóng</button>
          {dirty ? (
            <>
              <AsyncButton className="btn" disabled={!text.trim()} onClick={() => save(false)}>Lưu (chờ duyệt)</AsyncButton>
              <AsyncButton className="btn btn-primary" disabled={!text.trim()} onClick={() => save(true)}>Lưu và duyệt</AsyncButton>
            </>
          ) : approved ? (
            <AsyncButton className="btn" onClick={() => setApproved(false)}>Bỏ duyệt</AsyncButton>
          ) : (
            <AsyncButton className="btn btn-primary" disabled={!text.trim()} onClick={() => setApproved(true)}>Duyệt kịch bản</AsyncButton>
          )}
        </div>
      </div>
    </Modal>
  );
}
