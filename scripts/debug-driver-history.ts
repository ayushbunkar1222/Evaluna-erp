import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function testDriverHistoryQuery() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  // Test the Drizzle relational query structure from driver.ts line 1710:
  // deliveryTrips with: route, vehicle, driver, stops (with customer), collections
  const query = `
    select "deliveryTrips"."id", "deliveryTrips"."trip_number",
      "deliveryTrips_vehicle"."data" as "vehicle",
      "deliveryTrips_driver"."data" as "driver"
    from "delivery_trips" "deliveryTrips"
    left join lateral (
      select * from "user" "deliveryTrips_driver" where "deliveryTrips_driver"."id" = "deliveryTrips"."driver_id" limit 1
    ) "deliveryTrips_driver" on true
    limit 1;
  `;

  try {
    const res = await client.query(query);
    console.log("Simple trip query success:", res.rows);
  } catch (e: any) {
    console.error("Simple query error:", e.message);
  }

  // Now test the exact query from screenshot:
  // notice in the screenshot it selects columns from "user" like "twoFactorEnabled", "offline_token_hash", etc.
  const userCols = await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'user'`);
  console.log("All columns in user table:", userCols.rows.map(c => c.column_name));

  await client.end();
}

testDriverHistoryQuery().catch(console.error);
