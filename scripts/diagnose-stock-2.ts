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

  console.log("=== Checking Branches ===");
  const branches = await client.query("SELECT * FROM branches LIMIT 5;");
  console.log("Branches:", branches.rows);

  console.log("=== Checking Branch Inventory ===");
  const biCount = await client.query("SELECT branch_id, count(*) FROM branch_inventory GROUP BY branch_id;");
  console.log("Branch inventory by branch_id:", biCount.rows);

  console.log("=== Checking Manager User ===");
  const mgr = await client.query("SELECT id, email, name, branch_id, status FROM \"user\" WHERE email = 'manager@evaluna.com';");
  console.log("Manager user:", mgr.rows[0]);

  console.log("=== Checking Categories ===");
  const cat = await client.query("SELECT count(*) FROM categories;");
  console.log("Categories count:", cat.rows[0].count);

  await client.end();
}

main().catch(console.error);
