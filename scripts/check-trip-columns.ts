import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function checkTripTables() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log("Checking columns of 'delivery_trips':");
  const dtCols = await client.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'delivery_trips'`);
  console.log(dtCols.rows.map(c => c.column_name));

  console.log("Checking columns of 'vehicles':");
  const vCols = await client.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'vehicles'`);
  console.log(vCols.rows.map(c => c.column_name));

  console.log("Checking columns of 'trip_stops':");
  const tsCols = await client.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'trip_stops'`);
  console.log(tsCols.rows.map(c => c.column_name));

  console.log("Checking columns of 'trip_collections':");
  const tcCols = await client.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'trip_collections'`);
  console.log(tcCols.rows.map(c => c.column_name));

  console.log("Checking columns of 'customers':");
  const cCols = await client.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'customers'`);
  console.log(cCols.rows.map(c => c.column_name));

  await client.end();
}

checkTripTables().catch(console.error);
