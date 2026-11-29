import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const oldUrl = 'postgresql://postgres.iymizarcnswhsycmfnlk:Evaluna%402026@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres';

async function main() {
  const client = new Client({
    connectionString: oldUrl,
    ssl: { rejectUnauthorized: false }
  });
  await client.connect();

  const res = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name;");
  console.log("Total tables in Supabase:", res.rows.length);

  const populated = [];
  for (const r of res.rows) {
    const t = r.table_name;
    try {
      const countRes = await client.query(`SELECT count(*) FROM "${t}";`);
      const cnt = parseInt(countRes.rows[0].count, 10);
      if (cnt > 0) {
        populated.push({ table: t, count: cnt });
      }
    } catch (e: any) {
      // ignore
    }
  }

  console.log("=== POPULATED TABLES IN SUPABASE ===");
  console.log(JSON.stringify(populated, null, 2));

  await client.end();
}

main().catch(console.error);
