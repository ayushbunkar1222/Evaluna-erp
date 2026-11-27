import pg from "pg";
const { Client } = pg;

async function check() {
  const c = new Client({
    connectionString: "postgresql://postgres.iymizarcnswhsycmfnlk:Evaluna%402026@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres",
    ssl: { rejectUnauthorized: false }
  });
  await c.connect();
  const res = await c.query(
    'SELECT u.id, u.email, u.name, u.status, a.id as account_id, a.password FROM "user" u LEFT JOIN account a ON a.user_id = u.id WHERE u.email ILIKE \'%manager%\' OR u.name ILIKE \'%manager%\' OR u.email ILIKE \'%evaluna%\''
  );
  console.log("USERS MATCHING MANAGER/EVALUNA:");
  console.table(res.rows.map(r => ({ ...r, password: r.password ? (r.password.slice(0, 20) + "...") : null })));
  await c.end();
}

check().catch(console.error);
