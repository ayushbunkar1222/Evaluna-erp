import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function testFullSuspend() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  // Try insert with values from the screenshot:
  // params: 1, 1 (branch_id=1, customer_id=1?)
  // Let's see what params were sent in screenshot:
  // params: $1..$8
  const query = `
    insert into "orders" (
      "branch_id", "customer_id", "total_amount", "status", "user_uid",
      "discount_amount", "discount_reason", "other_charges", "other_charges_reason"
    ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning "id";
  `;

  try {
    // Test with customerId = 1 (Pradeep sahu from screenshot)
    const res = await client.query(query, [1, 1, '240.00', 'suspended', 'EfC1GwTl1FivzUcw8Yn3qwjeNiW4Rpk5', '0', null, '0', null]);
    console.log("Insert with customer 1 SUCCESS! Id:", res.rows[0].id);
    await client.query("DELETE FROM orders WHERE id = $1", [res.rows[0].id]);
  } catch (e: any) {
    console.error("FAILED with customer 1:", e.message);
  }

  // Check if customers table has id 1
  const c1 = await client.query("SELECT id, name FROM customers WHERE id = 1");
  console.log("Customer 1:", c1.rows);

  // Check foreign keys on orders table
  const fks = await client.query(`
    SELECT
      tc.table_name, kcu.column_name,
      ccu.table_name AS foreign_table_name,
      ccu.column_name AS foreign_column_name 
    FROM 
      information_schema.table_constraints AS tc 
      JOIN information_schema.key_column_usage AS kcu
        ON tc.constraint_name = kcu.constraint_name
      JOIN information_schema.constraint_column_usage AS ccu
        ON ccu.constraint_name = tc.constraint_name
    WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_name='orders';
  `);
  console.log("Foreign keys on orders:", fks.rows);

  await client.end();
}

testFullSuspend().catch(console.error);
