// Kiểm tra cột source_url + chạy thử import dry-run lô nhỏ.
import { query } from '../../src/db/pool.js';
const r = await query(`SELECT column_name FROM information_schema.columns WHERE table_name='exams' AND column_name='source_url'`);
console.log('source_url column:', r.rows.length ? 'CÓ' : 'CHƯA CÓ');
process.exit(0);