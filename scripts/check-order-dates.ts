import pg from "pg";
const { Client } = pg;
const SNOWY = "postgresql://neondb_owner:npg_USIF1tumG4yB@ep-snowy-violet-aokwego4.c-2.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";

async function run() {
  const c = new Client({ connectionString: SNOWY, ssl: { rejectUnauthorized: false } });
  await c.connect();

  console.log("=== Querying orders for 2026-11-22 ===");
  const q22 = `
    SELECT id, created_at
    FROM orders
    WHERE created_at >= '2026-11-22 00:00:00' AND created_at <= '2026-11-22 23:59:59.999'
    ORDER BY created_at DESC
  `;
  const res22 = await c.query(q22);
  console.log("Orders with created_at on 2026-11-22 (UTC):", res22.rows.length);

  console.log("=== Checking orders #610, #609, etc ===");
  const qAll = `
    SELECT id, created_at
    FROM orders
    WHERE id >= 595 AND id <= 615
    ORDER BY id DESC
  `;
  const resAll = await c.query(qAll);
  console.log("Orders 595-615 created_at:", resAll.rows);

  await c.end();
}
run();
