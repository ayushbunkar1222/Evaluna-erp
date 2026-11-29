import pg from "pg";
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const NEON_MAIN = "postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2-pooler.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";

async function main() {
  const client = new Client({
    connectionString: NEON_MAIN,
    ssl: { rejectUnauthorized: false }
  });
  await client.connect();

  console.log("=== Testing insert into products ===");
  try {
    const res = await client.query(`
      INSERT INTO products (name, sku, price, base_selling_price, base_procurement_price, category, user_uid, unit)
      VALUES ('Test Product Debug', 'SKU-DEBUG-999', '9', '9', '7.65', 'Chocolates', 'KWuYeQBStwNatDizzkHhCBummC4w99Ri', 'Pcs')
      RETURNING id, name, sku;
    `);
    console.log("Insert product SUCCESS:", res.rows[0]);
    await client.query("DELETE FROM products WHERE id = $1", [res.rows[0].id]);
    console.log("Cleaned up test product.");
  } catch (e) {
    console.error("Insert product FAILED:", e);
  }

  console.log("=== Testing insert into stock_ledger ===");
  try {
    const res2 = await client.query(`
      INSERT INTO stock_ledger (branch_id, product_id, transaction_type, quantity, reference_type, unit_cost, total_cost)
      VALUES (1, 204, 'in', '20', 'warehouse_stock_update', '110.00', '2200.00')
      RETURNING id;
    `);
    console.log("Insert stock_ledger SUCCESS:", res2.rows[0]);
    await client.query("DELETE FROM stock_ledger WHERE id = $1", [res2.rows[0].id]);
    console.log("Cleaned up test stock_ledger.");
  } catch (e) {
    console.error("Insert stock_ledger FAILED:", e);
  }

  await client.end();
}

main().catch(console.error);
