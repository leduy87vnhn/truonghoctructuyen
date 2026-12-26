// Đồng bộ kịch bản / lời thoại Bài Giảng Qua Phim giữa file .txt và CSDL.
//
//   node src/scripts/cartoonScripts.js import <thư mục loi_thoai> [--summaries <thư mục json>] [--overwrite] [--force] [--dry]
//     Đọc <thư mục>/<lớp>/<môn>/*.txt (vd. 1/TuNhienXaHoi/TNXH1_Tap05_Ngoi_nha_an_toan.txt).
//     Tập chưa có trong CSDL: tạo mới ở trạng thái DRAFT (chưa có video, chỉ admin thấy) kèm tên tập, kịch bản, chú thích.
//     Tập đã có: gắn script_key; điền kịch bản / chú thích nếu đang trống.
//     --overwrite: ghi đè kịch bản, chú thích, tên tập theo file; KHÔNG ghi đè kịch bản đã được sửa trên web
//                  (script_updated_by có giá trị) trừ khi thêm --force.
//     --summaries: thư mục chứa các file *.json dạng { "<script_key>": "<chú thích nội dung>" }.
//     --dry: chỉ in ra việc sẽ làm.
//
//   node src/scripts/cartoonScripts.js export <thư mục>
//     Ghi kịch bản trong CSDL ra <thư mục>/<lớp>/<môn>/<script_key>.txt (đúng định dạng file local, có dòng
//     "Trạng thái: ĐÃ DUYỆT / CHỜ DUYỆT") và <thư mục>/status.json. Dùng để kéo bản admin sửa / duyệt trên web về máy dựng phim.
import fs from 'node:fs';
import path from 'node:path';
import { query, pool } from '../db/pool.js';
import { INSTRUCTION, isApprovedText, normalizeScript, parseHeader, withStatusLine } from '../lib/cartoonScript.js';

const SERIES_TITLE = 'Thế giới quanh em';
const subjectCodeOf = (dir) => (/^TuNhien/i.test(dir) ? 'NATURE_SOCIETY' : /^DaoDuc/i.test(dir) ? 'MORAL' : null);
const subjectDirOf = (code, grade) => (code === 'MORAL' ? 'DaoDuc' : grade === 1 ? 'TuNhienXaHoi' : 'TuNhienVaXaHoi');

const [cmd, dirArg, ...rest] = process.argv.slice(2);
const flag = (f) => rest.includes(f);
const opt = (f) => { const i = rest.indexOf(f); return i >= 0 ? rest[i + 1] : null; };

async function subjectIds() {
  const { rows } = await query(`SELECT id, code FROM subjects WHERE code IN ('NATURE_SOCIETY','MORAL')`);
  return Object.fromEntries(rows.map((r) => [r.code, r.id]));
}

function loadSummaries(dir) {
  const out = {};
  if (!dir) return out;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) Object.assign(out, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  return out;
}

