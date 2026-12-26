// Kịch bản / lời thoại một tập Bài Giảng Qua Phim (dạng văn bản, giống file video/kichban/loi_thoai/*.txt):
//   TNXH1 – Tập 5: Ngôi nhà an toàn
//   Bài học: ...
//   Trạng thái: CHỜ DUYỆT | ĐÃ DUYỆT
//   == Mở đầu == / == Cảnh 1 · Tên cảnh ==
//   Bối cảnh: ...                         (ghi chú dàn cảnh, không đọc thành tiếng)
//   Tùng (vui[, nghỉ 0.6][, giữ 5]): lời nói
//       đọc: ...                          (cách đọc khác chữ trên màn hình)
//   [Chờ 6 giây]                          (đếm ngược cho người xem trả lời)
// Dòng chữ tự do khác trong cảnh = ghi chú dàn cảnh của chủ kênh (được phép).

export const SPEAKERS = ['Dẫn truyện', 'Tùng', 'My', 'Rô', 'Bà', 'Ông', 'Mẹ', 'Bố', 'Cô Hoa', 'Mẹ My', 'Giang', 'Bác bảo vệ',
  'Cô lao công', 'Linh', 'Bác nông dân', 'Cô bán hàng', 'Bác công nhân', 'Cô nhân viên'];
export const EMOTIONS = ['mỉm cười', 'vui', 'suy nghĩ', 'tự hào', 'lo lắng', 'reo vui', 'ngạc nhiên', 'ngượng', 'hỏi', 'buồn',
  'bình thường', 'cười', 'thích thú', 'háo hức', 'vui vẻ', 'phấn khởi', 'hào hứng', 'lo', 'buồn bã', 'bất ngờ', 'tươi cười',
  'ngại', 'cười tươi', 'thắc mắc', 'nghĩ ngợi'];
/** Dòng hướng dẫn trong file local; trên web không cần (duyệt bằng nút), xuất ra file thì thêm lại. */
export const INSTRUCTION = '(Sửa thẳng vào file. Duyệt xong thì đổi dòng Trạng thái thành: ĐÃ DUYỆT)';

const STATUS_RE = /^Trạng thái:.*$/m;
const lower = (s) => s.toLocaleLowerCase('vi');
const SPEAKER_SET = new Set(SPEAKERS.map(lower));
const EMO_SET = new Set(EMOTIONS);

/** Chuẩn hóa xuống dòng, bỏ dòng hướng dẫn của file local. */
export function normalizeScript(text) {
  return String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    .split('\n').filter((l) => l.trim() !== INSTRUCTION).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** Ghi trạng thái duyệt vào dòng "Trạng thái:" (thêm dòng nếu chưa có) để file xuất ra khớp với công cụ local. */
export function withStatusLine(text, approved) {
  const line = `Trạng thái: ${approved ? 'ĐÃ DUYỆT' : 'CHỜ DUYỆT'}`;
  if (STATUS_RE.test(text)) return text.replace(STATUS_RE, line);
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.startsWith('Bài học:'));
  lines.splice(at >= 0 ? at + 1 : Math.min(1, lines.length), 0, line);
  return lines.join('\n');
}

export const isApprovedText = (text) => /^Trạng thái:\s*ĐÃ DUYỆT\s*$/m.test(text);

/** Đọc dòng tiêu đề "TNXH1 – Tập 5: Ngôi nhà an toàn" và "Bài học: ...". */
export function parseHeader(text) {
  const first = text.split('\n')[0] || '';
  const m = first.match(/^(\S+)\s*[–-]\s*Tập\s+(\d+)\s*:\s*(.+)$/);
  const lesson = text.match(/^Bài học:\s*(.+)$/m)?.[1]?.trim() || '';
  return m ? { series: m[1], episode_no: Number(m[2]), title: m[3].trim(), lesson } : { lesson };
}

/** Kiểm tra cú pháp; trả về danh sách cảnh báo (không chặn lưu) và số câu thoại. */
export function checkScript(text) {
  const warnings = [];
  let lines = 0;
  let scenes = 0;
  text.split('\n').forEach((raw, i) => {
    const n = i + 1;
    const l = raw.trimEnd();
    if (!l.trim() || i < 3 || /^==.*==$/.test(l.trim())) { if (/^==.*==$/.test(l.trim())) scenes += 1; return; }
    if (/^\s+đọc:/.test(l) || /^Bối cảnh:/.test(l) || /^\(.*\)$/.test(l.trim())) return;
    if (/^\[Chờ/.test(l)) {
      if (!/^\[Chờ \d+(?:[.,]\d+)? giây\]$/.test(l.trim())) warnings.push(`Dòng ${n}: viết đúng dạng [Chờ 6 giây]`);
      return;
    }
    const m = l.match(/^([^():]{1,30}?)\s*\(([^)]*)\)\s*:\s*(.*)$/);
    if (!m) {
      const bare = l.match(/^([^():]{1,30}?)\s*:\s*\S/);
      if (bare && SPEAKER_SET.has(lower(bare[1].trim()))) warnings.push(`Dòng ${n}: thiếu cảm xúc trong ngoặc, vd. "${bare[1].trim()} (vui): ..."`);
      return; // dòng chữ tự do = ghi chú dàn cảnh
    }
    const [, who, paren, say] = m;
    if (!SPEAKER_SET.has(lower(who.trim()))) { warnings.push(`Dòng ${n}: nhân vật "${who.trim()}" chưa có trong danh sách`); return; }
    lines += 1;
    // Chữ trong ngoặc không phải cảm xúc / nghỉ / giữ = hành động của câu (được phép); chỉ nhắc khi không có cảm xúc nào.
    const parts = paren.split(',').map((x) => lower(x.trim())).filter(Boolean);
    if (!parts.some((p) => EMO_SET.has(p))) warnings.push(`Dòng ${n}: chưa có cảm xúc (vd. vui, mỉm cười), sẽ đọc giọng bình thường`);
    if (!say.trim()) warnings.push(`Dòng ${n}: câu thoại trống`);
  });
  if (!scenes) warnings.push('Chưa có tiêu đề cảnh dạng "== Cảnh 1 · Tên cảnh =="');
  return { warnings, lines, scenes };
}
