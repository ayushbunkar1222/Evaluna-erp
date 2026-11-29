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

  console.log("=== Checking Products ===");
  const pCount = await client.query("SELECT count(*) FROM products;");
  console.log("Total products count:", pCount.rows[0].count);

  const pDeleted = await client.query("SELECT is_deleted, count(*) FROM products GROUP BY is_deleted;");
  console.log("Products by is_deleted:", pDeleted.rows);

  console.log("=== Checking Branches ===");
  const branches = await client.query("SELECT id, name, code, is_active FROM branches;");
  console.log("Branches:", branches.rows);

  console.log("=== Checking Branch Inventory ===");
  const biCount = await client.query("SELECT branch_id, count(*) FROM branch_inventory GROUP BY branch_id;");
  console.log("Branch inventory by branch_id:", biCount.rows);

  console.log("=== Checking Warehouse Stock / Warehouse Inventory ===");
  try {
    const wiCount = await client.query("SELECT count(*) FROM warehouse_inventory;");
    console.log("warehouse_inventory count:", wiCount.rows[0].count);
  } catch (e: any) {
    console.log("No warehouse_inventory table or error:", e.message);
  }

  console.log("=== Checking Manager User ===");
  const mgr = await client.query("SELECT id, email, name, branch_id, warehouse_id, status FROM \"user\" WHERE email = 'manager@evaluna.com';");
  console.log("Manager user:", mgr.rows[0]);

  await client.end();
}

main().catch(console.error);
