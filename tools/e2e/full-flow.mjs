#!/usr/bin/env node
// Kiểm thử đầu-cuối luồng học tập (Case 1 → 9) qua API, đúng như các màn hình web gọi.
//
// Chạy local (backend dev, mail ở chế độ console):
//   E2E_BASE_URL=http://localhost:4000 E2E_MAIL_LOG=../../../localdev/backend.log \
//   E2E_ADMIN_PASSWORD='...' node tools/e2e/full-flow.mjs
//
// Chạy trên server: đặt E2E_BASE_URL tới domain thật; xác minh email bằng DB khi không đọc được
// log thư (E2E_DATABASE_URL), hoặc đặt E2E_MAIL_LOG tới file log pm2 nếu MAIL_PROVIDER=console.
//
// Biến môi trường:
//   E2E_BASE_URL          (mặc định http://localhost:4000)
//   E2E_ADMIN_EMAIL       (mặc định admin@lophoctructuyen.com.vn)
//   E2E_ADMIN_PASSWORD    mật khẩu admin hiện tại (lần đầu local: Admin@123 → script đổi sang E2E_ADMIN_NEW_PASSWORD)
//   E2E_ADMIN_NEW_PASSWORD
//   E2E_MAIL_LOG          file log chứa thư dev (để lấy link xác minh email)
//   E2E_DATABASE_URL      dự phòng: kích hoạt tài khoản test trực tiếp trong DB
//   E2E_EMAIL_BASE        hộp thư thật dùng cho tài khoản test trên server (xem dưới)
//   E2E_SKIP_AI=1         bỏ qua các bước gọi OpenAI
//   E2E_DB_USERS=1        (cần E2E_DATABASE_URL) tạo tài khoản test thẳng trong DB, không qua đăng ký/SES;
//                         bỏ các bước admin, chỉ đọc năm học + định tuyến AI từ DB
//   E2E_TEACHER_PLAN      gói gán cho giáo viên test khi E2E_DB_USERS=1 (vd SUPER_VIP)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const requireBackend = createRequire(path.join(root, 'backend/package.json'));
const ExcelJS = requireBackend('exceljs');

const BASE = (process.env.E2E_BASE_URL || 'http://localhost:4000').replace(/\/$/, '');
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'admin@lophoctructuyen.com.vn';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || 'Admin@123';
const ADMIN_NEW_PASSWORD = process.env.E2E_ADMIN_NEW_PASSWORD || 'E2E-Admin-Pass-2026!';
const MAIL_LOG = process.env.E2E_MAIL_LOG;
const SKIP_AI = process.env.E2E_SKIP_AI === '1';
// Server thật: tạo tài khoản test trong DB (không gửi thư) và không đăng nhập admin (admin cần MFA qua email).
const DB_USERS = process.env.E2E_DB_USERS === '1';
const RUN = Date.now().toString(36).slice(-6);
const PASSWORD = 'E2E-Test-Pass-2026!';
// Trên server dùng hộp thư thật (gmail hỗ trợ dấu +) để thư xác minh không bị trả về (bounce) làm hại uy tín SES:
//   E2E_EMAIL_BASE=ten.ban@gmail.com  →  ten.ban+gv.<run>@gmail.com
const EMAIL_BASE = process.env.E2E_EMAIL_BASE;
const emailFor = (role) => (EMAIL_BASE ? EMAIL_BASE.replace('@', `+${role}.${RUN}@`) : `${role}.${RUN}@e2e.test`);
const phoneFor = (n) => `09${String((Number.parseInt(RUN, 36) * 7 + n) % 100000000).padStart(8, '0')}`;

// ===== Kết quả =====
const results = [];
const ctx = {};
let currentCase = '';
const startCase = (name) => { currentCase = name; console.log(`\n━━ ${name}`); };
function record(ok, name, detail = '') {
  results.push({ case: currentCase, name, ok, detail });
  console.log(`${ok ? '  ✔' : '  ✘'} ${name}${detail ? ` — ${detail}` : ''}`);
  return ok;
}
async function step(name, fn) {
  try {
    const out = await fn();
    record(true, name, typeof out === 'string' ? out : '');
    return out;
  } catch (err) {
    record(false, name, err.message);
    return undefined;
  }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ===== HTTP =====
class Client {
  constructor(label) { this.label = label; this.token = null; this.ws = null; }
  async req(method, url, { body, form, raw } = {}) {
    const headers = { 'Accept-Language': 'vi' };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (this.ws) headers['X-Workspace-Id'] = this.ws;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + '/api' + url, { method, headers, body: form || (body !== undefined ? JSON.stringify(body) : undefined) });
    if (raw) return res;
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const err = new Error(`${this.label} ${method} ${url} → ${res.status} ${data?.code || ''} ${data?.message || ''}`.trim());
      err.status = res.status; err.data = data;
      throw err;
    }
    return data;
  }
  get(u) { return this.req('GET', u); }
  post(u, body = {}) { return this.req('POST', u, { body }); }
  put(u, body) { return this.req('PUT', u, { body }); }
  patch(u, body) { return this.req('PATCH', u, { body }); }
  upload(u, form) { return this.req('POST', u, { form }); }
}

// ===== Xác minh email (mock mail) =====
async function verificationToken(email) {
  if (!MAIL_LOG) return null;
  for (let i = 0; i < 20; i += 1) {
    const log = fs.readFileSync(MAIL_LOG, 'utf8');
    const blocks = log.split('📧 [DEV MAIL] To: ').filter((b) => b.startsWith(email));
    const last = blocks.at(-1);
    const m = last && last.match(/verify-email\?token=([A-Za-z0-9_-]+)/);
    if (m) return m[1];
    await sleep(250);
  }
  return null;
}
async function activateViaDb(email) {
  if (!process.env.E2E_DATABASE_URL) throw new Error('No mail log and no E2E_DATABASE_URL to activate account');
  const pg = requireBackend('pg');
  const c = new pg.Client(process.env.E2E_DATABASE_URL);
  await c.connect();
  await c.query(`UPDATE users SET status='active', email_verified_at=now() WHERE email=$1`, [email]);
  await c.end();
}

/**
 * Server thật: tạo tài khoản test thẳng trong DB (đúng các bảng mà /auth/register ghi), không đi qua
 * luồng đăng ký nên không có thư xác minh nào được gửi qua SES.
 */
