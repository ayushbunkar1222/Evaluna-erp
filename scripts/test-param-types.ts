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

  console.log("=== Testing the exact query with parameter objects ===");
  try {
    const q = `
      select "packages"."order_id", "staff"."name", "packages"."status", "packages"."packed_at", "packages"."created_at", "packages"."package_number", "orders"."customer_id", "customers"."name"
      from "packages"
      left join "staff" on "packages"."packed_by" = "staff"."id"
      left join "orders" on "packages"."order_id" = "orders"."id"
      left join "customers" on "orders"."customer_id" = "customers"."id"
      where (("packages"."packed_at" is not null or "packages"."status" in ($1, $2, $3, $4, $5, $6, $7, $8, $9))
        and COALESCE("packages"."packed_at", "packages"."created_at") >= $10
        and COALESCE("packages"."packed_at", "packages"."created_at") <= $11)
      order by COALESCE("packages"."packed_at", "packages"."created_at") desc, "packages"."id" desc
      limit $12
    `;
    const params = [
      "packed",
      "ready_for_dispatch",
      "ready_for_loading",
      "checked",
      "loaded",
      "dispatched",
      "in_transit",
      "delivered",
      "completed",
      new Date("2026-11-27T18:30:00.000Z"),
      new Date("2026-11-28T23:59:59.999Z"),
      500
    ];

    const res = await client.query(q, params);
    console.log("Success with Date objects! Rows:", res.rows.length);
  } catch (e: any) {
    console.error("FAILED with Date objects!");
    console.error("Message:", e.message);
    console.error("Detail:", e.detail);
    console.error("Position:", e.position);
    console.error("Code:", e.code);
  }

  console.log("=== Now testing with raw string Date representations (like Date.toString()) ===");
  try {
    const q = `
      select "packages"."order_id", "staff"."name", "packages"."status", "packages"."packed_at", "packages"."created_at", "packages"."package_number", "orders"."customer_id", "customers"."name"
      from "packages"
      left join "staff" on "packages"."packed_by" = "staff"."id"
      left join "orders" on "packages"."order_id" = "orders"."id"
      left join "customers" on "orders"."customer_id" = "customers"."id"
      where (("packages"."packed_at" is not null or "packages"."status" in ($1, $2, $3, $4, $5, $6, $7, $8, $9))
        and COALESCE("packages"."packed_at", "packages"."created_at") >= $10
        and COALESCE("packages"."packed_at", "packages"."created_at") <= $11)
      order by COALESCE("packages"."packed_at", "packages"."created_at") desc, "packages"."id" desc
      limit $12
    `;
    const params = [
      "packed",
      "ready_for_dispatch",
      "ready_for_loading",
      "checked",
      "loaded",
      "dispatched",
      "in_transit",
      "delivered",
      "completed",
      "Fri Nov 27 2026 18:30:00 GMT+0000 (Coordinated Universal Time)",
      "Sat Nov 28 2026 23:59:59 GMT+0000 (Coordinated Universal Time)",
      500
    ];

    const res = await client.query(q, params);
    console.log("Success with string Date representation! Rows:", res.rows.length);
  } catch (e: any) {
    console.error("FAILED with string Date representation!");
    console.error("Message:", e.message);
    console.error("Detail:", e.detail);
    console.error("Position:", e.position);
    console.error("Code:", e.code);
  }

  await client.end();
}

main().catch(console.error);
