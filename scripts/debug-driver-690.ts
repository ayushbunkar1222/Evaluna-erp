import pg from 'pg';
const { Client } = pg;
const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function main() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  const u = await client.query('SELECT id, name, email FROM "user" WHERE id = \'EfC1GwTl1FivzUcw8Yn3qwjeNiW4Rpk5\';');
  console.log('User of order 690:', u.rows);

  const trips = await client.query('SELECT id, driver_id, status FROM delivery_trips WHERE status NOT IN (\'completed\', \'cancelled\');');
  console.log('Active trips:', trips.rows);

  const stops = await client.query('SELECT ds.id, ds.trip_id, ds.order_id, ds.status, dt.status as trip_status, dt.driver_id FROM delivery_stops ds JOIN delivery_trips dt ON ds.trip_id = dt.id WHERE ds.order_id = 690;');
  console.log('Stops for 690 in delivery_stops:', stops.rows);

  await client.end();
}

main().catch(console.error);
