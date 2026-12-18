import { useEffect, useRef, useState } from 'react';
import { HelpCircle, ImagePlus, PenTool, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { Spinner, useErrorText, useToast } from '../ui.jsx';

/** Mẫu mô tả hình hay dùng — giáo viên bấm để chèn rồi sửa số liệu. */
const TEMPLATES = [
  ['Tam giác vuông + đường cao', 'geometry\ntriangle ABC right=A AB=3 AC=4\nfoot H A BC\nsegment AH dashed\nrightangle AHB\nrightangle BAC'],
  ['Tam giác nội tiếp đường tròn', 'geometry\ntriangle ABC AB=5 AC=6 BC=7\ncircle O circum ABC'],
  ['Tiếp tuyến', 'geometry\ncircle O r=3\npoint A 7 0\ntangent B A (O)\ntangent C A (O) side=2\nsegment AB AC OB OC OA\nrightangle OBA'],
  ['Hình thang', 'geometry\ntrapezoid ABCD AB=8 CD=4 h=3\nsegment AC BD\nintersect O AC BD'],
  ['Hệ trục Oxy', 'geometry\naxes grid\npoint A 1 2\npoint B 4 3\npoint C 3 -1\npolygon ABC'],
  ['Hình chóp tứ giác đều', 'space\npyramid S.ABCD base=square side=4 h=5 apex=center\nintersect O AC BD\nsegment AC BD SO\nrightangle SOA'],
  ['Chóp có SA ⊥ đáy', 'space\npyramid S.ABCD base=square side=4 h=5 apex=A\nsegment AC\nrightangle SAB'],
  ['Lăng trụ / lập phương', "space\ncube ABCD.A'B'C'D' side=4\nsegment AC'"],
  ['Nón / trụ / cầu', 'space\ncone S O r=3 h=5'],
  ['Đồ thị hàm số', 'plot\ngraph y=x^3-3x+1 label="(C)"\npoint A -1 3\npoint B 1 -1'],
  ['Bảng biến thiên', "vartable\nx: -inf, -1, 1, +inf\ny': +, 0, -, 0, +\ny: -inf, 3, -1, +inf"],
];

const HELP = `Mỗi dòng một lệnh. Dòng đầu chọn loại hình: geometry (hình phẳng), space (không gian), plot (đồ thị), vartable (bảng biến thiên).
Hình phẳng: triangle ABC right=A AB=3 AC=4 · square ABCD side=4 · rectangle ABCD AB=6 AD=4 · trapezoid ABCD AB=8 CD=4 h=3
  circle O r=3 · circle O circum ABC · circle I in ABC · midpoint M AB · foot H A BC · intersect I AB CD · on D BC 0.3
  segment AH dashed · rightangle AHB · angle ABC label="60°" · ticks AB AC · label AB "3 cm"
Không gian: pyramid S.ABCD base=square side=4 h=5 apex=center · cube ABCD.A'B'C'D' side=4 · prism ABC.A'B'C' side=4 h=5
  cone S O r=3 h=5 · cylinder O O' r=2 h=4 · sphere O r=3 · midpoint M SC · segment AM · section MNPQ
Đồ thị: graph y=x^2-2x-3 · point A 1 -4 · asymptote x=1 · window x=-3..4 y=-2..5
Bảng biến thiên: x: -inf, -1, 1, +inf  /  y': +, 0, -, 0, +  /  y: -inf, 3, -1, +inf`;

/** Ô xem trước hình (SVG do server dựng) — hiển thị bằng <img> nên không chạy được mã trong SVG. */
export function figureSrc(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Soạn hình minh họa cho câu hỏi: vẽ bằng mô tả (máy tự dựng hình chính xác) hoặc tải ảnh lên.
 * value: illustration | null ; onChange(illustration | null)
 */
export default function FigureEditor({ value, onChange }) {
  const toast = useToast();
  const errText = useErrorText();
  const mode = value?.type === 'figure' ? 'figure' : value?.type === 'image' ? 'image' : value ? 'legacy' : 'none';
  const [spec, setSpec] = useState(value?.type === 'figure' ? value.spec || '' : '');
  const [preview, setPreview] = useState(value?.type === 'figure' && value.svg ? { svg: value.svg, errors: value.warnings || [] } : null);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const fileRef = useRef(null);
  const seq = useRef(0);

  // Xem trước sau khi ngừng gõ 400ms
  useEffect(() => {
    if (mode !== 'figure') return undefined;
    if (!spec.trim()) { setPreview(null); return undefined; }
    const my = ++seq.current;
    const timer = setTimeout(async () => {
      try {
        const r = await api.post('/questions/figure-preview', { spec });
        if (my !== seq.current) return;
        setPreview(r);
        onChange({ type: 'figure', spec, ...(r.svg ? { svg: r.svg, width: r.width, height: r.height, kind: r.kind } : {}) });
      } catch (e) {
        if (my === seq.current) setPreview({ svg: null, errors: [errText(e)] });
      }
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, mode]);

  const pickMode = (m) => {
    if (m === 'none') { onChange(null); setPreview(null); return; }
    if (m === 'figure') { const s = spec || TEMPLATES[0][1]; setSpec(s); onChange({ type: 'figure', spec: s }); return; }
    if (m === 'image') fileRef.current?.click();
  };
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const r = await api.upload('/questions/illustration-image', fd);
      onChange(r);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="figure-editor stack-sm">
      <div className="row-wrap">
        <div className="seg">
          <button type="button" className={mode === 'none' || mode === 'legacy' ? 'active' : ''} onClick={() => pickMode('none')}>Không có hình</button>
          <button type="button" className={mode === 'figure' ? 'active' : ''} onClick={() => pickMode('figure')}><PenTool size={14} /> Vẽ bằng mô tả</button>
          <button type="button" className={mode === 'image' ? 'active' : ''} onClick={() => pickMode('image')}><ImagePlus size={14} /> Tải ảnh lên</button>
        </div>
        {busy && <Spinner small />}
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => upload(e.target.files?.[0])} />
      </div>

      {mode === 'legacy' && <p className="xs muted">Câu hỏi đang dùng hình kiểu cũ. Chọn “Vẽ bằng mô tả” để vẽ lại chính xác hơn.</p>}

      {mode === 'figure' && (
        <>
          <div className="chips">
            {TEMPLATES.map(([label, s]) => <button key={label} type="button" className="chip" onClick={() => setSpec(s)}>{label}</button>)}
            <button type="button" className="chip" onClick={() => setHelp(!help)}><HelpCircle size={14} /> Cú pháp</button>
          </div>
          {help && <pre className="figure-help">{HELP}</pre>}
          <div className="figure-grid">
            <textarea className="textarea figure-spec" value={spec} spellCheck={false} onChange={(e) => setSpec(e.target.value)} rows={8}
              placeholder={'geometry\ntriangle ABC right=A AB=3 AC=4'} />
            <div className="figure-preview">
              {preview?.svg ? <img src={figureSrc(preview.svg)} alt="Xem trước hình" /> : <span className="xs muted">Hình sẽ hiện ở đây</span>}
            </div>
          </div>
          {preview?.errors?.length > 0 && (
            <div className="xs" style={{ color: 'var(--red)' }}>{preview.errors.slice(0, 5).map((e, i) => <div key={i}>{e}</div>)}</div>
          )}
          <p className="xs muted">Máy tự tính tọa độ từ số liệu nên hình luôn đúng tỉ lệ (vuông là vuông, trung điểm nằm đúng giữa). Cạnh khuất của hình không gian tự vẽ nét đứt.</p>
        </>
      )}

      {mode === 'image' && value?.url && (
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <img src={value.url} alt="Hình minh họa" className="question-figure" style={{ margin: 0 }} />
          <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => onChange(null)} title="Bỏ ảnh"><Trash2 size={16} /></button>
        </div>
      )}
    </div>
  );
}
