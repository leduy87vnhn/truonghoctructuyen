import pg from '../../backend/node_modules/pg/lib/index.js';

const email = 'huongdan.giaovien.20261208@lophoctructuyen.com.vn';
const databaseUrl = new URL(process.env.DATABASE_URL);
databaseUrl.hostname = '103.116.104.4';

const client = new pg.Client({ connectionString: databaseUrl.toString(), connectionTimeoutMillis: 15000 });
await client.connect();
try {
  await client.query('BEGIN');
  const result = await client.query(
    `UPDATE users
        SET status = 'active', email_verified_at = COALESCE(email_verified_at, now())
      WHERE email = $1 AND account_type = 'teacher'
      RETURNING id, email, status, email_verified_at, person_id`,
    [email],
  );
  if (result.rowCount !== 1) throw new Error(`Expected exactly one teacher account, found ${result.rowCount}`);
  await client.query(
    `UPDATE person_contacts
        SET verified_at = COALESCE(verified_at, now())
      WHERE person_id = $1 AND kind = 'email' AND revoked_at IS NULL`,
    [result.rows[0].person_id],
  );
  await client.query('COMMIT');
  console.log(JSON.stringify({ email: result.rows[0].email, status: result.rows[0].status, emailVerified: Boolean(result.rows[0].email_verified_at) }));
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
