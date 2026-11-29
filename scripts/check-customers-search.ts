import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function checkCustomers() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log("Checking customers in Neon:");
  const c = await client.query("SELECT id, name FROM customers LIMIT 10;");
  console.log(c.rows);

  const ps = await client.query("SELECT id, name FROM customers WHERE name ILIKE '%pradeep%';");
  console.log("Pradeep sahu search:", ps.rows);

  await client.end();
}

checkCustomers().catch(console.error);
