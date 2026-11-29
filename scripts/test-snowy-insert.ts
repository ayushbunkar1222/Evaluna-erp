import pg from "pg";
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const SNOWY = "postgresql://neondb_owner:npg_USIF1tumG4yB@ep-snowy-violet-aokwego4.c-2.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";

async function main() {
  const client = new Client({
    connectionString: SNOWY,
    ssl: { rejectUnauthorized: false }
  });
  await client.connect();

  console.log("=== Testing insert into products on SNOWY ===");
  try {
    const res = await client.query(`
      INSERT INTO products (name, sku, price, base_selling_price, base_procurement_price, category, user_uid, unit)
      VALUES ('Eno Rs 10 (ईनो Rs 10)', 'SKU-800221', '9', '9', '7.65', 'Chocolates', 'KWuYeQBStwNatDizzkHhCBummC4w99Ri', 'Pcs')
      RETURNING id, name, sku;
    `);
    console.log("Insert product SUCCESS:", res.rows[0]);
    await client.query("DELETE FROM products WHERE id = $1", [res.rows[0].id]);
    console.log("Cleaned up test product.");
  } catch (e: any) {
    console.error("Insert product FAILED:", e.message, e.detail, e.table, e.constraint);
  }

  console.log("=== Testing insert into stock_ledger on SNOWY ===");
  try {
    const res2 = await client.query(`
      INSERT INTO stock_ledger (branch_id, product_id, transaction_type, quantity, reference_type, unit_cost, total_cost)
      VALUES (1, 204, 'in', '20', 'warehouse_stock_update', '110.00', '2200.00')
      RETURNING id;
    `);
    console.log("Insert stock_ledger SUCCESS:", res2.rows[0]);
    await client.query("DELETE FROM stock_ledger WHERE id = $1", [res2.rows[0].id]);
    console.log("Cleaned up test stock_ledger.");
  } catch (e: any) {
    console.error("Insert stock_ledger FAILED:", e.message, e.detail, e.table, e.constraint);
  }

  await client.end();
}

main().catch(console.error);
