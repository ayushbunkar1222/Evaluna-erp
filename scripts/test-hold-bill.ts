import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function testHoldBill() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log("Checking columns of 'orders' table:");
  const cols = await client.query(`SELECT column_name, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'orders'`);
  console.log(cols.rows);

  // Exact insert from screenshot:
  const insertQuery = `
    insert into "orders" (
      "branch_id", "customer_id", "total_amount", "status", "user_uid",
      "discount_amount", "discount_reason", "other_charges", "other_charges_reason"
    ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *;
  `;

  try {
    const res = await client.query(insertQuery, [1, null, '240.00', 'suspended', 'EfC1GwTl1FivzUcw8Yn3qwjeNiW4Rpk5', '0', null, '0', null]);
    console.log("Insert SUCCESS! Id:", res.rows[0].id);
    await client.query("DELETE FROM orders WHERE id = $1", [res.rows[0].id]);
  } catch (e: any) {
    console.error("Exact query error:", e.message);
  }

  await client.end();
}

testHoldBill().catch(console.error);
