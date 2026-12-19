// Đồng bộ tài liệu hướng dẫn (tools/user-guide/guide-content.mjs) vào kho tri thức của AI Trợ lý
// (wa_articles / wa_article_versions). Chạy lại nhiều lần an toàn: mục không đổi thì bỏ qua,
// mục đổi nội dung thì thêm phiên bản mới, mục guide-* cũ không còn trong tài liệu thì lưu trữ (ARCHIVED).
//   cd backend && npm run guide:sync            (production: APP_ENV=deploy đã có trong backend/.env)
//   npm run guide:sync -- --dry-run             (chỉ in ra thay đổi)
import { GUIDE_PDF, GUIDE_TITLE, SECTIONS } from '../../tools/user-guide/guide-content.mjs';
import { pool, tx } from '../src/db/pool.js';

const FIRST_PAGE = 3; // khớp build-guide.mjs: trang 1 bìa, trang 2 mục lục
const dry = process.argv.includes('--dry-run');
const stats = { created: 0, updated: 0, unchanged: 0, archived: 0 };

await tx(async (c) => {
  const slugs = SECTIONS.map((s) => s.slug);
  for (const [i, s] of SECTIONS.entries()) {
    const page = FIRST_PAGE + i;
    const body = s.bullets.join('\n');
    const ref = { title: s.title, label: `Trang ${page} · ${s.title}`, url: `${GUIDE_PDF}#page=${page}` };
    const cur = (await c.query(
      `SELECT a.id, a.status, a.role_scope, a.route_key, a.keywords, v.body, v.title, v.slide_number, v.source_url
         FROM wa_articles a LEFT JOIN wa_article_versions v ON v.id = a.current_version_id WHERE a.slug = $1`, [s.slug],
    )).rows[0];
    const same = cur && cur.status === 'PUBLISHED' && cur.body === body && cur.title === s.title && Number(cur.slide_number) === page
      && cur.source_url === ref.url && cur.role_scope === s.role && cur.route_key === s.route && JSON.stringify(cur.keywords) === JSON.stringify(s.keywords);
    if (same) { stats.unchanged += 1; continue; }
    stats[cur ? 'updated' : 'created'] += 1;
    console.log(`${cur ? '~' : '+'} ${s.slug} (trang ${page})`);
    if (dry) continue;
    const a = (await c.query(
      `INSERT INTO wa_articles(slug, role_scope, route_key, status, keywords) VALUES ($1,$2,$3,'PUBLISHED',$4)
       ON CONFLICT (slug) DO UPDATE SET role_scope=EXCLUDED.role_scope, route_key=EXCLUDED.route_key, status='PUBLISHED', keywords=EXCLUDED.keywords, updated_at=now()
       RETURNING id`, [s.slug, s.role, s.route, s.keywords],
    )).rows[0];
    const v = (await c.query(
      `INSERT INTO wa_article_versions(article_id, version, body, locale, published_at, title, reference_label, source_document, source_url, slide_number)
       SELECT $1, COALESCE(max(version),0)+1, $2, 'vi', now(), $3, $4, $5, $6, $7 FROM wa_article_versions WHERE article_id=$1
       RETURNING id`, [a.id, body, ref.title, ref.label, GUIDE_TITLE, ref.url, page],
    )).rows[0];
    await c.query(`UPDATE wa_articles SET current_version_id=$2, updated_at=now() WHERE id=$1`, [a.id, v.id]);
  }
  const old = (await c.query(`SELECT slug FROM wa_articles WHERE slug LIKE 'guide-%' AND status <> 'ARCHIVED' AND NOT (slug = ANY($1::text[]))`, [slugs])).rows;
  for (const o of old) console.log(`- ${o.slug} (lưu trữ: không còn trong tài liệu mới)`);
  stats.archived = old.length;
  if (!dry && old.length) await c.query(`UPDATE wa_articles SET status='ARCHIVED', updated_at=now() WHERE slug = ANY($1::text[])`, [old.map((o) => o.slug)]);
});
console.log(`${dry ? '[dry-run] ' : ''}Mới ${stats.created}, cập nhật ${stats.updated}, giữ nguyên ${stats.unchanged}, lưu trữ ${stats.archived}`);
await pool.end();