async function createUserInDb({ email, fullName, accountType, phone }) {
  const pg = requireBackend('pg');
  const bcrypt = requireBackend('bcryptjs');
  const hash = await bcrypt.hash(PASSWORD, 10);
  const c = new pg.Client(process.env.E2E_DATABASE_URL);
  await c.connect();
  try {
    await c.query('BEGIN');
    const person = await c.query(`INSERT INTO persons(full_name) VALUES ($1) RETURNING id`, [fullName]);
    const { rows: [user] } = await c.query(
      `INSERT INTO users(person_id,email,phone,password_hash,full_name,account_type,locale,status,email_verified_at)
       VALUES ($1,$2,$3,$4,$5,$6,'vi','active',now()) RETURNING *`,
      [person.rows[0].id, email, phone, hash, fullName, accountType],
    );
    await c.query(
      `INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,verified_at,source)
       VALUES ($1,'email',$2,$2,now(),'account'),($1,'phone',$3,$3,NULL,'account')`,
      [person.rows[0].id, email, phone],
    );
    if (accountType === 'teacher') {
      const ws = await c.query(`INSERT INTO workspaces(type,name,owner_user_id) VALUES ('personal',$1,$2) RETURNING id`, [fullName, user.id]);
      await c.query(
        `INSERT INTO workspace_members(workspace_id,user_id,role_id,status,joined_at)
         SELECT $1,$2,id,'active',now() FROM roles WHERE key='owner' AND workspace_id IS NULL`,
        [ws.rows[0].id, user.id],
      );
      // Gói của tài khoản test (vd SUPER_VIP để thử AI chấm ảnh — gói FREE trên server có hạn mức 0).
      if (process.env.E2E_TEACHER_PLAN) {
        await c.query(
          `INSERT INTO account_subscriptions(account_id,plan_version_id,starts_at,ends_at,state)
           SELECT $1,v.id,now(),now()+interval '7 days','ACTIVE' FROM plan_versions v JOIN subscription_plans p ON p.id=v.plan_id
            WHERE p.code=$2 AND v.status='ACTIVE' ORDER BY v.version DESC LIMIT 1`,
          [user.id, process.env.E2E_TEACHER_PLAN],
        );
      }
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    await c.end();
  }
}

async function dbQuery(sql, params = []) {
  const pg = requireBackend('pg');
  const c = new pg.Client(process.env.E2E_DATABASE_URL);
  await c.connect();
  try { return (await c.query(sql, params)).rows; } finally { await c.end(); }
}

async function registerAndLogin(label, { email, fullName, accountType, phone }) {
  const client = new Client(label);
  if (DB_USERS) {
    await createUserInDb({ email, fullName, accountType, phone: phone.startsWith("0") ? `+84${phone.slice(1)}` : phone });
    const login = await client.post('/auth/login', { identifier: email, password: PASSWORD });
    expect(login.token, 'login returned no token');
    client.token = login.token;
    client.user = login.user;
    expect(client.user.account_type === accountType, `account_type ${client.user.account_type} != ${accountType}`);
    return client;
  }
  const reg = await client.post('/auth/register', { email, phone, password: PASSWORD, fullName, accountType });
  if (reg.token) {
    client.token = reg.token;
  } else {
    const token = await verificationToken(email);
    if (token) {
      const v = await client.post('/auth/verify-email', { token });
      expect(v.token, 'verify-email did not return a session');
    } else {
      await activateViaDb(email);
    }
  }
  const login = await client.post('/auth/login', { identifier: email, password: PASSWORD });
  expect(login.token, 'login returned no token');
  client.token = login.token;
  client.user = login.user;
  expect(client.user.account_type === accountType, `account_type ${client.user.account_type} != ${accountType}`);
  return client;
}

// ===== File test =====
async function xlsxBuffer(headers, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const fileForm = (field, buffer, name, type, extra = {}) => {
  const form = new FormData();
  form.append(field, new Blob([buffer], { type }), name);
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  return form;
};
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const LAST = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Phan', 'Vũ', 'Đặng', 'Bùi', 'Đỗ'];
const MID = ['Minh', 'Thu', 'Gia', 'Ngọc', 'Quốc', 'Bảo', 'Thanh', 'Khánh'];
const FIRST = ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khoa', 'Linh', 'Nam', 'Phúc', 'Trang', 'Vy', 'Yến'];
const studentName = (i) => `${LAST[i % 10]} ${MID[i % 8]} ${FIRST[i % 12]} ${String.fromCharCode(65 + (i % 26))}`;
const code = (i) => `E${RUN.toUpperCase()}${String(i).padStart(2, '0')}`;

/** Ma trận đề sửa từ template gốc: 3 chương, 10 câu, 10 điểm (để test nhanh, ít tốn AI). */
async function modifiedMatrix() {
  const src = path.join(root, 'templates/Ma_tran_va_dac_ta_de_kiem_tra_Template.xlsx');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(src);
  const ws = wb.worksheets[0];
  ws.getCell('A1').value = 'MA TRẬN ĐỀ KIỂM TRA 45 PHÚT TOÁN 8 (BẢN TEST E2E)';
  const plan = {
    6: { B: 'Chương I. Đa thức (ôn tập)', C: 'Đơn thức, bậc của đơn thức; nhân đơn thức với đa thức', D: '2\n(1,0)', N: '1\n(2,0)' },
    7: { B: 'Chương II. Hằng đẳng thức', C: 'Bình phương của một tổng/hiệu; hiệu hai bình phương', G: '2 ý\n(1,0)', K: '1\n(1,0)', O: '1\n(2,0)' },
    8: { B: 'Chương III. Tứ giác', C: 'Tổng các góc của tứ giác; tính chất hình chữ nhật', D: '2\n(1,0)', N: '1\n(2,0)' },
  };
  const matrixCols = 'DEFGHIJKLMNO'.split('');
  for (const rowNo of [6, 7, 8, 9, 10]) {
    for (const col of matrixCols) ws.getCell(`${col}${rowNo}`).value = null;
    for (const col of ['P', 'Q', 'R', 'S']) ws.getCell(`${col}${rowNo}`).value = null;
    if (rowNo >= 9) for (const col of ['A', 'B', 'C']) ws.getCell(`${col}${rowNo}`).value = null;
    for (const [col, v] of Object.entries(plan[rowNo] || {})) ws.getCell(`${col}${rowNo}`).value = v;
  }
  const counts = { D: 4, G: 2, K: 1, N: 2, O: 1 };
  const points = { D: 2, G: 1, K: 1, N: 4, O: 2 };
  for (const col of matrixCols) {
    ws.getCell(`${col}11`).value = counts[col] || 0;
    ws.getCell(`${col}12`).value = points[col] || 0;
  }
  ws.getCell('S11').value = 10;
  ws.getCell('S12').value = 10;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const NORMAL_QUESTIONS = [
  { type: 'single_choice', content: 'Bậc của đơn thức 3x^2y^3 là bao nhiêu?', options: [{ id: 'A', text: '2' }, { id: 'B', text: '3' }, { id: 'C', text: '5' }, { id: 'D', text: '6' }], correctAnswer: 'C', points: 2, difficulty: 'recognition' },
  { type: 'true_false', content: 'Khẳng định: (a + b)^2 = a^2 + 2ab + b^2', correctAnswer: true, points: 2, difficulty: 'recognition' },
  { type: 'short_answer', content: 'Tính giá trị biểu thức 2 + 3·4', correctAnswer: ['14'], points: 2, difficulty: 'comprehension' },
  { type: 'essay', content: 'Khai triển và rút gọn (x + 2)(x − 3).', rubric: 'Nhân phân phối đúng x^2 − 3x + 2x − 6 (2 điểm); rút gọn đúng x^2 − x − 6 (2 điểm).', points: 4, difficulty: 'application_low' },
];

async function waitFor(fn, { timeoutMs = 180000, intervalMs = 3000 } = {}) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > until) throw new Error('timeout');
    await sleep(intervalMs);
  }
}

