import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function fixDeliveryRoutesColumns() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log("Checking columns of 'delivery_routes'...");
  const cols = await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'delivery_routes'`);
  console.log("Existing columns:", cols.rows.map(c => c.column_name));

  if (!cols.rows.some(c => c.column_name === 'code')) {
    console.log("Adding column 'code' to delivery_routes...");
    await client.query(`ALTER TABLE "delivery_routes" ADD COLUMN IF NOT EXISTS "code" varchar(50);`);
    // Populate code with 'ROUTE-' + id if null
    await client.query(`UPDATE "delivery_routes" SET "code" = CONCAT('ROUTE-', id) WHERE "code" IS NULL;`);
    console.log("✓ Column 'code' added and populated!");
  }

  // Also check if any other table is missing columns expected by Drizzle schema
  // Let's test the full query again
  console.log("Re-testing full driver query...");
  const query = `
    select "deliveryTrips"."id",
           "deliveryTrips_route"."data" as "route"
    from "delivery_trips" "deliveryTrips"
    left join lateral (
      select json_build_array("deliveryTrips_route"."id", "deliveryTrips_route"."name", "deliveryTrips_route"."code", "deliveryTrips_route"."branch_id", "deliveryTrips_route"."is_active", "deliveryTrips_route"."created_at", "deliveryTrips_route"."updated_at") as "data"
      from (
        select * from "delivery_routes" "deliveryTrips_route" where "deliveryTrips_route"."id" = "deliveryTrips"."route_id" limit 1
      ) "deliveryTrips_route"
    ) "deliveryTrips_route" on true
    limit 1;
  `;

  const res = await client.query(query);
  console.log("Query test success! Rows:", res.rows.length);

  await client.end();
}

fixDeliveryRoutesColumns().catch(console.error);
