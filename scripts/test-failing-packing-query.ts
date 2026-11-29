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

  console.log("=== Testing the failing query from packing history ===");
  try {
    const res = await client.query(`
      select "packages"."order_id", "staff"."name", "packages"."status", "packages"."packed_at", "packages"."created_at",
      "packages"."package_number", "orders"."customer_id", "customers"."name"
      from "packages"
      left join "staff" on "packages"."packed_by" = "staff"."id"
      left join "orders" on "packages"."order_id" = "orders"."id"
      left join "customers" on "orders"."customer_id" = "customers"."id"
      where (("packages"."packed_at" is not null or "packages"."status" in ('packed', 'ready_for_dispatch', 'ready_for_loading', 'checked', 'loaded', 'dispatched', 'in_transit', 'delivered', 'completed'))
      and COALESCE("packages"."packed_at", "packages"."created_at") >= '2026-11-27 18:30:00'
      and COALESCE("packages"."packed_at", "packages"."created_at") <= '2026-11-28 23:59:59')
      order by COALESCE("packages"."packed_at", "packages"."created_at") desc, "packages"."id" desc limit 500
    `);
    console.log("Query SUCCESS! Rows returned:", res.rows.length);
  } catch (e: any) {
    console.error("Query FAILED!");
    console.error("Message:", e.message);
    console.error("Detail:", e.detail);
    console.error("Position:", e.position);
    console.error("Code:", e.code);
  }

  await client.end();
}

main().catch(console.error);