async function doImport(root) {
  const dry = flag('--dry');
  const overwrite = flag('--overwrite');
  const force = flag('--force');
  const summaries = loadSummaries(opt('--summaries'));
  const subj = await subjectIds();
  const stat = { created: 0, updated: 0, same: 0, skipped: 0 };
  for (const grade of fs.readdirSync(root).filter((g) => /^\d+$/.test(g)).sort()) {
    for (const sdir of fs.readdirSync(path.join(root, grade)).sort()) {
      const code = subjectCodeOf(sdir);
      if (!code || !fs.statSync(path.join(root, grade, sdir)).isDirectory()) continue;
      for (const file of fs.readdirSync(path.join(root, grade, sdir)).filter((f) => f.endsWith('.txt')).sort()) {
        const key = file.replace(/\.txt$/, '');
        const text = normalizeScript(fs.readFileSync(path.join(root, grade, sdir, file), 'utf8'));
        const hdr = parseHeader(text);
        if (!hdr.episode_no) { console.warn('✖ bỏ qua (không đọc được dòng tiêu đề):', file); stat.skipped += 1; continue; }
        const status = isApprovedText(text) ? 'APPROVED' : 'PENDING';
        const summary = summaries[key] || '';
        const g = Number(grade);
        const cur = (await query(`SELECT * FROM cartoon_episodes WHERE grade_level=$1 AND subject_id=$2 AND episode_no=$3`, [g, subj[code], hdr.episode_no])).rows[0];
        const tag = `lớp ${g} ${sdir} tập ${hdr.episode_no}`;
        if (!cur) {
          console.log('+ tạo', tag, '·', hdr.title, '·', status);
          stat.created += 1;
          if (!dry) {
            await query(
              `INSERT INTO cartoon_episodes(grade_level,subject_id,episode_no,title,summary,series_title,status,video_source,
                                            script_key,script_text,script_status,script_approved_at)
               VALUES($1,$2,$3,$4,$5,$6,'DRAFT','youtube',$7,$8,$9,CASE WHEN $9='APPROVED' THEN now() END)`,
              [g, subj[code], hdr.episode_no, hdr.title, summary, SERIES_TITLE, key, text, status]);
          }
          continue;
        }
        const editedOnWeb = !!cur.script_updated_by;
        const sets = {};
        if (cur.script_key !== key) sets.script_key = key;
        const canScript = !cur.script_text?.trim() || (overwrite && (!editedOnWeb || force));
        if (canScript && cur.script_text !== text) Object.assign(sets, { script_text: text, script_status: status });
        if (overwrite && editedOnWeb && !force && cur.script_text !== text) console.log('  giữ bản sửa trên web:', tag);
        if (summary && (!cur.summary?.trim() || overwrite) && cur.summary !== summary) sets.summary = summary;
        // Tập đã đăng giữ tên đang hiện trên web (admin tự đổi nếu muốn); tập nháp lấy tên theo kịch bản.
        if (overwrite && hdr.title && cur.title !== hdr.title) {
          if (cur.status === 'PUBLISHED') console.log(`  giữ tên tập đã đăng "${cur.title}" (kịch bản: "${hdr.title}")`, tag);
          else sets.title = hdr.title;
        }
        if (!cur.series_title) sets.series_title = SERIES_TITLE;
        const cols = Object.keys(sets);
        if (!cols.length) { stat.same += 1; continue; }
        console.log('~ sửa', tag, '·', cols.join(', '));
        stat.updated += 1;
        if (!dry) {
          const extra = sets.script_status ? `, script_approved_at=CASE WHEN $${cols.length + 2}='APPROVED' THEN now() ELSE NULL END, script_approved_by=NULL` : '';
          await query(`UPDATE cartoon_episodes SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(', ')}${extra}, updated_at=now() WHERE id=$1`,
            [cur.id, ...cols.map((c) => sets[c]), ...(sets.script_status ? [sets.script_status] : [])]);
        }
      }
    }
  }
  console.log(`${dry ? '[thử] ' : ''}tạo ${stat.created}, sửa ${stat.updated}, giữ nguyên ${stat.same}, bỏ qua ${stat.skipped}`);
}

async function doExport(root) {
  const { rows } = await query(
    `SELECT e.grade_level, e.episode_no, e.script_key, e.script_text, e.script_status, e.script_updated_at, s.code
       FROM cartoon_episodes e JOIN subjects s ON s.id=e.subject_id
      WHERE e.script_key IS NOT NULL AND e.script_text <> '' ORDER BY e.grade_level, s.code, e.episode_no`);
  const status = {};
  for (const r of rows) {
    const dir = path.join(root, String(r.grade_level), subjectDirOf(r.code, r.grade_level));
    fs.mkdirSync(dir, { recursive: true });
    const lines = withStatusLine(r.script_text, r.script_status === 'APPROVED').split('\n');
    const at = lines.findIndex((l) => l.startsWith('Trạng thái:'));
    lines.splice(at + 1, 0, '', INSTRUCTION);
    fs.writeFileSync(path.join(dir, `${r.script_key}.txt`), lines.join('\n').replace(/\n{3,}/g, '\n\n'));
    status[r.script_key] = { status: r.script_status, updated_at: r.script_updated_at };
  }
  fs.writeFileSync(path.join(root, 'status.json'), JSON.stringify(status, null, 1));
  console.log(`đã xuất ${rows.length} kịch bản → ${root}`);
}

try {
  if (cmd === 'import' && dirArg) await doImport(path.resolve(dirArg));
  else if (cmd === 'export' && dirArg) await doExport(path.resolve(dirArg));
  else { console.log('Cách dùng: cartoonScripts.js import <thư mục> [--summaries <thư mục>] [--overwrite] [--force] [--dry] | export <thư mục>'); process.exitCode = 1; }
} finally { await pool?.end?.(); }