async function notificationsOf(client, contains) {
  const list = await client.get('/notifications');
  const items = Array.isArray(list) ? list : list.items || list.notifications || [];
  return items.filter((n) => `${n.title} ${n.body || ''}`.includes(contains));
}

// =====================================================================
async function main() {
  console.log(`E2E run ${RUN} → ${BASE}`);

  // ---------- Chuẩn bị: admin ----------
  startCase('Chuẩn bị (admin): năm học, học kỳ, định tuyến AI');
  const admin = new Client('admin');
  if (DB_USERS) {
    const ok = await step('Có năm học hệ thống đang diễn ra (đọc DB)', async () => {
      const rows = await dbQuery(
        `SELECT y.code, count(t.id)::int AS terms FROM academic_years y LEFT JOIN academic_terms t ON t.academic_year_id=y.id
          WHERE y.school_id IS NULL AND y.workspace_id IS NULL AND CURRENT_DATE BETWEEN y.start_date AND y.end_date GROUP BY y.code`,
      );
      expect(rows[0], 'chưa có năm học hệ thống đang diễn ra — admin cần tạo ở Quản trị hệ thống → Năm học');
      return `${rows[0].code} (${rows[0].terms} học kỳ)`;
    });
    await step('Định tuyến AI (đọc DB, không sửa cấu hình thật)', async () => {
      const rows = await dbQuery(
        `SELECT p.code, r.capability, r.provider, r.quota_units FROM ai_routing_policies r JOIN plan_versions v ON v.id=r.plan_version_id
           JOIN subscription_plans p ON p.id=v.plan_id WHERE v.status='ACTIVE' AND p.code=$1 ORDER BY 2`,
        [process.env.E2E_TEACHER_PLAN || 'FREE'],
      );
      return rows.map((r) => `${r.capability}=${r.provider}/${r.quota_units}`).join(', ');
    });
    if (!ok) return finish();
  } else {
  await step('Admin đăng nhập', async () => {
    let login;
    try {
      login = await admin.post('/auth/login', { identifier: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    } catch (e) {
      login = await admin.post('/auth/login', { identifier: ADMIN_EMAIL, password: ADMIN_NEW_PASSWORD });
    }
    admin.token = login.token;
    if (login.user?.must_change_password) {
      const ch = await admin.post('/auth/change-password', { currentPassword: ADMIN_PASSWORD, newPassword: ADMIN_NEW_PASSWORD });
      admin.token = ch.token;
      return 'đã đổi mật khẩu bắt buộc lần đầu';
    }
    return '';
  });
  await step('Admin tạo năm học hệ thống (nếu chưa có năm học hiện hành)', async () => {
    const years = await admin.get('/admin/academic-years');
    const today = new Date().toISOString().slice(0, 10);
    const current = years.find((y) => String(y.start_date).slice(0, 10) <= today && String(y.end_date).slice(0, 10) >= today);
    if (current) return `đã có năm học ${current.code}`;
    const y = new Date().getMonth() >= 7 ? new Date().getFullYear() : new Date().getFullYear() - 1;
    const created = await admin.post('/admin/academic-years', {
      code: `${y}-${y + 1}`, startDate: `${y}-08-15`, endDate: `${y + 1}-07-31`,
      terms: [{ code: 'HK1', name: 'Học kỳ I', startDate: `${y}-08-15`, endDate: `${y + 1}-01-15` }, { code: 'HK2', name: 'Học kỳ II', startDate: `${y + 1}-01-16`, endDate: `${y + 1}-07-31` }],
    });
    return `tạo ${created.code}`;
  });
  await step('Giáo viên KHÔNG được tạo năm học (API admin bị chặn)', async () => {
    // kiểm tra lại sau khi có tài khoản giáo viên — xem Case 1
    return 'kiểm tra ở Case 1';
  });
  await step('Admin chuyển định tuyến AI của mọi gói sang OpenAI', async () => {
    const routing = await admin.get('/admin/ai-routing');
    let changed = 0;
    for (const plan of ['FREE', 'VIP', 'SUPER_VIP']) {
      for (const capability of routing.capabilities) {
        const cur = routing.routes.find((x) => x.plan_code === plan && x.capability === capability);
        if (cur?.provider === 'OPENAI' && Number(cur.quota_units) >= 100) continue;
        await admin.put('/admin/ai-routing', { planCode: plan, capability, provider: 'OPENAI', model: null, quotaUnits: Math.max(Number(cur?.quota_units || 0), 1000) });
        changed += 1;
      }
    }
    return `${changed} mục cập nhật`;
  });
  }

  // ---------- Case 1 ----------
  startCase('Case 1: tạo tài khoản giáo viên, học sinh, 2 phụ huynh và đăng nhập');
  const teacher = await step(`${DB_USERS ? 'Tạo trong DB' : 'Đăng ký + xác minh email'} + đăng nhập giáo viên`, () => registerAndLogin('teacher', { email: emailFor('gv'), fullName: `Cô Lan E2E ${RUN}`, accountType: 'teacher', phone: phoneFor(1) }));
  const student = await step(`${DB_USERS ? 'Tạo trong DB' : 'Đăng ký + xác minh email'} + đăng nhập học sinh`, () => registerAndLogin('student', { email: emailFor('hs'), fullName: studentName(2), accountType: 'student', phone: phoneFor(2) }));
  const parent1 = await step(`${DB_USERS ? 'Tạo trong DB' : 'Đăng ký + xác minh email'} + đăng nhập phụ huynh 1`, () => registerAndLogin('parent1', { email: emailFor('ph1'), fullName: `Trần Thị Mai ${RUN}`, accountType: 'parent', phone: phoneFor(3) }));
  const parent2 = await step(`${DB_USERS ? 'Tạo trong DB' : 'Đăng ký + xác minh email'} + đăng nhập phụ huynh 2`, () => registerAndLogin('parent2', { email: emailFor('ph2'), fullName: `Lê Văn Hùng ${RUN}`, accountType: 'parent', phone: phoneFor(4) }));
  if (!teacher || !student || !parent1 || !parent2) return finish();
  await step('Giáo viên có không gian cá nhân', async () => {
    const list = await teacher.get('/workspaces');
    const personal = list.find((w) => w.type === 'personal');
    expect(personal, 'no personal workspace');
    teacher.ws = personal.id;
    return personal.name;
  });
  await step('Giáo viên không truy cập được API quản trị năm học', async () => {
    try { await teacher.get('/admin/academic-years'); } catch (e) { expect(e.status === 403, `status ${e.status}`); return '403'; }
    throw new Error('teacher could read admin academic years');
  });

  // ---------- Case 2 ----------
  startCase('Case 2: lớp học, nhập 40 học sinh, nhập phụ huynh, gán, thêm tay');
  const cls = await step('Giáo viên tạo lớp (tự gắn năm học + lớp bộ môn)', async () => {
    const c = await teacher.post('/classes', { name: `8A1 E2E ${RUN}`, subject: 'Toán', gradeLevel: '8', schoolYear: '2026-2027' });
    expect(c.join_code, 'no join code');
    expect(c.academic_year_id, 'class not attached to an academic year');
    ctx.cls = c;
    return `mã lớp ${c.join_code}`;
  });
  if (!cls) return finish();
  const classId = ctx.cls.id;
  await step('Lớp có lớp bộ môn + học kỳ (dùng để giao bài và bảng điểm)', async () => {
    const context = await teacher.get('/v1/calendar/context');
    const sc = context.find((x) => x.physical_class_id === classId);
    expect(sc, 'no subject class');
    expect(sc.terms?.length, 'no terms');
    ctx.subjectClassId = sc.subject_class_id;
    ctx.terms = sc.terms;
    return `${sc.subject_name} · ${sc.terms.map((t) => t.name).join(', ')}`;
  });
  await step('Nhập 40 học sinh từ file Excel (xem trước → xác nhận)', async () => {
    const rows = Array.from({ length: 40 }, (_, k) => [studentName(k + 1), code(k + 1), `${String((k % 27) + 1).padStart(2, '0')}/0${(k % 9) + 1}/2013`, k % 2 ? 'Nam' : 'Nữ']);
    const buf = await xlsxBuffer(['Họ tên', 'Mã HS', 'Ngày sinh', 'Giới tính'], rows);
    const preview = await teacher.upload(`/classes/${classId}/students/import`, fileForm('file', buf, 'hoc-sinh.xlsx', XLSX));
    expect(preview.total === 40, `preview total ${preview.total}`);
    const commit = await teacher.post(`/classes/${classId}/students/imports/${preview.batchId}/commit`, { previewHash: preview.previewHash });
    expect(commit.enrolled === 40, `enrolled ${commit.enrolled}`);
    const list = await teacher.get(`/classes/${classId}/students`);
    expect(list.length === 40, `class has ${list.length}`);
    ctx.students = list;
    return '40/40';
  });
  await step('Nhập danh sách phụ huynh từ file Excel và gán với học sinh (theo mã HS)', async () => {
    const rows = Array.from({ length: 40 }, (_, k) => {
      const i = k + 1;
      if (i === 1) return [code(i), studentName(i), `Trần Thị Mai (hồ sơ lớp) ${RUN}`, 'Mẹ', '0912000001', ''];
      return [code(i), studentName(i), `Phụ huynh của ${studentName(i)}`, i % 2 ? 'Mẹ' : 'Bố', `0913${String(i).padStart(6, '0')}`, `ph.${RUN}.${i}@e2e.test`];
    });
    const buf = await xlsxBuffer(['Mã HS', 'Họ tên học sinh', 'Họ tên phụ huynh', 'Quan hệ', 'Số điện thoại', 'Email'], rows);
    const preview = await teacher.upload(`/classes/${classId}/guardians/import`, fileForm('file', buf, 'phu-huynh.xlsx', XLSX));
    expect(preview.total === 40 && preview.invalid === 0, `preview ${preview.total} rows, ${preview.invalid} invalid`);
    const done = await teacher.upload(`/classes/${classId}/guardians/import`, fileForm('file', buf, 'phu-huynh.xlsx', XLSX, { commit: 'true' }));
    expect(done.committed && done.linked === 40, JSON.stringify(done));
    return `${done.created} hồ sơ phụ huynh, ${done.linked} liên kết`;
  });
  await step('File phụ huynh có dòng sai bị báo lỗi, không ghi', async () => {
    const buf = await xlsxBuffer(['Mã HS', 'Họ tên phụ huynh', 'Số điện thoại'], [['KHONGCO', 'Ai đó', 'abc']]);
    const preview = await teacher.upload(`/classes/${classId}/guardians/import`, fileForm('file', buf, 'sai.xlsx', XLSX));
    expect(preview.invalid === 1, 'invalid row not detected');
    return preview.rows[0].errors.join(', ');
  });
  await step('Thêm 1 học sinh bằng tay', async () => {
    const r = await teacher.post(`/classes/${classId}/students`, { fullName: `Học Sinh Thêm Tay ${RUN}`, studentCode: code(41) });
    ctx.manualStudentId = r.studentId;
    const list = await teacher.get(`/classes/${classId}/students`);
    expect(list.length === 41, `class has ${list.length}`);
    return '41 học sinh';
  });
  await step('Thêm 1 phụ huynh bằng tay (gán với học sinh vừa thêm)', async () => {
    await teacher.post(`/classes/${classId}/guardians`, { studentId: ctx.manualStudentId, fullName: `Phụ Huynh Thêm Tay ${RUN}`, relationship: 'Bố', phone: '0914000041' });
    const list = await teacher.get(`/classes/${classId}/guardians`);
    const active = list.filter((g) => g.status === 'ACTIVE');
    expect(active.length === 41, `${active.length} active guardians`);
    ctx.guardians = list;
    return '41 phụ huynh đã gán';
  });

  // ---------- Case 3 ----------
  startCase('Case 3: giáo viên ghép phụ huynh trong danh sách với tài khoản phụ huynh 1');
  await step('Giáo viên ghép hồ sơ phụ huynh của HS số 1 với tài khoản PH1 (theo email)', async () => {
    const rel = ctx.guardians.find((g) => g.student_code === code(1));
    expect(rel, 'guardian of student 1 not found');
    const out = await teacher.post(`/classes/${classId}/guardians/${rel.id}/link-account`, { contact: parent1.user.email });
    return `chờ PH1 xác nhận (${out.account.full_name})`;
  });
  await step('PH1 nhận thông báo và xác nhận liên kết', async () => {
    const n = await notificationsOf(parent1, 'Xác nhận liên kết');
    expect(n.length, 'parent1 got no link notification');
    const reqs = await parent1.get('/parent/link-requests');
    expect(reqs.length === 1, `${reqs.length} pending requests`);
    await parent1.post(`/parent/link-requests/${reqs[0].id}/decision`, { decision: 'accept' });
    const children = await parent1.get('/parent/children');
    expect(children.some((c) => c.student_code === code(1)), 'child 1 not visible');
    return `con: ${children.map((c) => c.full_name).join(', ')}`;
  });
  await step('Danh sách phụ huynh của lớp hiển thị PH1 đã có tài khoản', async () => {
    const list = await teacher.get(`/classes/${classId}/guardians`);
    const rel = list.find((g) => g.student_code === code(1));
    expect(rel?.has_account, 'guardian not marked as having account');
    return rel.account_name;
  });

  // ---------- Case 4 ----------
  startCase('Case 4: học sinh và phụ huynh 2 vào lớp bằng mã lớp');
  await step('Học sinh vào lớp bằng mã lớp + mã học sinh (nhận đúng hồ sơ HS số 2)', async () => {
    const r = await student.post('/student/join', { code: ctx.cls.join_code, studentCode: code(2) });
    const classes = await student.get('/v1/portal/classes');
    expect(classes.some((c) => c.id === classId), 'class not in student portal');
    const list = await teacher.get(`/classes/${classId}/students`);
    expect(list.length === 41, `class has ${list.length} (duplicate created?)`);
    expect(list.find((s) => s.student_code === code(2))?.has_account, 'roster entry not linked to account');
    return r.class_name;
  });
  await step('Phụ huynh 2 gửi yêu cầu vào lớp bằng mã lớp + mã HS của con', async () => {
    const r = await parent2.post('/parent/join', { code: ctx.cls.join_code, studentCode: code(2), relationship: 'Bố' });
    expect(r.status === 'PENDING', `status ${r.status}`);
    return `chờ duyệt (${r.student_name})`;
  });
  await step('Giáo viên nhận thông báo và duyệt yêu cầu của PH2', async () => {
    const n = await notificationsOf(teacher, 'xin làm phụ huynh');
    expect(n.length, 'teacher got no guardian request notification');
    const list = await teacher.get(`/classes/${classId}/guardians`);
    const pending = list.find((g) => g.status === 'PENDING' && g.account_id === parent2.user.id);
    expect(pending, 'pending request not listed');
    await teacher.post(`/classes/${classId}/guardians/${pending.id}/decision`, { decision: 'approve' });
    const children = await parent2.get('/parent/children');
    expect(children.some((c) => c.student_code === code(2)), 'child not visible to parent2');
    return 'đã duyệt';
  });
  await step('Mã lớp sai / mã HS sai bị từ chối', async () => {
    let ok = 0;
    try { await parent2.post('/parent/join', { code: 'ZZZZZZ', studentCode: code(2) }); } catch (e) { if (e.status === 404) ok += 1; }
    try { await parent2.post('/parent/join', { code: ctx.cls.join_code, studentCode: 'KHONGCO' }); } catch (e) { if (e.status === 404) ok += 1; }
    expect(ok === 2, 'invalid codes accepted');
    return '404';
  });

  // ---------- Case 5 ----------
  startCase('Case 5: tạo đề thi / bài tập (thường, AI, ma trận Excel)');
  await step('Tạo bài tập bằng cách thông thường (thêm câu hỏi, công bố)', async () => {
    const exam = await teacher.post('/exams', { title: `Bài tập Đa thức ${RUN}`, subject: 'Toán', gradeLevel: '8', kind: 'exercise', durationMinutes: 30 });
    const items = [];
    for (const q of NORMAL_QUESTIONS) {
      const created = await teacher.post('/questions', { ...q, subject: 'Toán', gradeLevel: '8', topic: 'Đa thức' });
      items.push({ questionId: created.id || created.question?.id, points: q.points });
    }
    await teacher.put(`/exams/${exam.id}/questions`, { items });
    const pub = await teacher.post(`/exams/${exam.id}/publish`);
    expect(pub.status === 'published', `status ${pub.status}`);
    ctx.normalExam = exam;
    return `${items.length} câu, 10 điểm`;
  });
  if (!SKIP_AI) {
    await step('Tạo đề kiểm tra bằng AI (chủ đề + cơ cấu đề)', async () => {
      const gen = await teacher.post('/ai/generate-exam', {
        title: `Kiểm tra 15 phút Hằng đẳng thức ${RUN}`, subject: 'Toán', gradeLevel: '8', topic: 'Hằng đẳng thức đáng nhớ',
        difficultyCounts: { recognition: 2, comprehension: 2, application_low: 1, application_high: 0 },
        sections: [{ type: 'single_choice', count: 3, points: 2 }, { type: 'true_false', count: 1, points: 1 }, { type: 'essay', count: 1, points: 3 }],
      });
      expect(gen.questions.length >= 4, `AI returned ${gen.questions.length} questions`);
      const exam = await teacher.post('/exams/from-questions', {
        exam: { title: `Kiểm tra 15 phút Hằng đẳng thức ${RUN}`, subject: 'Toán', gradeLevel: '8', kind: 'test', durationMinutes: 15 },
        questions: gen.questions.map((q) => ({ type: q.type, content: q.content, options: q.options, correctAnswer: q.correct_answer, explanation: q.explanation, rubric: q.rubric, points: q.points, difficulty: q.difficulty, subject: 'Toán', gradeLevel: '8' })),
      });
      const pub = await teacher.post(`/exams/${exam.id}/publish`);
      expect(pub.status === 'published', `status ${pub.status}`);
      ctx.aiExam = exam;
      return `${gen.questions.length}/${gen.requested} câu`;
    });
    await step('Tạo đề kiểm tra từ ma trận Excel (template đã sửa nội dung)', async () => {
      const buf = await modifiedMatrix();
      fs.writeFileSync(path.join(here, 'fixtures', 'ma-tran-test.xlsx'), buf);
      const parsed = await teacher.upload('/ai/parse-matrix', fileForm('file', buf, 'ma-tran-test.xlsx', XLSX));
      const qCount = parsed.sections.reduce((n, s) => n + s.count, 0);
      expect(qCount === 10, `matrix parsed ${qCount} questions`);
      expect(Math.abs(parsed.totalScore - 10) < 0.01, `total ${parsed.totalScore}`);
      expect(parsed.preview?.length, 'no excel preview returned');
      const gen = await teacher.post('/ai/generate-exam', {
        title: `Kiểm tra 45 phút theo ma trận ${RUN}`, subject: 'Toán', gradeLevel: '8', topic: 'Đa thức, hằng đẳng thức, tứ giác',
        difficultyCounts: parsed.difficultyCounts, sections: parsed.sections, sourceText: parsed.sourceText, matrixRequirements: parsed.requirements,
      });
      expect(gen.questions.length === 10, `AI returned ${gen.questions.length}/10`);
      const total = gen.questions.reduce((n, q) => n + Number(q.points), 0);
      const exam = await teacher.post('/exams/from-questions', {
        exam: { title: `Kiểm tra 45 phút theo ma trận ${RUN}`, subject: 'Toán', gradeLevel: '8', kind: 'test', durationMinutes: 45 },
        questions: gen.questions.map((q) => ({ type: q.type, content: q.content, options: q.options, correctAnswer: q.correct_answer, explanation: q.explanation, rubric: q.rubric, points: q.points, difficulty: q.difficulty })),
      });
      const pub = await teacher.post(`/exams/${exam.id}/publish`);
      expect(pub.status === 'published', `status ${pub.status}`);
      ctx.matrixExam = exam;
      return `10 câu, ${Math.round(total * 100) / 100} điểm`;
    });
  }

  // ---------- Case 6 ----------
  startCase('Case 6: giao bài cho lớp; học sinh và phụ huynh nhận thông báo');
  const due = new Date(Date.now() + 7 * 86400000).toISOString();
  await step('Giao bài tập (đề thường) cho lớp', async () => {
    const [a] = await teacher.post('/assignments', { examId: ctx.normalExam.id, classIds: [classId], dueAt: due, allowLate: true, gradeCategory: 'assignment' });
    expect(a.status === 'PUBLISHED' && a.recipients === 41, `status ${a.status}, ${a.recipients} recipients`);
    ctx.normalAssignment = a;
    return `${a.recipients} học sinh, thông báo ${a.notified.students} HS + ${a.notified.guardians} PH`;
  });
  if (ctx.matrixExam) {
    await step('Giao đề kiểm tra (ma trận) cho lớp', async () => {
      const [a] = await teacher.post('/assignments', { examId: ctx.matrixExam.id, classIds: [classId], dueAt: due, gradeCategory: 'test' });
      ctx.matrixAssignment = a;
      return `${a.question_count} câu`;
    });
  }
  await step('Tạo bài giao tự soạn (trang Bài giao) và công bố', async () => {
    const draft = await teacher.post('/v1/assignments', { subjectClassId: ctx.subjectClassId, termId: ctx.terms[0].id, title: `Phiếu bài tập về nhà ${RUN}` });
    await teacher.put(`/v1/assignments/${draft.id}/draft`, {
      baseVersion: 1,
      content: { blocks: [], instructions: 'Làm vào vở rồi chụp ảnh nộp.' },
      questions: [
        { content: { text: 'Tính 15 × 4.' }, maxPoints: 4, answerKey: { text: '60' } },
        { content: { text: 'Nêu tính chất hai đường chéo của hình chữ nhật.' }, maxPoints: 6, rubric: 'Bằng nhau (3đ), cắt nhau tại trung điểm mỗi đường (3đ).' },
      ],
    });
    const detail = await teacher.get(`/v1/assignments/${draft.id}`);
    const eligible = await teacher.get(`/v1/assignments/${draft.id}/eligible-recipients`);
    await teacher.post(`/v1/assignments/${draft.id}/publish`, { versionId: detail.versions[0].id, recipientEnrollmentIds: eligible.map((x) => x.enrollment_id), dueAt: due });
    ctx.v2Assignment = { id: draft.id };
    return `${eligible.length} học sinh`;
  });
  await step('Học sinh nhận thông báo bài mới và thấy bài trong cổng học sinh', async () => {
    const n = await notificationsOf(student, 'Bài mới');
    expect(n.length >= 2, `${n.length} notifications`);
    const list = await student.get('/v1/portal/assignments');
    expect(list.some((x) => x.id === ctx.normalAssignment.id), 'assignment missing in student portal');
    return `${n.length} thông báo, ${list.length} bài`;
  });
  await step('Phụ huynh 1 và 2 nhận thông báo bài mới của con', async () => {
    const n1 = await notificationsOf(parent1, 'có bài mới');
    const n2 = await notificationsOf(parent2, 'có bài mới');
    expect(n1.length >= 2 && n2.length >= 2, `PH1 ${n1.length}, PH2 ${n2.length}`);
    const kids = await parent1.get('/parent/children');
    const list = await parent1.get(`/parent/children/${kids[0].id}/assignments`);
    expect(list.some((x) => x.id === ctx.normalAssignment.id), 'assignment missing in parent portal');
    return `PH1 ${n1.length}, PH2 ${n2.length}`;
  });
  await step('Học sinh không thấy đáp án trong đề', async () => {
    const d = await student.get(`/v1/portal/assignments/${ctx.normalAssignment.id}`);
    expect(d.questions.length === 4, `${d.questions.length} questions`);
    expect(!JSON.stringify(d.questions).includes('answer_key') && !JSON.stringify(d.questions).includes('rubric'), 'answer key leaked');
    expect(d.questions[0].content.options.length === 4, 'options missing');
    ctx.studentNormal = d;
    return 'không lộ đáp án';
  });

  // ---------- Case 7 ----------
  startCase('Case 7: nộp bài trực tiếp trên web và nộp ảnh chụp');
  await step('Học sinh làm bài trực tiếp và nộp (câu khách quan tự chấm)', async () => {
    const d = ctx.studentNormal;
    const [q1, q2, q3, q4] = d.questions;
    const out = await student.post(`/v1/portal/submissions/${d.submission_id}/versions`, {
      answers: [
        { questionId: q1.id, content: { choice: 'C' } },
        { questionId: q2.id, content: { value: true } },
        { questionId: q3.id, content: { text: '14' } },
        { questionId: q4.id, content: { text: '(x+2)(x-3) = x^2 - 3x + 2x - 6 = x^2 - x - 6' } },
      ],
    });
    expect(Number(out.auto_score) === 6 && out.status === 'submitted', `auto ${out.auto_score}, status ${out.status}`);
    ctx.studentNormalSubmission = d.submission_id;
    return `tự chấm ${out.auto_score}/6 phần trắc nghiệm, chờ chấm tự luận`;
  });
  await step('Phụ huynh 1 chụp ảnh bài làm của con và nộp', async () => {
    const kids = await parent1.get('/parent/children');
    const d = await parent1.get(`/parent/assignments/${ctx.normalAssignment.id}?childId=${kids[0].id}`);
    const png = fs.readFileSync(path.join(here, 'fixtures', 'bai-lam-de-thuong.png'));
    const files = await parent1.upload(`/v1/portal/submissions/${d.submission_id}/files`, fileForm('images', png, 'bai-lam.png', 'image/png'));
    expect(files.length === 1, 'upload failed');
    const out = await parent1.post(`/parent/submissions/${d.submission_id}/versions`, { fileIds: files.map((f) => f.id) });
    expect(out.status === 'submitted', `status ${out.status}`);
    ctx.parent1PhotoSubmission = d.submission_id;
    return '1 ảnh';
  });
  if (ctx.matrixAssignment) {
    await step('Phụ huynh 2 làm bài trực tiếp thay con (đề ma trận) và nộp', async () => {
      const kids = await parent2.get('/parent/children');
      const d = await parent2.get(`/parent/assignments/${ctx.matrixAssignment.id}?childId=${kids[0].id}`);
      const answers = d.questions.map((q) => {
        const t = q.content.type;
        if (t === 'single_choice') return { questionId: q.id, content: { choice: q.content.options[0]?.id } };
        if (t === 'multiple_choice') return { questionId: q.id, content: { choices: [q.content.options[0]?.id] } };
        if (t === 'true_false') return { questionId: q.id, content: { value: true } };
        if (t === 'short_answer') return { questionId: q.id, content: { text: '0' } };
        return { questionId: q.id, content: { text: 'Áp dụng công thức đã học, em trình bày lời giải ngắn gọn và đưa ra kết quả.' } };
      });
      const out = await parent2.post(`/parent/submissions/${d.submission_id}/versions`, { answers });
      ctx.parent2MatrixSubmission = d.submission_id;
      return `tự chấm ${out.auto_score}/${out.max_score}`;
    });
  }
  await step('Học sinh chụp ảnh bài làm (bài giao tự soạn) và nộp', async () => {
    const d = await student.get(`/v1/portal/assignments/${ctx.v2Assignment.id}`);
    const png = fs.readFileSync(path.join(here, 'fixtures', 'bai-lam-bai-giao.png'));
    const files = await student.upload(`/v1/portal/submissions/${d.submission_id}/files`, fileForm('images', png, 'anh-bai-lam.png', 'image/png'));
    const out = await student.post(`/v1/portal/submissions/${d.submission_id}/versions`, { fileIds: files.map((f) => f.id) });
    expect(out.status === 'submitted', `status ${out.status}`);
    ctx.studentPhotoSubmission = d.submission_id;
    return 'đã nộp ảnh';
  });
  await step('Giáo viên nhận thông báo có bài nộp', async () => {
    const n = await notificationsOf(teacher, 'đã nộp');
    expect(n.length >= 3, `${n.length} notifications`);
    return `${n.length} thông báo`;
  });
  await step('Người lạ không nộp được bài của học sinh khác', async () => {
    try { await parent2.post(`/v1/portal/submissions/${ctx.parent1PhotoSubmission}/versions`, { answers: [] }); } catch (e) { expect(e.status === 403, `status ${e.status}`); return '403'; }
    throw new Error('foreign submission accepted');
  });

  // ---------- Case 8 ----------
  startCase('Case 8: chấm tay, chấm AI (kể cả đọc ảnh), điểm lên bảng điểm, thông báo điểm');
  await step('Giáo viên chấm tay bài làm trực tiếp của học sinh', async () => {
    const d = await teacher.get(`/v1/submissions/${ctx.studentNormalSubmission}`);
    const essay = d.questions.find((q) => q.content.type === 'essay');
    const out = await teacher.put(`/v1/submissions/${ctx.studentNormalSubmission}/grade`, { scores: [{ questionId: essay.id, score: 4, feedback: 'Trình bày đúng' }], comment: 'Làm tốt' });
    expect(out.final_score === 10, `final ${out.final_score}`);
    expect(out.gradebook?.assessment_id, 'grade not written to gradebook');
    return `${out.final_score}/${out.max_score}`;
  });
  if (!SKIP_AI) {
    await step('AI chấm bài nộp bằng ảnh của PH1 (đọc ảnh bài làm)', async () => {
      const out = await teacher.post(`/v1/submissions/${ctx.parent1PhotoSubmission}/ai-grade`);
      expect(out.status === 'ai_suggested' && out.photos === 1, JSON.stringify(out));
      const d = await teacher.get(`/v1/submissions/${ctx.parent1PhotoSubmission}`);
      const ai = d.questions.map((q) => q.scores.ai?.score ?? 0);
      const total = ai.reduce((a, b) => a + b, 0);
      expect(total >= 8, `AI proposed only ${total}/10 for a fully correct photo (${ai.join(', ')})`);
      return `AI đề xuất ${total}/10 · đọc được: ${d.questions.map((q) => q.scores.ai?.details?.extracted_answer).filter(Boolean).slice(0, 2).join(' | ')}`;
    });
    await step('Giáo viên duyệt điểm AI (bài ảnh PH1) → điểm chính thức', async () => {
      const out = await teacher.post(`/v1/assignments/${ctx.normalAssignment.id}/approve-ai`, { submissionIds: [ctx.parent1PhotoSubmission] });
      expect(out.approved === 1, `approved ${out.approved}`);
      return `${out.results[0].final_score}/${out.results[0].max_score}`;
    });
    if (ctx.matrixAssignment) {
      await step('AI tự động chấm hàng loạt đề ma trận (nền) rồi giáo viên duyệt hàng loạt', async () => {
        const q = await teacher.post(`/v1/assignments/${ctx.matrixAssignment.id}/ai-grade-all`);
        expect(q.queued >= 1, `queued ${q.queued}`);
        await waitFor(async () => {
          const s = await teacher.get(`/v1/assignments/${ctx.matrixAssignment.id}/submissions`);
          const row = s.submissions.find((x) => x.id === ctx.parent2MatrixSubmission);
          if (row?.ai_error) throw new Error(`AI error ${row.ai_error}`);
          return row?.status === 'ai_suggested';
        });
        const out = await teacher.post(`/v1/assignments/${ctx.matrixAssignment.id}/approve-ai`);
        expect(out.approved >= 1, 'nothing approved');
        return `${out.results[0].final_score}/${out.results[0].max_score}`;
      });
    }
    await step('AI chấm bài ảnh của học sinh (bài giao tự soạn) và giáo viên duyệt', async () => {
      const out = await teacher.post(`/v1/submissions/${ctx.studentPhotoSubmission}/ai-grade`);
      expect(out.status === 'ai_suggested', JSON.stringify(out));
      const g = await teacher.put(`/v1/submissions/${ctx.studentPhotoSubmission}/grade`, { acceptAi: true, comment: 'Đã duyệt điểm AI' });
      expect(g.final_score >= 8, `final ${g.final_score}/10`);
      return `${g.final_score}/${g.max_score}`;
    });
  }
  await step('Điểm tự lên bảng điểm lớp (cột điểm của bài giao)', async () => {
    const book = await teacher.get(`/v1/subject-classes/${ctx.subjectClassId}/gradebook?termId=${ctx.terms[0].id}`);
    const assessment = book.assessments.find((a) => a.assignment_id === ctx.normalAssignment.id);
    expect(assessment, 'no gradebook column for assignment');
    const s2 = book.enrollments.find((e) => e.student_code === code(2));
    const s1 = book.enrollments.find((e) => e.student_code === code(1));
    const g2 = book.grades.find((g) => g.assessment_id === assessment.id && g.enrollment_id === s2.enrollment_id);
    expect(Number(g2?.score) === 10, `student 2 score ${g2?.score}`);
    if (!SKIP_AI) {
      const g1 = book.grades.find((g) => g.assessment_id === assessment.id && g.enrollment_id === s1.enrollment_id);
      expect(g1?.state === 'SCORED', 'photo submission grade missing');
    }
    return `${book.assessments.length} cột điểm, ${book.grades.length} điểm`;
  });
  await step('Học sinh và phụ huynh 2 nhận thông báo điểm; xem được điểm', async () => {
    const ns = await notificationsOf(student, 'đã có điểm');
    const np = await notificationsOf(parent2, 'đã có điểm');
    expect(ns.length >= 1 && np.length >= 1, `HS ${ns.length}, PH2 ${np.length}`);
    const d = await student.get(`/v1/portal/assignments/${ctx.normalAssignment.id}`);
    expect(d.result?.final_score === 10, `student sees ${d.result?.final_score}`);
    const grades = await student.get('/v1/portal/assignment-grades');
    expect(grades.length >= 1, 'student grade list empty');
    return `HS ${ns.length}, PH2 ${np.length} thông báo`;
  });
  if (!SKIP_AI) {
    await step('Phụ huynh 1 nhận thông báo điểm bài nộp ảnh', async () => {
      const n = await notificationsOf(parent1, 'đã có điểm');
      expect(n.length >= 1, 'no grade notification for parent1');
      const kids = await parent1.get('/parent/children');
      const g = await parent1.get(`/parent/children/${kids[0].id}/assignment-grades`);
      return `${n.length} thông báo, ${g.length} điểm`;
    });
  }

  // ---------- Case 9 ----------
  startCase('Case 9: giáo viên chat với phụ huynh và học sinh');
  await step('Phòng chat lớp có giáo viên, học sinh và phụ huynh', async () => {
    const rooms = await teacher.get('/chat/rooms');
    const room = rooms.find((r) => r.kind === 'CLASS' && r.scope_id === classId);
    expect(room, 'class chat room missing');
    ctx.room = room;
    for (const [label, c] of [['HS', student], ['PH1', parent1], ['PH2', parent2]]) {
      const rs = await c.get('/chat/rooms');
      expect(rs.some((r) => r.id === room.id), `${label} not in class room`);
    }
    return 'đủ thành viên';
  });
  await step('Giáo viên nhắn phòng lớp; học sinh và phụ huynh đọc được', async () => {
    await teacher.post(`/chat/rooms/${ctx.room.id}/messages`, { client_msg_id: `e2e-${RUN}-1`, text: 'Chào cả lớp và quý phụ huynh!' });
    const m = await parent2.get(`/chat/rooms/${ctx.room.id}/messages`);
    expect(m.some((x) => x.body_text.includes('Chào cả lớp')), 'parent2 cannot read');
    return 'ok';
  });
  for (const [label, c] of [['phụ huynh 1', parent1], ['học sinh', student]]) {
    await step(`Giáo viên nhắn riêng ${label}, ${label} trả lời`, async () => {
      const room = await teacher.post('/chat/dm', { recipient_account_id: c.user.id });
      await teacher.post(`/chat/rooms/${room.id}/messages`, { client_msg_id: `e2e-${RUN}-dm-${label}`, text: `Chào ${label}, cô có việc cần trao đổi.` });
      const msgs = await c.get(`/chat/rooms/${room.id}/messages`);
      expect(msgs.length >= 1, 'no messages');
      await c.post(`/chat/rooms/${room.id}/messages`, { client_msg_id: `e2e-${RUN}-reply-${label}`, text: 'Dạ, em/con nghe ạ.' });
      const back = await teacher.get(`/chat/rooms/${room.id}/messages`);
      expect(back.some((x) => x.sender_id === c.user.id), 'reply not visible to teacher');
      return 'ok';
    });
  }

  return finish();
}

function finish() {
  const failed = results.filter((r) => !r.ok);
  console.log(`\n══ Tổng kết: ${results.length - failed.length}/${results.length} bước đạt`);
  for (const f of failed) console.log(`  ✘ [${f.case}] ${f.name}: ${f.detail}`);
  fs.writeFileSync(path.join(here, `last-run.json`), JSON.stringify({ run: RUN, base: BASE, at: new Date().toISOString(), password: PASSWORD, accounts: { teacher: emailFor('gv'), student: emailFor('hs'), parent1: emailFor('ph1'), parent2: emailFor('ph2') }, ids: { classId: ctx.cls?.id, joinCode: ctx.cls?.join_code, normalAssignment: ctx.normalAssignment?.id, matrixAssignment: ctx.matrixAssignment?.id, v2Assignment: ctx.v2Assignment?.id, aiExam: ctx.aiExam?.id, studentNormalSubmission: ctx.studentNormalSubmission, parent1PhotoSubmission: ctx.parent1PhotoSubmission, subjectClassId: ctx.subjectClassId, termId: ctx.terms?.[0]?.id }, results }, null, 2));
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((err) => { console.error(err); record(false, 'Lỗi không mong đợi', err.message); finish(); });
